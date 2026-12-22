// Tasks and their steps: runs AI agents, stores the document of each step and applies the rules of workflow.js
import { EventEmitter } from 'node:events';
import { db, httpError } from './db.js';
import { isDirectory, onlyUploads, removeUploads } from './files.js';
import { stepKnowledge } from './knowledge.js';
import { getProject } from './settings.js';
import { STEPS, actionsFor, buildPrompt, buildReply, decideOutcome, documentName, stripMarker } from './workflow.js';
import { runCli, killRun, killTree } from './runner.js';

/**
 * Events: task, task_deleted, message, message_deleted, log_cleared, delta, and
 * finished { taskId, step, state, verdict, runCount } once per run.
 * An automatic mode only needs to listen to "finished" and call nextStep, returnStep and runStep.
 */
export const events = new EventEmitter();
const running = new Map(); // task id -> { child, stopped }

// ---------- Reading ----------
const findTask = (id) => db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
const findStep = (taskId, step) => db.prepare('SELECT * FROM task_steps WHERE task_id=? AND step=?').get(taskId, step);
/** The rows of all steps, in workflow order */
const findSteps = (taskId) => STEPS.map((step) => findStep(taskId, step));
function setStep(taskId, step, fields) {
  db.prepare(`UPDATE task_steps SET ${Object.keys(fields).map((f) => `${f}=@${f}`)} WHERE task_id=@taskId AND step=@step`).run({ ...fields, taskId, step });
}
function needTask(id) {
  const task = findTask(id);
  if (!task) throw httpError(404, 'Task not found');
  return task;
}
const toMessage = (m) => ({ ...m, attachments: JSON.parse(m.attachments) });

/** What a card needs: the task, the state of its current step and the allowed actions */
function summary(task) {
  const row = findStep(task.id, task.step); // none for Done
  const { state = 'done', verdict = null, stale = 0, agent_id = null } = row || {};
  return { ...task, state, verdict, stale, agent_id, actions: actionsFor(task.step, row) };
}
export const listTasks = (projectId) => db.prepare('SELECT * FROM tasks WHERE project_id=? ORDER BY position, id').all(projectId).map(summary);
/** Everything the task panel needs */
export function getTask(id) {
  const task = needTask(id);
  const steps = findSteps(id).map(({ step, state, verdict, result, stale, run_count, agent_name, agent_id }) => ({ step, state, verdict, result, stale, run_count, agent_name, agent_id }));
  return { ...summary(task), steps, messages: db.prepare('SELECT * FROM messages WHERE task_id=? ORDER BY id').all(id).map(toMessage) };
}
/** Tell the page about a change and return the full task */
function changed(taskId) {
  events.emit('task', summary(findTask(taskId)));
  return getTask(taskId);
}

// ---------- Tasks ----------
const lastPosition = (projectId, step) => db.prepare('SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE project_id=? AND step=?').pluck().get(projectId, step);

export const createTask = db.transaction((body) => {
  const title = String(body.title ?? '').trim();
  if (!title) throw httpError(400, 'Title is required');
  const { id: projectId } = getProject(body.project_id);
  const { lastInsertRowid: id } = db.prepare('INSERT INTO tasks (project_id, title, description, position) VALUES (?, ?, ?, ?)')
    .run(projectId, title, String(body.description ?? '').trim(), lastPosition(projectId, 'plan'));
  for (const step of STEPS) db.prepare('INSERT INTO task_steps (task_id, step) VALUES (?, ?)').run(id, step);
  return changed(id);
});
export function updateTask(id, body) {
  const t = needTask(id);
  if (body.title !== undefined) t.title = String(body.title).trim() || t.title;
  if (body.description !== undefined) t.description = String(body.description ?? '').trim();
  if (Number.isFinite(body.position)) t.position = body.position;
  db.prepare('UPDATE tasks SET title=@title, description=@description, position=@position WHERE id=@id').run(t);
  return changed(id);
}
/** Choose the AI agent of one step of this task. null: the one of the project. Applies from the next run. */
export function setAgent(taskId, { step, agent_id: agentId }) {
  needTask(taskId);
  if (!STEPS.includes(step)) throw httpError(400, 'Unknown step');
  const id = agentId === null ? null : Number(agentId) || 0;
  if (id !== null && !db.prepare('SELECT 1 FROM agents WHERE id=?').get(id)) throw httpError(400, 'Unknown AI agent');
  setStep(taskId, step, { agent_id: id });
  return changed(taskId);
}
export function deleteTask(id) {
  const run = running.get(id);
  db.prepare('DELETE FROM tasks WHERE id=?').run(id);
  if (run) killRun(run);
  removeUploads(id);
  events.emit('task_deleted', { id });
}
export function deleteProject(id) {
  for (const taskId of db.prepare('SELECT id FROM tasks WHERE project_id=?').pluck().all(id)) deleteTask(taskId);
  db.prepare('DELETE FROM projects WHERE id=?').run(id);
}

// ---------- Step documents ----------
/** name: plan.md, coding.md, review.md or test.md */
export function getDocument(taskId, name) {
  needTask(taskId);
  const row = findSteps(taskId).find((r) => documentName(r.step) === name);
  if (!row?.result) throw httpError(404, `This task has no ${name}`);
  return row;
}
/**
 * The user corrects plan.md by hand. The plan counts as complete again, and work based on the old one is outdated.
 * run_count is the run the user was looking at, so an edit never replaces a newer plan.
 */
export function savePlan(taskId, name, { content, run_count: runCount }) {
  const row = getDocument(taskId, name);
  if (row.step !== 'plan') throw httpError(400, 'Only plan.md can be edited');
  const result = String(content ?? '').trim();
  if (!result) throw httpError(400, 'The plan is empty');
  notRunning(taskId);
  if (findTask(taskId).step === 'done') throw httpError(409, 'Return the task to an earlier step first');
  if (runCount !== row.run_count) throw httpError(409, 'The plan has changed since you opened it');
  if (result === row.result && row.state === 'done' && !row.stale) return getTask(taskId);
  db.transaction(() => {
    complete(taskId, 'plan', null, result);
    db.prepare('UPDATE task_steps SET session_id=NULL WHERE task_id=?').run(taskId); // open sessions only know the old plan
  })();
  return changed(taskId);
}
/** Store the document of a step. Later documents were based on its previous version. */
const complete = db.transaction((taskId, step, verdict, result) => {
  setStep(taskId, step, { state: 'done', verdict, result, stale: 0, return_from: null });
  for (const later of STEPS.slice(STEPS.indexOf(step) + 1)) {
    db.prepare('UPDATE task_steps SET stale=1 WHERE task_id=? AND step=? AND result IS NOT NULL').run(taskId, later);
  }
});

// ---------- Messages ----------
function addMessage(taskId, step, role, content, attachments = [], replyTo = null) {
  if (!findTask(taskId)) return; // deleted while its agent was still writing
  const { lastInsertRowid } = db.prepare('INSERT INTO messages (task_id, step, role, content, attachments, reply_to) VALUES (?, ?, ?, ?, ?, ?)')
    .run(taskId, step, role, content, JSON.stringify(attachments), replyTo);
  events.emit('message', toMessage(db.prepare('SELECT * FROM messages WHERE id=?').get(lastInsertRowid)));
}
/** The text and files sent with an action, or null when there are none */
function readInput(body) {
  const content = String(body.content ?? '').trim();
  const attachments = onlyUploads(body.attachments);
  return content || attachments.length ? { content: content || 'See the attached files.', attachments } : null;
}
const addInput = (taskId, step, input, replyTo) => input && addMessage(taskId, step, 'user', input.content, input.attachments, replyTo);
/** The user can remove feedback that no longer applies, so later runs do not receive it */
export function deleteInput(taskId, messageId) {
  needTask(taskId);
  notRunning(taskId);
  const r = db.prepare("DELETE FROM messages WHERE id=? AND task_id=? AND role='user'").run(messageId, taskId);
  if (!r.changes) throw httpError(404, 'Message not found');
  events.emit('message_deleted', { task_id: taskId, id: messageId });
}

// ---------- Moving ----------
function notRunning(taskId) {
  if (running.has(taskId)) throw httpError(409, 'Wait for the agent to finish first');
}
/** Check an action against the rules. `expected` is the step the user was looking at. */
function allow(taskId, expected, pick) {
  const task = needTask(taskId);
  if (expected && expected !== task.step) throw httpError(409, 'This task has already moved to another step');
  const row = findStep(taskId, task.step);
  const allowed = pick(actionsFor(task.step, row));
  if (!allowed) throw httpError(409, 'This action is not available in the current state of the task');
  return { task, row, allowed };
}
/** position: where the card was dropped. Without it: the end of the column. */
const moveTo = (task, step, position) => db.prepare('UPDATE tasks SET step=?, position=? WHERE id=?').run(step, Number.isFinite(position) ? position : lastPosition(task.project_id, step), task.id);

/** Move on to a later column. Without `to`: to the next one, and only when the step succeeded. */
export function nextStep(taskId, { step, to, position }) {
  const { task, allowed } = allow(taskId, step, (a) => (to === undefined ? a.next : a.moveTo.includes(to) && to));
  moveTo(task, allowed, position);
  return changed(taskId);
}
export function returnStep(taskId, { step, to, ...body }) {
  const { task, row } = allow(taskId, step, (a) => a.returnTo.includes(to));
  db.transaction(() => {
    moveTo(task, to, body.position);
    // Coming back from a step that ran means the earlier work has to be done again.
    // Its report is passed on, unless it is outdated and was already handled.
    if (row?.state !== 'idle') setStep(taskId, to, { stale: 1, return_from: row && !row.stale ? task.step : null });
    addInput(taskId, to, readInput(body));
  })();
  return changed(taskId);
}

// ---------- Running ----------
export function runStep(taskId, { step: expected, ...body }) {
  const { task, row } = allow(taskId, expected, (a) => a.run);
  return start(task, () => {
    // The conversation stays, without the log of the last run and its document, which the new run replaces
    db.prepare("DELETE FROM messages WHERE task_id=? AND step=? AND role<>'user' AND final=0").run(taskId, task.step);
    db.prepare("UPDATE messages SET content=? WHERE task_id=? AND step=? AND role='assistant' AND content=?").run(`Wrote ${documentName(task.step)} (earlier run)`, taskId, task.step, row.result);
    events.emit('log_cleared', { task_id: taskId, step: task.step });
    addInput(taskId, task.step, readInput(body));
    setStep(taskId, task.step, { run_count: row.run_count + 1, session_id: null });
    return { isRerun: row.run_count > 0, log: [] };
  });
}
/** Answer the agent inside its session. A new session starts when the old one cannot be resumed. */
export function replyStep(taskId, { step: expected, ...body }) {
  const input = readInput(body);
  if (!input) throw httpError(400, 'Write an answer first');
  const { task, row } = allow(taskId, expected, (a) => a.reply);
  return start(task, (agent) => {
    const log = db.prepare("SELECT id, role, content FROM messages WHERE task_id=? AND step=? AND role IN ('user','assistant','tool') ORDER BY id").all(taskId, task.step);
    addInput(taskId, task.step, input, log.findLast((m) => m.role === 'assistant')?.content);
    if (row.session_id && row.session_agent_id === agent.id) {
      return { sessionId: row.session_id, prompt: buildReply(task.step, input.content, input.attachments.map((a) => a.path)) };
    }
    return { isRerun: row.run_count > 1, log };
  });
}

/** prepare(agent) records the request and returns { sessionId, prompt } or, for a new session, { isRerun, log } */
function start(task, prepare) {
  const { id: taskId, step } = task;
  notRunning(taskId);
  const project = getProject(task.project_id);
  if (!isDirectory(project.path)) throw httpError(400, `The project folder does not exist: ${project.path}`);
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(findStep(taskId, step).agent_id ?? project.steps[step].agent_id);

  const { sessionId, prompt } = db.transaction(() => {
    const request = prepare(agent);
    setStep(taskId, step, { state: 'running', agent_name: agent.name });
    return request.prompt ? request : { prompt: newSessionPrompt(task, project, request) };
  })();
  const run = { child: null, stopped: false };
  running.set(taskId, run);
  const { child, done } = runCli(agent, { prompt, sessionId, cwd: project.path }, {
    onSession: (id) => setStep(taskId, step, { session_id: id, session_agent_id: agent.id }),
    onText: (content) => { if (stripMarker(content)) addMessage(taskId, step, 'assistant', stripMarker(content)); },
    onTool: (description) => addMessage(taskId, step, 'tool', description),
    onDelta: (key, text) => events.emit('delta', { task_id: taskId, step, key, text: stripMarker(text) }),
  });
  run.child = child;
  done.then((output) => {
    running.delete(taskId);
    finish(taskId, step, decideOutcome({ step, stopped: run.stopped, ...output }));
  });
  return changed(taskId);
}

function newSessionPrompt(task, project, { isRerun, log }) {
  const rows = findSteps(task.id);
  const index = STEPS.indexOf(task.step);
  const own = rows[index];
  const earlier = rows.slice(0, index);
  const names = (list) => list.map((r) => r.step);
  const inputs = db.prepare("SELECT * FROM messages WHERE task_id=? AND role='user' ORDER BY id").all(task.id).map(toMessage);
  return buildPrompt({
    project, task, step: task.step, isRerun, log,
    knowledge: stepKnowledge(project.id, task.step),
    documents: earlier.filter((r) => r.result),
    skipped: names(earlier.filter((r) => !r.result)),
    outdated: names(earlier.filter((r) => r.result && r.stale)),
    returned: rows.find((r) => r.step === own.return_from && r.result),
    previous: own.result,
    inputs: inputs.filter((m) => STEPS.indexOf(m.step) <= index && !log.some((l) => l.id === m.id)),
    files: [...new Set(inputs.flatMap((m) => m.attachments.map((a) => a.path)))],
  });
}

function finish(taskId, step, { state, verdict, result, note }) {
  if (!findTask(taskId)) return; // deleted while running
  if (state === 'done') complete(taskId, step, verdict, result);
  else setStep(taskId, step, { state }); // the last document stays readable, but it does not unlock the task
  // A stopped agent has not said anything final
  if (state !== 'stopped') db.prepare("UPDATE messages SET final=1 WHERE id=(SELECT MAX(id) FROM messages WHERE task_id=? AND step=? AND role='assistant')").run(taskId, step);
  if (note) addMessage(taskId, step, state === 'error' ? 'error' : 'system', note);
  changed(taskId);
  events.emit('finished', { taskId, step, state, verdict, runCount: findStep(taskId, step).run_count });
}

// ---------- Stopping ----------
export function stopStep(taskId) {
  allow(taskId, null, (a) => a.stop);
  const run = running.get(taskId);
  if (run) killRun(run);
  return getTask(taskId);
}
export function stopAll() {
  for (const { child } of running.values()) if (child) killTree(child);
}
