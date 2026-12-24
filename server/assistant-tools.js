// The tools of the assistant: they read the board, and one of them proposes changes. None of them writes to the board.
import { httpError } from './db.js';
import { getKnowledge } from './knowledge.js';
import { CHANGES_SCHEMA } from './proposals.js';
import { getProject, listAgents, listProjects } from './settings.js';
import { getDocument, getTask, listTasks } from './tasks.js';
import { STEPS, documentName } from './workflow.js';

const TEXT_LIMIT = 40000; // characters of one answer
const LIST_LIMIT = 50;

/** Text to search in: "ĐĂNG NHẬP", "đăng nhập" and "dang nhap" are the same */
export const fold = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
/** One part of a long text, and where the next one starts */
function part(content, offset) {
  const start = Math.max(0, Number(offset) || 0);
  const end = start + TEXT_LIMIT;
  return { content: content.slice(start, end), next_offset: end < content.length ? end : null };
}
/** A date of the database is in UTC. The assistant gets the time of this computer with its offset: 2026-01-31T09:30:00+07:00 */
export function localTime(date) {
  const at = date instanceof Date ? date : new Date(`${date.replace(' ', 'T')}Z`);
  const offset = -at.getTimezoneOffset();
  const two = (n) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  return `${new Date(at.getTime() + offset * 60000).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${two(offset / 60)}:${two(offset % 60)}`;
}
const datesOf = (row) => ({ created_at: localTime(row.created_at), updated_at: localTime(row.updated_at) });
const count = (list, key) => list.filter((x) => x.step === key).length;
const COLUMNS = [...STEPS, 'done'];

// ---------- What the tools do ----------
function findTasks({ query, project_id: projectId, all_projects: all, step, state, verdict }, context) {
  const projects = all ? listProjects() : [getProject(projectId ?? context.projectId)];
  const wanted = fold(query).trim();
  const found = [];
  for (const task of projects.flatMap((p) => listTasks(p.id))) {
    if ((step && task.step !== step) || (state && task.state !== state) || (verdict && task.verdict !== verdict)) continue;
    const places = wanted ? placesOf(task, wanted) : [];
    if (wanted && !places.length) continue;
    found.push({ id: task.id, project_id: task.project_id, title: task.title, step: task.step, state: task.state, verdict: task.verdict, stale: !!task.stale, ...datesOf(task), found_in: places });
  }
  return { total: found.length, tasks: found.slice(0, LIST_LIMIT) };
}
/** Where a task mentions the text */
function placesOf(task, wanted) {
  const { steps, messages } = getTask(task.id);
  return [
    ['title', task.title], ['description', task.description],
    ...steps.map((s) => [documentName(s.step), s.result]),
    ['messages', messages.filter(isChat).map((m) => m.content).join('\n')],
  ].filter(([, text]) => fold(text).includes(wanted)).map(([place]) => place);
}
/** The chat without the log of the agent */
const isChat = (m) => m.role !== 'tool' && (m.role !== 'assistant' || m.final);

function describeTask({ task_id: id }) {
  const { id: taskId, project_id: projectId, title, description, step, actions, steps, documents, ...task } = getTask(id);
  return {
    id: taskId, project_id: projectId, title, description, step, ...datesOf(task), actions,
    steps: steps.map(({ result, stale, ...s }) => ({ ...s, ...datesOf(s), stale: !!stale, has_document: !!result })),
    documents: documents.map(({ content, id: documentId, ...d }) => ({ ...d, ...datesOf(d), length: content.length })),
  };
}
/** What a CLI reported may name the command and arguments of an agent */
function withoutCommands(content) {
  const hidden = listAgents().flatMap((a) => [a.command, ...a.extra_args.split(/[\s"'=]+/)]).filter((s) => s.length > 5 && s !== 'claude' && !s.startsWith('-'));
  return hidden.sort((a, b) => b.length - a.length).reduce((text, s) => text.replaceAll(s, '[hidden]'), content);
}
function readMessages({ task_id: id, step, offset }) {
  const { messages, documents } = getTask(id);
  const lines = messages.filter((m) => isChat(m) && (!step || m.step === step)).map((m) => {
    const document = documents.find((d) => d.id === m.document_id);
    return `[${localTime(m.created_at)}] ${m.step} / ${m.role}: ${[document && `(wrote ${documentName(document.step)} v${document.version})`, m.role === 'error' ? withoutCommands(m.content) : m.content].filter(Boolean).join(' ')}`;
  });
  return part(lines.join('\n\n'), offset);
}
function describeProject({ project_id: id }, context) {
  const { steps, ...project } = getProject(id ?? context.projectId);
  const names = new Map(listAgents().map((a) => [a.id, a.name]));
  return {
    id: project.id, name: project.name, path: project.path, prompt: project.prompt, rules: project.rules, ...datesOf(project),
    steps: Object.fromEntries(STEPS.map((s) => [s, { agent: names.get(steps[s].agent_id), prompt: steps[s].prompt, rules: steps[s].rules, skills: steps[s].skills, built_in_skills: !!steps[s].built_in_skills, ...datesOf(steps[s]) }])),
    knowledge: project.knowledge.map((k) => ({ kind: k.kind, name: k.name, steps: k.steps, length: k.content.length, ...datesOf(k) })),
  };
}
function readKnowledge({ project_id: id, kind, name, offset }, context) {
  const row = getKnowledge(getProject(id ?? context.projectId).id).documents.find((d) => d.kind === kind && (!name || fold(d.name) === fold(name)));
  if (!row) throw httpError(404, 'There is no such knowledge in this project');
  return { name: row.name, steps: row.steps, ...datesOf(row), ...part(row.content ?? '', offset), draft: row.draft && part(row.draft, offset) };
}

// ---------- What the agent is told about them ----------
const NUMBER = { type: 'integer' }, TEXT = { type: 'string' };
const oneOf = (values, description) => ({ type: 'string', enum: values, description });
const PROJECT = { ...NUMBER, description: 'Default: the open project' };
const OFFSET = { ...NUMBER, description: 'next_offset of the part before, to read on' };
const define = (name, description, properties, required, run) => ({ name, description, inputSchema: { type: 'object', properties, required }, run });

const DEFINITIONS = [
  define('list_projects', 'All projects with the number of tasks in each column. updated_at: the last change of its settings, not of its tasks.', {}, [],
    () => listProjects().map((p) => { const tasks = listTasks(p.id); return { id: p.id, name: p.name, path: p.path, ...datesOf(p), tasks: Object.fromEntries(COLUMNS.map((c) => [c, count(tasks, c)])) }; })),
  define('find_tasks', `Find tasks, or list them all without a query. Searches titles, descriptions, the latest documents and the messages; case and accents do not matter. Returns at most ${LIST_LIMIT} tasks and the total. updated_at: the last change of the task, its column, or the state or document of a step.`, {
    query: TEXT, project_id: PROJECT, all_projects: { type: 'boolean' }, step: oneOf(COLUMNS, 'The column the task is in'),
    state: oneOf(['idle', 'running', 'waiting', 'done', 'error', 'stopped'], 'State of that step. waiting: its agent asked something'), verdict: oneOf(['pass', 'fail'], 'Review and Test only'),
  }, [], findTasks),
  define('get_task', 'One task: description, column, state of every step, allowed actions and the versions of its documents, each with the time it was created and last changed.', { task_id: NUMBER }, ['task_id'], describeTask),
  define('get_document', 'The document of a step: plan.md, coding.md, review.md or test.md.', { task_id: NUMBER, step: oneOf(STEPS), version: { ...NUMBER, description: 'Default: the latest one' }, offset: OFFSET }, ['task_id', 'step'],
    ({ task_id: id, step, version, offset }) => { const d = getDocument(id, documentName(step), version); return { version: d.version, verdict: d.verdict, author: d.author, ...datesOf(d), ...part(d.content, offset) }; }),
  define('get_messages', 'The chat between the user and the agents of a task, oldest first and with their time, with the questions and answers of the agents.', { task_id: NUMBER, step: oneOf(STEPS), offset: OFFSET }, ['task_id'], readMessages),
  define('get_project', 'The settings of a project: prompt, rules, the agent and settings of every step, and which knowledge it has.', { project_id: PROJECT }, [], describeProject),
  define('get_knowledge', 'One knowledge document of a project. draft: a proposal of an agent that is not applied yet, with its own next_offset.', { project_id: PROJECT, kind: oneOf(['business', 'architecture', 'coding_style', 'skill', 'rules']), name: { ...TEXT, description: 'Needed for a skill or rules' }, offset: OFFSET }, ['kind'], readKnowledge),
  define('propose_changes', 'Propose changes to the user, who applies or dismisses them. Nothing changes before that. A change cannot refer to a task that the same proposal creates.', {
    summary: { ...TEXT, description: 'One short sentence for the user' }, changes: CHANGES_SCHEMA,
  }, ['summary', 'changes'], (args, context) => context.propose(args)),
  define('list_agents', 'The AI agents that the steps can use.', {}, [], () => listAgents().map(({ id, name, type, model, effort, works, ...a }) => ({ id, name, type, model, effort, works, ...datesOf(a) }))),
];
const byName = new Map(DEFINITIONS.map((d) => [d.name, d]));
export const TOOLS = DEFINITIONS.map(({ run, ...tool }) => tool);
export const QUERIES = TOOLS.filter((t) => t.name !== 'propose_changes');

/** context: { projectId: the open project, propose(args) } */
export function callTool(name, args, context) {
  const tool = byName.get(name);
  if (!tool) throw httpError(404, `Unknown tool: ${name}`);
  return tool.run(args ?? {}, context);
}

// ---------- Model Context Protocol: JSON-RPC ----------
const text = (value) => [{ type: 'text', text: value }];
const METHODS = {
  initialize: ({ protocolVersion }) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'board', version: '1.0.0' } }),
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS }),
  'tools/call': ({ name, arguments: args }, context) => {
    try {
      return { content: text(JSON.stringify(callTool(name, args, context))) };
    } catch (e) {
      if (!e.status) console.error(e);
      return { content: text(e.message), isError: true }; // the agent reads the reason and can correct itself
    }
  },
};
/** The answer to one request, or null for a notification */
export function handleRpc(body, context) {
  const { id, method, params } = body ?? {};
  if (id === undefined) return null;
  if (!Object.hasOwn(METHODS, method)) return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  return { jsonrpc: '2.0', id, result: METHODS[method](params ?? {}, context) };
}
