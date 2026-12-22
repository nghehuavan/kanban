// Tasks and their steps: runs agents and applies the rules of workflow.js
import { EventEmitter } from 'node:events';
import { db } from './db.js';
import { httpError } from './errors.js';
import { getProject, isDirectory, stepSkills } from './catalog.js';
import { STEPS, actionsFor } from './workflow.js';
import { decideOutcome, stripMarker } from './outcome.js';
import { buildPrompt, buildReply } from './prompt.js';
import { runCli, killTree } from './runner.js';

/**
 * Events: task, task_deleted, message, message_deleted, log_cleared, delta, and
 * finished { taskId, step, state, verdict, runCount } once per run.
 * Automatic mode only needs to listen to "finished" and call nextStep, returnStep and runStep.
 */
export const events = new EventEmitter();
const running = new Map(); // task id -> { child, stopped }

// ---------- Reading ----------
const findTask = (id) => db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
const findStep = (taskId, step) => db.prepare('SELECT * FROM task_steps WHERE task_id=? AND step=?').get(taskId, step);
function needTask(id) {
  const task = findTask(id);
  if (!task) throw httpError(404, 'Task not found');
  return task;
}
const parseMessage = (m) => ({ ...m, attachments: JSON.parse(m.attachments) });
const stepOrder = (a, b) => STEPS.indexOf(a.step) - STEPS.indexOf(b.step);

/** What a card needs: the task, the state of its current step and the allowed actions */
function summary(task) {
  const row = task.step === 'done' ? null : findStep(task.id, task.step);
  const { state = 'done', verdict = null, stale = 0, brain_id = null } = row || {};
  return { ...task, state, verdict, stale, brain_id, actions: actionsFor(task.step, row) };
}
export const listTasks = (projectId) => db.prepare('SELECT * FROM tasks WHERE project_id=? ORDER BY position, id').all(projectId).map(summary);
/** Everything the task panel needs */
export function getTask(id) {
  const task = needTask(id);
  const steps = db.prepare('SELECT step, state, verdict, result, stale, run_count, brain_name, brain_id FROM task_steps WHERE task_id=?').all(task.id).sort(stepOrder);
  const messages = db.prepare('SELECT * FROM messages WHERE task_id=? ORDER BY id').all(task.id).map(parseMessage);
  return { ...summary(task), steps, messages };
}
function changed(taskId) {
  const task = findTask(taskId);
  if (task) events.emit('task', summary(task));
}

// ---------- Tasks ----------
export const createTask = db.transaction((body) => {
  const title = String(body.title ?? '').trim();
  if (!title) throw httpError(400, 'Title is required');
  const { id: projectId } = getProject(body.project_id);
  const { lastInsertRowid: id } = db.prepare(`INSERT INTO tasks (project_id, title, description, position)
    VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE project_id=? AND step='plan'))`)
    .run(projectId, title, String(body.description ?? '').trim(), projectId);
  for (const step of STEPS) db.prepare('INSERT INTO task_steps (task_id, step) VALUES (?, ?)').run(id, step);
  changed(id);
  return getTask(id);
});
export function updateTask(id, body) {
  const t = needTask(id);
  if (body.title !== undefined) t.title = String(body.title).trim() || t.title;
  if (body.description !== undefined) t.description = String(body.description ?? '').trim();
  if (Number.isFinite(body.position)) t.position = body.position;
  db.prepare('UPDATE tasks SET title=@title, description=@description, position=@position WHERE id=@id').run(t);
  changed(id);
  return getTask(id);
}
/** Choose the brain of one step of this task. null: the brain of the project. Applies from the next run. */
export function setBrain(taskId, { step, brain_id: brainId }) {
  needTask(taskId);
  if (!STEPS.includes(step)) throw httpError(400, 'Unknown step');
  if (brainId !== null && !db.prepare('SELECT 1 FROM brains WHERE id=?').get(Number(brainId) || 0)) throw httpError(400, 'Unknown brain');
  db.prepare('UPDATE task_steps SET brain_id=? WHERE task_id=? AND step=?').run(brainId === null ? null : Number(brainId), taskId, step);
  changed(taskId);
  return getTask(taskId);
}
export function deleteTask(id) {
  const run = running.get(id);
  db.prepare('DELETE FROM tasks WHERE id=?').run(id);
  if (run) killRun(run);
  events.emit('task_deleted', { id });
}
export function deleteProject(id) {
  for (const taskId of db.prepare('SELECT id FROM tasks WHERE project_id=?').pluck().all(id)) deleteTask(taskId);
  db.prepare('DELETE FROM projects WHERE id=?').run(id);
}

// ---------- Messages ----------
function addMessage(taskId, step, role, content, { attachments = [], replyTo = null } = {}) {
  if (!findTask(taskId)) return; // deleted while its agent was still writing
  const { lastInsertRowid } = db.prepare('INSERT INTO messages (task_id, step, role, content, attachments, reply_to) VALUES (?, ?, ?, ?, ?, ?)')
    .run(taskId, step, role, content, JSON.stringify(attachments), replyTo);
  events.emit('message', parseMessage(db.prepare('SELECT * FROM messages WHERE id=?').get(lastInsertRowid)));
}
function addInput(taskId, step, { content = '', attachments = [] } = {}, replyTo) {
  const text = String(content ?? '').trim();
  if (text || attachments.length) addMessage(taskId, step, 'user', text || 'See the attached files.', { attachments, replyTo });
}
/** The user can remove feedback that no longer applies, so later runs do not receive it */
export function deleteInput(taskId, messageId) {
  needTask(taskId);
  if (running.has(taskId)) throw httpError(409, 'Wait for the agent to finish first');
  const r = db.prepare("DELETE FROM messages WHERE id=? AND task_id=? AND role='user'").run(messageId, taskId);
  if (!r.changes) throw httpError(404, 'Message not found');
  events.emit('message_deleted', { task_id: taskId, id: messageId });
}

// ---------- Moving ----------
/** Check an action against the rules. `expected` is the step the user was looking at. */
function allow(taskId, expected, pick) {
  const task = needTask(taskId);
  if (expected && expected !== task.step) throw httpError(409, 'This task has already moved to another step');
  const row = task.step === 'done' ? null : findStep(taskId, task.step);
  const allowed = pick(actionsFor(task.step, row));
  if (!allowed) throw httpError(409, 'This action is not available in the current state of the task');
  return { task, row, allowed };
}
function moveTo(task, step) {
  const position = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE project_id=? AND step=?').pluck().get(task.project_id, step);
  db.prepare('UPDATE tasks SET step=?, position=? WHERE id=?').run(step, position, task.id);
}
export function nextStep(taskId, { step } = {}) {
  const { task, allowed } = allow(taskId, step, (a) => a.next);
  moveTo(task, allowed);
  changed(taskId);
}
export function returnStep(taskId, { step, to, content, attachments } = {}) {
  const { task, row } = allow(taskId, step, (a) => a.returnTo.includes(to));
  db.transaction(() => {
    moveTo(task, to);
    // Coming back from a step that ran means the earlier work has to be done again.
    // Its report is passed on, unless it is outdated and was already handled.
    if (row?.state !== 'idle') db.prepare('UPDATE task_steps SET stale=1, return_from=? WHERE task_id=? AND step=?').run(row && !row.stale ? task.step : null, taskId, to);
    addInput(taskId, to, { content, attachments });
  })();
  changed(taskId);
}

// ---------- Running ----------
export function runStep(taskId, { step, content, attachments } = {}) {
  const { task, row } = allow(taskId, step, (a) => a.run);
  start(task, () => {
    db.prepare("DELETE FROM messages WHERE task_id=? AND step=? AND role<>'user'").run(taskId, task.step);
    events.emit('log_cleared', { task_id: taskId, step: task.step });
    addInput(taskId, task.step, { content, attachments });
    db.prepare('UPDATE task_steps SET run_count=run_count+1, session_id=NULL WHERE task_id=? AND step=?').run(taskId, task.step);
    return { isRerun: row.run_count > 0 };
  });
}
/** Answer the agent inside its session. A new session starts when the old one cannot be resumed. */
export function replyStep(taskId, { step, content, attachments = [] } = {}) {
  if (!String(content ?? '').trim() && !attachments.length) throw httpError(400, 'Write an answer first');
  const { task, row } = allow(taskId, step, (a) => a.reply);
  start(task, (brain) => {
    const log = db.prepare("SELECT id, role, content FROM messages WHERE task_id=? AND step=? AND role IN ('user','assistant','tool') ORDER BY id").all(taskId, task.step);
    addInput(taskId, task.step, { content, attachments }, log.findLast((m) => m.role === 'assistant')?.content);
    if (row.session_id && row.session_brain_id === brain.id) {
      const text = String(content ?? '').trim() || 'See the attached files.';
      return { sessionId: row.session_id, prompt: buildReply(task.step, text, attachments.map((a) => a.path)) };
    }
    return { log, isRerun: row.run_count > 1 };
  });
}

/** prepare(brain) records the request and returns { sessionId, prompt } or what a new session's prompt needs */
function start(task, prepare) {
  const { id: taskId, step } = task;
  if (running.has(taskId)) throw httpError(409, 'An agent is already running this task');
  const project = getProject(task.project_id);
  if (!isDirectory(project.path)) throw httpError(400, `The project folder does not exist: ${project.path}`);
  const brain = db.prepare('SELECT * FROM brains WHERE id=?').get(findStep(taskId, step).brain_id ?? project.steps[step].brain_id);

  const { sessionId = null, prompt } = db.transaction(() => {
    const request = prepare(brain);
    db.prepare("UPDATE task_steps SET state='running', brain_name=? WHERE task_id=? AND step=?").run(brain.name, taskId, step);
    return request.prompt ? request : { prompt: newSessionPrompt({ task, project, ...request }) };
  })();
  changed(taskId);

  const run = { child: null, stopped: false };
  running.set(taskId, run);
  const { child, done } = runCli(brain, { prompt, sessionId, cwd: project.path }, {
    onSession: (id) => db.prepare('UPDATE task_steps SET session_id=?, session_brain_id=? WHERE task_id=? AND step=?').run(id, brain.id, taskId, step),
    onText: (content) => { if (stripMarker(content)) addMessage(taskId, step, 'assistant', stripMarker(content)); },
    onTool: (description) => addMessage(taskId, step, 'tool', description),
    onDelta: (key, text) => events.emit('delta', { task_id: taskId, step, key, text: stripMarker(text) }),
  });
  run.child = child;
  done.then((output) => {
    running.delete(taskId);
    finish(taskId, step, decideOutcome({ step, stopped: run.stopped, ...output }));
  });
}

function newSessionPrompt({ task, project, isRerun, log = [] }) {
  const rows = db.prepare('SELECT * FROM task_steps WHERE task_id=?').all(task.id).sort(stepOrder);
  const index = STEPS.indexOf(task.step);
  const own = rows[index];
  const returned = own.return_from && rows.find((r) => r.step === own.return_from);
  const inputs = db.prepare("SELECT * FROM messages WHERE task_id=? AND role='user' ORDER BY id").all(task.id).map(parseMessage);
  return buildPrompt({
    project, task, step: task.step, isRerun, log,
    skills: stepSkills(project.id, task.step),
    results: rows.slice(0, index).filter((r) => r.result),
    returned: returned?.result ? returned : null,
    previous: own.result,
    inputs: inputs.filter((m) => STEPS.indexOf(m.step) <= index && !log.some((l) => l.id === m.id)),
    files: [...new Set(inputs.flatMap((m) => m.attachments.map((a) => a.path)))],
  });
}

function finish(taskId, step, { state, verdict, result, note }) {
  if (!findTask(taskId)) return; // deleted while running
  db.transaction(() => {
    if (state === 'done') {
      db.prepare("UPDATE task_steps SET state='done', verdict=?, result=?, stale=0, return_from=NULL WHERE task_id=? AND step=?").run(verdict, result, taskId, step);
      // Later results were based on the previous version of this one
      for (const later of STEPS.slice(STEPS.indexOf(step) + 1)) {
        db.prepare('UPDATE task_steps SET stale=1 WHERE task_id=? AND step=? AND result IS NOT NULL').run(taskId, later);
      }
    } else {
      // The last complete result stays readable, but it does not unlock the task
      db.prepare('UPDATE task_steps SET state=? WHERE task_id=? AND step=?').run(state, taskId, step);
    }
  })();
  if (note) addMessage(taskId, step, state === 'error' ? 'error' : 'system', note);
  changed(taskId);
  events.emit('finished', { taskId, step, state, verdict, runCount: findStep(taskId, step).run_count });
}

// ---------- Stopping ----------
function killRun(run) {
  run.stopped = true;
  const { child } = run;
  if (!child) return;
  killTree(child);
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL');
  }, 5000).unref();
}
export function stopStep(taskId) {
  allow(taskId, null, (a) => a.stop);
  const run = running.get(taskId);
  if (run) killRun(run);
}
export function stopAll() {
  for (const { child } of running.values()) if (child) killTree(child);
}
