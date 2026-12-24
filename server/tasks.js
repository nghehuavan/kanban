// Tasks and their steps: runs AI agents, stores the document of each step and applies the rules of workflow.js
import { EventEmitter } from 'node:events';
import { db, httpError } from './db.js';
import { documentPath, isDirectory, onlyUploads, removeUploads, writeDocuments } from './files.js';
import { stepKnowledge } from './knowledge.js';
import { getProject } from './settings.js';
import { STEPS, actionsFor, buildPrompt, buildReply, decideOutcome, documentName, takePlan, usesReferences, visibleText } from './workflow.js';
import { runCli, killRun, killTree } from './runner.js';

/**
 * Events: task, task_deleted, message, log_cleared, delta, and
 * finished { taskId, step, state, verdict, runCount, answered } once per run. answered: the agent only answered, and the step stays as it was.
 * An automatic mode only needs to listen to "finished" and call nextStep, returnStep and runStep.
 */
export const events = new EventEmitter();
const running = new Map(); // task id -> { child, stopped, messageId, unsaved }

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
  const steps = findSteps(id).map(({ step, state, verdict, result, stale, run_count, agent_name, agent_id, created_at, updated_at }) => ({ step, state, verdict, result, stale, run_count, agent_name, agent_id, created_at, updated_at }));
  const documents = db.prepare('SELECT id, step, version, content, verdict, author, created_at, updated_at FROM documents WHERE task_id=? ORDER BY id').all(id);
  return { ...summary(task), steps, documents, messages: db.prepare('SELECT * FROM messages WHERE task_id=? ORDER BY id').all(id).map(toMessage) };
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
const latestDocument = (taskId, step) => db.prepare('SELECT * FROM documents WHERE task_id=? AND step=? ORDER BY version DESC LIMIT 1').get(taskId, step);
/** The latest documents of these rows as files. start() writes them. */
const toReferences = (rows) => rows.map((r) => ({ step: r.step, version: latestDocument(r.task_id, r.step).version, path: documentPath(r.task_id, r.step), edited: editedAt(r.task_id, r.step) > 0 }));
/** Add a version and return its id, or null when nothing changed */
function addDocument(taskId, step, content, verdict, author) {
  const latest = latestDocument(taskId, step);
  if (latest?.content === content && latest.verdict === verdict) return null;
  return db.prepare('INSERT INTO documents (task_id, step, version, content, verdict, author) VALUES (?, ?, ?, ?, ?, ?)')
    .run(taskId, step, (latest?.version ?? 0) + 1, content, verdict, author).lastInsertRowid;
}
/** name: plan.md, coding.md, review.md or test.md. Without a version: the latest one. */
export function getDocument(taskId, name, version) {
  needTask(taskId);
  const step = STEPS.find((s) => documentName(s) === name);
  const document = version === undefined ? latestDocument(taskId, step)
    : db.prepare('SELECT * FROM documents WHERE task_id=? AND step=? AND version=?').get(taskId, step, version);
  if (!document) throw httpError(404, `This task has no ${name}${version === undefined ? '' : ' of this version'}`);
  return document;
}
/**
 * The user corrects plan.md by hand, which adds a version. The plan counts as complete again, and work based on the old one is outdated.
 * version is the one the user was looking at, so an edit never replaces a newer plan.
 */
export function savePlan(taskId, name, { content, version }) {
  const latest = getDocument(taskId, name);
  if (latest.step !== 'plan') throw httpError(400, 'Only plan.md can be edited');
  const result = String(content ?? '').trim();
  if (!result) throw httpError(400, 'The plan is empty');
  notRunning(taskId);
  if (findTask(taskId).step === 'done') throw httpError(409, 'Return the task to an earlier step first');
  if (version !== latest.version) throw httpError(409, 'The plan has changed since you opened it');
  const row = findStep(taskId, 'plan');
  if (result === latest.content && row.state === 'done' && !row.stale) return getTask(taskId);
  db.transaction(() => {
    complete(taskId, 'plan', null, result);
    const documentId = addDocument(taskId, 'plan', result, null, 'user');
    if (documentId) addMessage(taskId, 'plan', 'system', 'Edited plan.md', { documentId });
  })();
  return changed(taskId);
}
/** Coding had no plan and wrote one. It is stored at once, so it stays when Coding fails later. */
function savePlanFromCoding(taskId, plan, agent) {
  if (!findTask(taskId)) return; // deleted while its agent was still writing
  db.transaction(() => {
    setStep(taskId, 'plan', { state: 'done', verdict: null, result: plan, stale: 0, return_from: null, chat_state: null, agent_name: agent.name });
    const documentId = addDocument(taskId, 'plan', plan, null, 'agent');
    addMessage(taskId, 'plan', 'assistant', 'Written by the Coding step, because there was no plan.', { documentId });
  })();
  changed(taskId);
}
/** Store the document of a step. Later documents were based on its previous version. */
const complete = db.transaction((taskId, step, verdict, result) => {
  setStep(taskId, step, { state: 'done', verdict, result, stale: 0, return_from: null, chat_state: null });
  for (const later of STEPS.slice(STEPS.indexOf(step) + 1)) {
    db.prepare('UPDATE task_steps SET stale=1 WHERE task_id=? AND step=? AND result IS NOT NULL').run(taskId, later);
  }
});

// ---------- Messages ----------
/** Returns the id. A message with a document is final: it stays when the step runs again. */
function addMessage(taskId, step, role, content, { attachments = [], replyTo = null, documentId = null } = {}) {
  if (!findTask(taskId)) return null; // deleted while its agent was still writing
  const { lastInsertRowid } = db.prepare('INSERT INTO messages (task_id, step, role, content, attachments, reply_to, document_id, final) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(taskId, step, role, content, JSON.stringify(attachments), replyTo, documentId, documentId ? 1 : 0);
  events.emit('message', toMessage(db.prepare('SELECT * FROM messages WHERE id=?').get(lastInsertRowid)));
  return lastInsertRowid;
}
/** The text and files sent with an action, or null when there are none */
function readInput(body) {
  const content = String(body.content ?? '').trim();
  const attachments = onlyUploads(body.attachments);
  return content || attachments.length ? { content: content || 'See the attached files.', attachments } : null;
}
const addInput = (taskId, step, input, replyTo) => input && addMessage(taskId, step, 'user', input.content, { attachments: input.attachments, replyTo });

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
    if (row?.state !== 'idle') setStep(taskId, to, { stale: 1, return_from: row && !row.stale ? task.step : null, return_sent: 0 });
    addInput(taskId, to, readInput(body));
  })();
  return changed(taskId);
}

// ---------- Running ----------
export function runStep(taskId, { step: expected, ...body }) {
  const { task, row } = allow(taskId, expected, (a) => a.run);
  return start(task, () => {
    // The chat stays, without the log of the last run
    db.prepare("DELETE FROM messages WHERE task_id=? AND step=? AND role<>'user' AND final=0").run(taskId, task.step);
    events.emit('log_cleared', { task_id: taskId, step: task.step });
    addInput(taskId, task.step, readInput(body));
    setStep(taskId, task.step, { run_count: row.run_count + 1, session_id: null, chat_state: null });
    return { isReply: false, isRerun: row.run_count > 0 || !!row.result, log: [] };
  });
}
/** A message in the chat with the agent, inside its session. A new session starts when the old one cannot be continued. */
export function replyStep(taskId, { step: expected, ...body }) {
  const input = readInput(body);
  if (!input) throw httpError(400, 'Write a message first');
  const { task, row } = allow(taskId, expected, (a) => a.reply);
  return start(task, (agent) => {
    const log = chatLog(taskId, task.step);
    addInput(taskId, task.step, input, row.state === 'waiting' ? log.findLast((m) => m.role === 'assistant')?.content : null);
    setStep(taskId, task.step, { chat_state: row.chat_state ?? row.state });
    const canResume = row.session_id && row.session_agent_id === agent.id;
    return { isReply: true, isRerun: !!row.result || row.run_count > 1, log, session: canResume ? { id: row.session_id, news: newsFor(taskId, row) } : null };
  });
}
/** The chat of a step for a session that does not know it. A document is only named, because the prompt has the latest version. */
const chatLog = (taskId, step) => db.prepare(`SELECT m.id, m.role, m.content, d.version FROM messages m LEFT JOIN documents d ON d.id=m.document_id
  WHERE m.task_id=? AND m.step=? AND m.role IN ('user','assistant','tool') ORDER BY m.id`).all(taskId, step)
  .map(({ version, ...m }) => (version ? { ...m, content: [`Wrote ${documentName(step)} v${version}`, m.content].filter(Boolean).join('\n') } : m));

/** What the session of a step does not know yet: messages, newer documents, and the report of the step that sent the task back */
function newsFor(taskId, row) {
  const index = STEPS.indexOf(row.step);
  const messages = db.prepare("SELECT * FROM messages WHERE task_id=? AND role='user' AND id>? ORDER BY id").all(taskId, row.seen_message_id).map(toMessage)
    .filter((m) => m.step === row.step || (STEPS.indexOf(m.step) < index && isNeeded(row.step, m)));
  const isNew = (step) => latestDocument(taskId, step)?.id > row.seen_document_id;
  const rows = findSteps(taskId);
  const news = rows.slice(0, index + 1).filter((r) => r.result && isNew(r.step));
  const asFile = (r) => usesReferences(row.step) && r.step !== row.step;
  return {
    messages,
    documents: news.filter((r) => !asFile(r)),
    references: toReferences(news.filter(asFile)),
    returned: rows.find((r) => r.step === row.return_from && r.result && !row.return_sent),
    files: [...new Set(messages.flatMap((m) => m.attachments.map((a) => a.path)))],
  };
}
/** The latest document of a step includes the messages before it */
const includedUpTo = (taskId, step) => db.prepare('SELECT MAX(id) FROM messages WHERE document_id=?').pluck().get(latestDocument(taskId, step)?.id ?? 0) ?? 0;
/** The message of the last version the user wrote, or 0 */
const editedAt = (taskId, step) => db.prepare("SELECT MAX(m.id) FROM messages m JOIN documents d ON d.id=m.document_id WHERE d.task_id=? AND d.step=? AND d.author='user'").pluck().get(taskId, step) ?? 0;
/**
 * Whether `step` needs this message of an earlier step. Without the documents in its prompt, it needs all of them,
 * except those from before the user corrected the document by hand.
 */
const isNeeded = (step, m) => m.id > (usesReferences(step) ? editedAt : includedUpTo)(m.task_id, m.step);
/** The session has received everything there is now */
const markSeen = (taskId, step) => db.prepare(`UPDATE task_steps SET return_sent=1,
  seen_document_id=COALESCE((SELECT MAX(id) FROM documents WHERE task_id=@taskId), 0),
  seen_message_id=COALESCE((SELECT MAX(id) FROM messages WHERE task_id=@taskId), 0) WHERE task_id=@taskId AND step=@step`).run({ taskId, step });

const RETRY_DELAY = 1000;
/** Errors that can pass by themselves: another program locks the database, or the disk is full */
const isTemporary = (e) => /^SQLITE_(BUSY|LOCKED|FULL|IOERR)/.test(e.code);
/** Store something of a run. While the database cannot be written it waits in run.unsaved, so nothing is lost and the order stays. */
function save(run, action) {
  run.unsaved.push(action);
  if (run.unsaved.length === 1) flush(run);
}
function flush(run) {
  while (run.unsaved.length) {
    try {
      run.unsaved[0]();
    } catch (e) {
      console.error(e);
      if (isTemporary(e)) return void setTimeout(flush, RETRY_DELAY, run);
    }
    run.unsaved.shift();
  }
}

/** prepare(agent) records the request and returns { isReply, isRerun, log, session }. session: { id, news } to continue one, otherwise empty. */
function start(task, prepare) {
  const { id: taskId, step } = task;
  notRunning(taskId);
  const project = getProject(task.project_id);
  if (!isDirectory(project.path)) throw httpError(400, `The project folder does not exist: ${project.path}`);
  const { agent_id: ownAgentId } = findStep(taskId, step);
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(ownAgentId ?? project.steps[step].agent_id);
  const needsPlan = step === 'coding' && !findStep(taskId, 'plan').result;
  const isOutdated = !!findStep(taskId, step).stale;
  if (usesReferences(step)) {
    const earlier = STEPS.slice(0, STEPS.indexOf(step));
    writeDocuments(taskId, db.prepare('SELECT step, version, content FROM documents WHERE task_id=?').all(taskId).filter((d) => earlier.includes(d.step)));
  }

  const { request, prompt } = db.transaction(() => {
    const r = { ...prepare(agent), isOutdated, needsPlan };
    setStep(taskId, step, { state: 'running', agent_name: agent.name });
    return { request: r, prompt: r.session ? buildReply(step, { ...r.session.news, isOutdated, needsPlan }) : newSessionPrompt(task, project, r) };
  })();
  const run = { child: null, stopped: false, messageId: null, unsaved: [] };
  running.set(taskId, run);
  let planMissing = needsPlan;
  const hooks = {
    onSession: (id) => save(run, () => setStep(taskId, step, { session_id: id, session_agent_id: agent.id })),
    onText: (text) => {
      const { plan, rest } = planMissing ? takePlan(text) : { plan: null, rest: text };
      if (plan) {
        planMissing = false;
        save(run, () => savePlanFromCoding(taskId, plan, agent));
      }
      const content = visibleText(rest);
      if (content) save(run, () => { run.messageId = addMessage(taskId, step, 'assistant', content); });
    },
    onTool: (description) => save(run, () => addMessage(taskId, step, 'tool', description)),
    onDelta: (key, text) => events.emit('delta', { task_id: taskId, step, key, text: visibleText(text) }),
  };
  const launch = (text, sessionId) => {
    const { child, done } = runCli(agent, { prompt: text, sessionId, cwd: project.path }, hooks);
    run.child = child;
    done.then((output) => {
      run.child = null; // it has ended, so Stop must not look for it any more
      // Antigravity does not say why it could not continue. The next message then starts a new session.
      const unusable = output.sessionLost || (agent.type === 'antigravity' && output.cliError && !output.texts.length);
      if (sessionId && unusable && !run.stopped) {
        save(run, () => setStep(taskId, step, { session_id: null }));
        if (output.sessionLost) return launch(newSessionPrompt(task, project, request), null);
      }
      const outcome = decideOutcome({ step, stopped: run.stopped, isReply: request.isReply, hasDocument: !!findStep(taskId, step)?.result, ...output });
      if (outcome.state === 'done' && planMissing) outcome.note = [outcome.note, 'The agent gave no plan.md.'].filter(Boolean).join('\n');
      return finish(taskId, step, run, outcome);
    }).catch((e) => {
      console.error(e);
      finish(taskId, step, run, { state: 'error', note: e.message });
    });
  };
  launch(prompt, request.session?.id ?? null);
  return changed(taskId);
}

function newSessionPrompt(task, project, { isReply, isRerun, isOutdated, needsPlan, log }) {
  const rows = findSteps(task.id);
  const index = STEPS.indexOf(task.step);
  const own = rows[index];
  const earlier = rows.slice(0, index);
  const written = earlier.filter((r) => r.result);
  const names = (list) => list.map((r) => r.step);
  const inputs = db.prepare("SELECT * FROM messages WHERE task_id=? AND role='user' ORDER BY id").all(task.id).map(toMessage);
  return buildPrompt({
    project, task, step: task.step, isReply, isRerun, isOutdated, needsPlan, log,
    knowledge: stepKnowledge(project.id, task.step),
    ...(usesReferences(task.step) ? { documents: [], references: toReferences(written) } : { documents: written }),
    skipped: names(earlier.filter((r) => !r.result)),
    outdated: names(written.filter((r) => r.stale)),
    returned: rows.find((r) => r.step === own.return_from && r.result),
    previous: own.result,
    inputs: inputs.filter((m) => (m.step === task.step ? !log.some((l) => l.id === m.id) : STEPS.indexOf(m.step) < index && isNeeded(task.step, m))),
    files: [...new Set(inputs.flatMap((m) => m.attachments.map((a) => a.path)))],
  });
}

/** The task counts as running until its result is stored. A result that cannot be stored is an error of this task only. */
function finish(taskId, step, run, outcome) {
  save(run, () => {
    try {
      storeOutcome(taskId, step, run, outcome);
    } catch (e) {
      if (isTemporary(e)) throw e; // try again later
      console.error(e);
      outcome = { state: 'error', note: `The result could not be saved: ${e.message}` };
      storeOutcome(taskId, step, run, outcome);
    }
  });
  save(run, () => running.delete(taskId));
  save(run, () => {
    if (!findTask(taskId)) return; // deleted while running
    changed(taskId);
    const row = findStep(taskId, step);
    events.emit('finished', { taskId, step, state: row.state, verdict: row.verdict, runCount: row.run_count, answered: outcome.state === 'answer' });
  });
}
const storeOutcome = db.transaction((taskId, step, run, { state, verdict, result, message, note }) => {
  if (!findTask(taskId)) return; // deleted while running
  const answered = state === 'answer';
  let documentId = null;
  if (state === 'done') {
    complete(taskId, step, verdict, result);
    documentId = addDocument(taskId, step, result, verdict, 'agent');
    closeMessage(taskId, step, run, message || (documentId ? '' : `${documentName(step)} is unchanged.`), documentId);
  } else {
    // The last document stays readable, but it does not unlock the task. After a chat, an answer gives the state from before it back,
    // unless the agent was interrupted in a step that changes files.
    const { chat_state: before } = findStep(taskId, step);
    const halfDone = ['error', 'stopped'].includes(state) && ['coding', 'test'].includes(step);
    setStep(taskId, step, answered ? { state: before, chat_state: null } : { state, chat_state: halfDone ? null : before });
    // A stopped agent has not said anything final
    if (answered) closeMessage(taskId, step, run, visibleText(message), null);
    else if (state !== 'stopped') db.prepare('UPDATE messages SET final=1 WHERE id=?').run(run.messageId);
  }
  if (note) addMessage(taskId, step, state === 'error' ? 'error' : 'system', note);
  if (state !== 'error' && state !== 'stopped') markSeen(taskId, step);
});
/** The last message of a run becomes its reply in the chat, with the version it brought */
function closeMessage(taskId, step, run, content, documentId) {
  const id = run.messageId ?? addMessage(taskId, step, 'assistant', content);
  db.prepare('UPDATE messages SET content=?, document_id=?, final=1 WHERE id=?').run(content, documentId, id);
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
