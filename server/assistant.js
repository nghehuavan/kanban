// The assistant of a project: a chat with an agent that reads the board through its own tools
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { db, httpError } from './db.js';
import { ASSISTANT_RULES, folderOf, guardMentions, lockAgent, prepareCli, toolList, unguard } from './assistant-cli.js';
import { handleRpc, localTime } from './assistant-tools.js';
import { applyChanges, prepare } from './proposals.js';
import { killRun, killTree, runCli } from './runner.js';
import { getProject } from './settings.js';
import { events as taskEvents, getTask } from './tasks.js';
import { STEP_NAMES, documentName, section } from './workflow.js';

/** Events: assistant { project_id, chat_id, running, activity, delta, message, deleted }. Only the fields that changed are there. */
export const events = new EventEmitter();
const runs = new Map(); // project id -> { projectId, chatId, token, child, stopped, activity }
const watched = new Map(); // task id -> id of the proposal that started its agent
const reports = new Map(); // project id -> results the assistant has not told the user yet
const CONVERSATION_LIMIT = 20000; // characters; Antigravity gets the prompt on the command line

let boardUrl = '';
/** Where the CLI reaches this server */
export const setBoardUrl = (url) => { boardUrl = url; };

// ---------- Chats ----------
const findChat = (id) => db.prepare('SELECT * FROM assistant_chats WHERE id=?').get(id);
function needChat(id, projectId) {
  const chat = findChat(id);
  if (!chat || (projectId !== undefined && chat.project_id !== projectId)) throw httpError(404, 'Chat not found');
  return chat;
}
const toMessage = ({ changes, ...m }) => ({ ...m, changes: changes && JSON.parse(changes) });
const listMessages = (chatId) => db.prepare('SELECT * FROM assistant_messages WHERE chat_id=? ORDER BY id').all(chatId).map(toMessage);
const findMessage = (id) => { const m = db.prepare('SELECT * FROM assistant_messages WHERE id=?').get(id); return m && toMessage(m); };
const createChat = (projectId, title) => db.prepare('INSERT INTO assistant_chats (project_id, title) VALUES (?, ?)').run(projectId, title.replace(/\s+/g, ' ').slice(0, 60)).lastInsertRowid;
const isRunning = (chat) => runs.get(chat.project_id)?.chatId === chat.id;

export function listChats(projectId) {
  getProject(projectId);
  const run = runs.get(projectId);
  return {
    chats: db.prepare('SELECT id, title, created_at, updated_at FROM assistant_chats WHERE project_id=? ORDER BY id DESC').all(projectId),
    running: run ? { chat_id: run.chatId, activity: run.activity } : null,
  };
}
export function getChat(id) {
  const chat = needChat(id);
  return { id: chat.id, project_id: chat.project_id, title: chat.title, created_at: chat.created_at, updated_at: chat.updated_at, running: isRunning(chat), messages: listMessages(id) };
}
/** Its messages go with it. An agent that was started from the chat goes on, but its result is told nowhere. */
export function deleteChat(id) {
  const chat = needChat(id);
  if (isRunning(chat)) throw httpError(409, 'Stop the assistant first');
  db.prepare('DELETE FROM assistant_chats WHERE id=?').run(id);
  if (reports.has(chat.project_id)) reports.set(chat.project_id, reports.get(chat.project_id).filter((r) => r.chatId !== id));
  tell(chat, { deleted: true });
}
const tell = (chat, news) => events.emit('assistant', { project_id: chat.project_id, chat_id: chat.id, running: isRunning(chat), ...news });
function addMessage(chatId, role, content, changes) {
  const chat = findChat(chatId);
  if (!chat) return null; // its project was deleted while the agent was still writing
  const { lastInsertRowid: id } = db.prepare('INSERT INTO assistant_messages (chat_id, role, content, changes, state) VALUES (?, ?, ?, ?, ?)')
    .run(chatId, role, content, changes ? JSON.stringify(changes) : null, changes ? 'pending' : null);
  tell(chat, { message: findMessage(id) });
  return id;
}

// ---------- What the agent is told ----------
/** The whole prompt of a new session */
function sessionPrompt(project, agent, earlier, turn) {
  const own = project.assistant;
  return [
    ASSISTANT_RULES,
    toolList(agent),
    project.rules && section('project_rules', project.rules),
    project.prompt && section('project_prompt', project.prompt),
    own.rules && section('assistant_rules', own.rules),
    own.prompt && section('assistant_prompt', own.prompt),
    own.skills && section('skills', own.skills),
    earlier.length && section('conversation', 'What was said in this chat before:', conversation(earlier)),
    turn,
  ].filter(Boolean).join('\n\n');
}
function conversation(messages) {
  const text = messages.filter((m) => m.role !== 'error').map((m) => `${m.role}: ${m.content}`).join('\n\n');
  return text.length > CONVERSATION_LIMIT ? `(The beginning is left out.)\n${text.slice(-CONVERSATION_LIMIT)}` : text;
}
/** What a session does not know yet. last: the section with the message or the result */
const turnPrompt = (project, task, results, last) => [
  section('context', `Now: ${localTime(new Date())}`, `Open project: ${project.id} "${project.name}"`, task && `Open task: "${task.title}" (task:${task.id}), in the column ${STEP_NAMES[task.step]}`),
  results,
  last,
].filter(Boolean).join('\n\n');
/** What the user did with the latest proposals */
function proposalResults(messages) {
  const proposals = messages.filter((m) => m.role === 'proposal').slice(-5);
  const ended = (result) => (result.outcome ? resultText(result.outcome) : 'running');
  const outcome = ({ type, result }) => (!result ? 'not selected' : !result.ok ? `failed: ${result.error}` : type === 'run_step' ? ended(result) : 'done');
  return proposals.length && section('proposal_results', ...proposals.map((m) => [`"${m.content}": ${m.state === 'pending' ? 'waiting for the user' : m.state}`,
    ...(m.state === 'applied' ? m.changes.map((c) => `- ${c.label}: ${outcome(c)}`) : [])].join('\n')));
}

// ---------- Running ----------
export function send(projectId, body) {
  const project = getProject(projectId);
  const content = String(body.content ?? '').trim();
  if (!content) throw httpError(400, 'Write a message first');
  if (runs.has(projectId)) throw httpError(409, 'The assistant is already answering in this project');
  const task = body.task_id ? getTask(body.task_id) : null;
  const chatId = body.chat_id ? needChat(body.chat_id, projectId).id : createChat(projectId, content);
  const earlier = listMessages(chatId);
  addMessage(chatId, 'user', content);
  start(project, needChat(chatId), earlier, turnPrompt(project, task, proposalResults(earlier), section('message', content)));
  return getChat(chatId);
}

function start(project, chat, earlier, turn) {
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(project.assistant.agent_id);
  const run = { projectId: project.id, chatId: chat.id, token: randomUUID(), child: null, stopped: false, activity: '' };
  runs.set(project.id, run);
  const setSession = (id) => db.prepare('UPDATE assistant_chats SET session_id=?, session_agent_id=? WHERE id=?').run(id, agent.id, chat.id);
  const hooks = {
    onSession: setSession,
    onText() {}, // the last text is the answer, see finish()
    onTool() {}, // the calls arrive at handleMcp()
    onDelta: (key, delta) => { if (!run.stopped) tell(chat, { delta: unguard(delta) }); },
  };
  const launch = (prompt, sessionId) => {
    const { args, cwd, cleanup } = prepareCli(agent, { projectId: project.id, url: `${boardUrl}/api/assistant/mcp`, token: run.token });
    const { child, done } = runCli(lockAgent(agent), { prompt: guardMentions(prompt), sessionId, cwd, args }, hooks);
    run.child = child;
    done.then((output) => {
      cleanup();
      // Antigravity does not say why it could not continue. The next message then starts a new session.
      const unusable = output.sessionLost || (agent.type === 'antigravity' && output.cliError && !output.texts.length);
      if (sessionId && unusable && !run.stopped) {
        setSession(null);
        if (output.sessionLost) return launch(sessionPrompt(project, agent, earlier, turn), null);
      }
      return finish(run, output);
    }).catch((e) => {
      console.error(e);
      finish(run, { cliError: e.message, texts: [] });
    });
  };
  const canResume = chat.session_id && chat.session_agent_id === agent.id;
  try {
    launch(canResume ? turn : sessionPrompt(project, agent, earlier, turn), canResume ? chat.session_id : null);
  } catch (e) {
    runs.delete(project.id);
    throw e;
  }
  tell(chat, {});
}
function finish(run, { cliError, texts }) {
  if (runs.get(run.projectId) !== run) return; // the project was deleted
  runs.delete(run.projectId);
  if (run.stopped) addMessage(run.chatId, 'system', 'Stopped');
  else if (cliError) addMessage(run.chatId, 'error', cliError);
  else if (texts.length) addMessage(run.chatId, 'assistant', unguard(texts.at(-1)));
  else addMessage(run.chatId, 'error', 'The agent gave no answer');
  reportNext(run.projectId);
}

export function stop(projectId) {
  if (!runs.has(projectId)) throw httpError(409, 'The assistant is not running');
  killRun(runs.get(projectId));
}
/** Call before the project is deleted. Its chats go with it. */
export function forget(projectId) {
  const run = runs.get(projectId);
  runs.delete(projectId);
  reports.delete(projectId);
  if (run) killRun(run);
  fs.rmSync(folderOf(projectId), { recursive: true, force: true });
}
export function stopAll() {
  for (const { child } of runs.values()) if (child) killTree(child);
}

// ---------- Proposals ----------
function propose(chatId, { summary, changes }) {
  const { project_id: projectId } = needChat(chatId);
  const id = addMessage(chatId, 'proposal', String(summary ?? '').trim() || 'Proposed changes', prepare(changes, projectId));
  return { proposal_id: id, state: 'pending', note: 'The user sees it now and decides.' };
}
/** A change from a tool outside the app gets its own chat, where the user decides. A change that cannot work leaves none. */
export function proposeFromOutside(projectId, change) {
  const changes = prepare([change], projectId);
  const chatId = createChat(projectId, `API: ${changes[0].label}`);
  const id = addMessage(chatId, 'proposal', 'Proposed by a tool outside the app', changes);
  return { proposal_id: id, chat_id: chatId, state: 'pending', note: 'Nothing has changed yet. The user decides in the Assistant panel.' };
}
function needPending(id) {
  const message = findMessage(id);
  if (message?.role !== 'proposal') throw httpError(404, 'Proposal not found');
  if (message.state !== 'pending') throw httpError(409, `This proposal is already ${message.state}`);
  return message;
}
function saveProposal(id, state, changes) {
  db.prepare('UPDATE assistant_messages SET state=?, changes=? WHERE id=?').run(state, JSON.stringify(changes), id);
  const message = findMessage(id);
  tell(findChat(message.chat_id), { message });
  return message;
}
/** indexes: the changes the user selected. One that fails does not stop the others. */
export function applyProposal(id, { indexes }) {
  const { changes } = needPending(id);
  if (!Array.isArray(indexes) || !indexes.length || indexes.some((i) => !Number.isInteger(i) || !changes[i])) throw httpError(400, 'Select what to apply');
  db.prepare("UPDATE assistant_messages SET state='applied' WHERE id=?").run(id); // first, so nothing is ever applied twice
  applyChanges(changes, indexes);
  for (const { type, result } of changes) if (type === 'run_step' && result?.ok) watched.set(result.task_id, id);
  return saveProposal(id, 'applied', changes);
}
export const dismissProposal = (id) => saveProposal(id, 'dismissed', needPending(id).changes);

// ---------- Results of the runs the user approved ----------
/** outcome: { state, verdict, answered } */
function resultText({ state, verdict, answered }) {
  if (answered) return 'answered';
  if (state === 'waiting') return 'has a question';
  if (state === 'deleted') return 'the task was deleted';
  if (state !== 'done') return `finished: ${state === 'stopped' ? 'Stopped' : 'Error'}`;
  return `finished: ${{ pass: 'Passed', fail: 'Failed' }[verdict] ?? 'Finished'}`;
}
/** Store how a run ended and say it in its chat. Returns the proposal, or null when the chat is gone. */
function closeRun(proposalId, outcome, content) {
  const proposal = findMessage(proposalId);
  if (!proposal) return null;
  proposal.changes[0].result.outcome = outcome;
  saveProposal(proposalId, proposal.state, proposal.changes);
  addMessage(proposal.chat_id, 'system', content);
  return proposal;
}
/** tasks.js must go on, whatever happens here */
const safely = (handle) => (payload) => { try { handle(payload); } catch (e) { console.error(e); } };

taskEvents.on('finished', safely(({ taskId, step, state, verdict: latest, answered }) => {
  const verdict = state === 'done' ? latest : null; // a run that broke leaves the verdict of the one before
  const proposalId = watched.get(taskId);
  if (!watched.delete(taskId)) return; // started on the board
  const { title } = getTask(taskId);
  const result = `${STEP_NAMES[step]} of "${title}" ${resultText({ state, verdict, answered })}`;
  const proposal = closeRun(proposalId, { state, verdict, answered }, result);
  if (!proposal || state === 'stopped') return; // the user stopped it and knows
  const { project_id: projectId } = findChat(proposal.chat_id);
  const where = answered || state === 'waiting' ? 'Its message is in get_messages.' : state === 'error' ? 'The reason is in get_messages.' : `It wrote ${documentName(step)}.`;
  reports.set(projectId, [...(reports.get(projectId) ?? []), { chatId: proposal.chat_id, text: section('run_result', `${result} (task:${taskId})`, where) }]);
  reportNext(projectId);
}));
taskEvents.on('task_deleted', safely(({ id }) => {
  const proposalId = watched.get(id);
  if (watched.delete(id)) closeRun(proposalId, { state: 'deleted', verdict: null, answered: false }, 'The task was deleted while its agent was running');
}));
/** Let the assistant tell the user about the next result, unless it is busy. finish() calls this again. */
function reportNext(projectId) {
  const waiting = reports.get(projectId) ?? [];
  if (runs.has(projectId) || !waiting.length) return;
  const { chatId, text } = waiting.shift();
  const chat = findChat(chatId);
  if (!chat) return;
  try {
    const project = getProject(projectId);
    const earlier = listMessages(chatId);
    start(project, chat, earlier, turnPrompt(project, null, proposalResults(earlier), text));
  } catch (e) {
    console.error(e);
    addMessage(chatId, 'error', e.message);
  }
}
/** A run cannot survive a restart. Call only once this process owns the port. */
export function markInterrupted() {
  for (const { id } of db.prepare("SELECT id FROM assistant_messages WHERE role='proposal' AND state='applied'").all()) {
    const [{ type, label, result }] = findMessage(id).changes;
    if (type === 'run_step' && result?.ok && !result.outcome) closeRun(id, { state: 'error', verdict: null, answered: false }, `The server stopped while this was running: ${label}`);
  }
}

// ---------- The tools ----------
/** Only a run that is going on may call the tools. Its token says which one it is. */
const findRun = (token) => [...runs.values()].find((r) => r.token === token && !r.stopped);
export function handleMcp(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const run = findRun(req.headers.authorization?.replace(/^Bearer /, ''));
  if (!run) return res.status(401).end();
  const body = JSON.parse(unguard(JSON.stringify(req.body ?? {})));
  if (body.method === 'tools/call') {
    run.activity = String(body.params?.name ?? '');
    tell(findChat(run.chatId), { activity: run.activity });
  }
  const answer = handleRpc(body, { projectId: run.projectId, propose: (args) => propose(run.chatId, args) });
  return answer ? res.json(answer) : res.status(202).end();
}
