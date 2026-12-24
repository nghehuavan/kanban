// Settings: AI agents and projects
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DEFAULT_AGENT, db, httpError } from './db.js';
import { check, lastResult } from './agent-check.js';
import { isDirectory } from './files.js';
import { STEPS, STEP_NAMES } from './workflow.js';

const text = (value) => String(value ?? '').trim();
/** Keep only the given fields that are present in the request, as trimmed text */
const pickText = (body, fields) => Object.fromEntries(fields.filter((f) => body[f] !== undefined).map((f) => [f, text(body[f])]));
// Table and column names below always come from this file, never from a request
const find = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
function need(table, id, noun) {
  const row = find(table, id);
  if (!row) throw httpError(404, `${noun} not found`);
  return row;
}
/** Insert the row, or update it when it has an id. Returns the id. */
function store(table, fields, row) {
  if (!row.id) return db.prepare(`INSERT INTO ${table} (${fields}) VALUES (${fields.map((f) => `@${f}`)})`).run(row).lastInsertRowid;
  db.prepare(`UPDATE ${table} SET ${fields.map((f) => `${f}=@${f}`)} WHERE id=@id`).run(row);
  return row.id;
}

// ---------- AI agents: a CLI with its model, effort and permissions ----------
const NAME_PREFIX = { claude: 'claude', antigravity: 'agy' };
const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh']; // '' = CLI default
const AGENT_TEXT = ['type', 'command', 'model', 'effort', 'extra_args'];

/** claude_<model>[_<effort>] or agy_<model>, with a numeric suffix when taken */
function agentName({ id, type, model, effort }) {
  const base = [NAME_PREFIX[type], model || 'default', effort].filter(Boolean).join('_');
  const taken = db.prepare('SELECT 1 FROM agents WHERE name=? AND id<>?');
  let name = base;
  for (let n = 2; taken.get(name, id); n++) name = `${base}_${n}`;
  return name;
}
export const listAgents = () => db.prepare('SELECT * FROM agents ORDER BY id').all();
export function saveAgent(id, body) {
  const cur = id ? need('agents', id, 'AI agent') : null;
  const a = { id: 0, type: '', command: '', model: '', effort: '', extra_args: '', auto_approve: 1, lean: 1, works: null, ...cur, ...pickText(body, AGENT_TEXT) };
  for (const flag of ['auto_approve', 'lean']) if (body[flag] !== undefined) a[flag] = body[flag] ? 1 : 0;
  if (!Object.hasOwn(NAME_PREFIX, a.type)) throw httpError(400, 'Invalid CLI type');
  if (!EFFORTS.includes(a.effort)) throw httpError(400, 'Invalid effort level');
  if (!a.command) throw httpError(400, 'Command is required');
  if (!cur || ['type', 'model', 'effort'].some((k) => a[k] !== cur[k])) a.name = agentName(a);
  if (!cur || AGENT_TEXT.some((k) => a[k] !== cur[k])) a.works = lastResult(a);
  // A session belongs to one CLI, so it cannot be resumed after switching CLI type
  if (cur && a.type !== cur.type) db.prepare('UPDATE task_steps SET session_id=NULL WHERE session_agent_id=?').run(cur.id);
  return find('agents', store('agents', ['name', ...AGENT_TEXT, 'auto_approve', 'lean', 'works'], a));
}
/** Test settings that are not saved yet. Only runs a command and arguments that are already saved, or the standard command. */
export async function testSettings(body, options) {
  const a = { type: '', command: '', model: '', effort: '', extra_args: '', ...pickText(body, AGENT_TEXT) };
  if (!Object.hasOwn(NAME_PREFIX, a.type)) throw httpError(400, 'Invalid CLI type');
  if (!EFFORTS.includes(a.effort)) throw httpError(400, 'Invalid effort level');
  const saved = (column) => db.prepare(`SELECT 1 FROM agents WHERE type=? AND ${column}=?`).get(a.type, a[column]);
  const known = (a.command === NAME_PREFIX[a.type] || saved('command')) && (!a.extra_args || saved('extra_args'));
  return known ? check(a, options) : { skipped: true };
}
export function deleteAgent(id) {
  const users = db.prepare(`SELECT p.name FROM projects p WHERE @id IN (SELECT agent_id FROM project_steps WHERE project_id=p.id)
    OR @id IN (SELECT agent_id FROM project_assistant WHERE project_id=p.id) ORDER BY p.name`).pluck().all({ id });
  if (users.length) throw httpError(400, `This AI agent is used by ${users.map((n) => `"${n}"`).join(', ')}. Choose another one there first.`);
  db.prepare('DELETE FROM agents WHERE id=?').run(id);
}

// Models per CLI: fixed aliases for Claude, `agy models` for Antigravity (cached).
// Only runs a command already saved in the settings, never one from the request.
let agyModels = { at: 0, command: '', list: [] };
function loadAgyModels() {
  const command = db.prepare("SELECT command FROM agents WHERE type='antigravity' ORDER BY id LIMIT 1").pluck().get() || 'agy';
  if (agyModels.command === command && Date.now() - agyModels.at < 10 * 60 * 1000) return agyModels.list;
  return new Promise((resolve, reject) => {
    execFile(command, ['models'], { timeout: 15000, windowsHide: true }, (err, stdout) => {
      if (err) return reject(httpError(502, 'Could not load the Antigravity model list'));
      const list = stdout.split('\n').map((l) => l.split('\t')).filter((c) => c.length > 1 && c[0].trim())
        .map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
      if (list.length) agyModels = { at: Date.now(), command, list };
      resolve(list);
    });
  });
}
export function listModels(type) {
  if (type === 'claude') return ['fable', 'opus', 'sonnet', 'haiku'].map((id) => ({ id, label: id }));
  return type === 'antigravity' ? loadAgyModels() : [];
}

// ---------- Projects ----------
/** The documents every project can have, with their names. Skill guides are named one by one. */
export const PROJECT_DOCUMENTS = { business: 'Business', architecture: 'Architecture', coding_style: 'Coding Style' };
/** steps: { plan: { agent_id, prompt, rules, skills, built_in_skills }, coding: … }; assistant: { agent_id, prompt, rules, skills }; knowledge: the applied documents [{ kind, name, content, steps }] */
const toProject = (p) => ({
  ...p,
  steps: Object.fromEntries(db.prepare('SELECT step, agent_id, prompt, rules, skills, built_in_skills, created_at, updated_at FROM project_steps WHERE project_id=?').all(p.id).map(({ step, ...row }) => [step, row])),
  assistant: db.prepare('SELECT agent_id, prompt, rules, skills, created_at, updated_at FROM project_assistant WHERE project_id=?').get(p.id),
  knowledge: db.prepare('SELECT kind, name, content, steps, created_at, updated_at FROM project_knowledge WHERE project_id=? AND content IS NOT NULL ORDER BY name').all(p.id).map((d) => ({ ...d, steps: JSON.parse(d.steps) })),
});
export const listProjects = () => db.prepare('SELECT * FROM projects ORDER BY id').all().map(toProject);
export const getProject = (id) => toProject(need('projects', id, 'Project'));

/** Only the given steps, fields and knowledge documents change, but every step of a new project needs an agent */
export const saveProject = db.transaction((id, body) => {
  const cur = id ? need('projects', id, 'Project') : null;
  const p = { id: 0, name: '', path: '', prompt: '', rules: '', ...cur, ...pickText(body, ['name', 'path', 'prompt', 'rules']) };
  if (p.path !== cur?.path && !(path.isAbsolute(p.path) && isDirectory(p.path))) throw httpError(400, 'Folder does not exist');
  p.name ||= path.basename(p.path) || p.path;
  p.id = store('projects', ['name', 'path', 'prompt', 'rules'], p);
  for (const step of STEPS) {
    const given = body.steps?.[step] ?? {};
    const { agent_id: agentId } = given;
    if (agentId !== undefined || !cur) setStepAgent(p.id, step, Number(agentId) || 0);
    setStepFields(p.id, step, pickText(given, ['prompt', 'rules', 'skills']));
    if (given.built_in_skills !== undefined) setStepFields(p.id, step, { built_in_skills: given.built_in_skills ? 1 : 0 });
  }
  saveAssistant(p.id, body.assistant ?? {});
  if (body.knowledge !== undefined && !Array.isArray(body.knowledge)) throw httpError(400, 'Invalid knowledge');
  for (const document of body.knowledge ?? []) setDocument(p.id, document);
  return getProject(p.id);
});
/** What the user wrote is applied at once, and a draft that waits for review stays. An empty text removes the document. */
function setDocument(projectId, document) {
  const { kind, steps } = document ?? {};
  const isSkill = kind === 'skill';
  if (!isSkill && !Object.hasOwn(PROJECT_DOCUMENTS, kind)) throw httpError(400, 'Unknown document');
  if (!Array.isArray(steps) || steps.some((s) => !STEPS.includes(s))) throw httpError(400, 'Unknown step');
  const name = isSkill ? text(document.name) : PROJECT_DOCUMENTS[kind];
  const row = db.prepare('SELECT id, draft FROM project_knowledge WHERE project_id=? AND kind=? AND name=?').get(projectId, kind, name);
  if (isSkill && !row) throw httpError(404, `The skill guide "${name}" no longer exists`); // only a research creates one
  const content = text(document.content) || null;
  const values = [content, JSON.stringify(STEPS.filter((s) => steps.includes(s)))];
  if (!row) {
    if (content) db.prepare('INSERT INTO project_knowledge (project_id, kind, name, content, steps) VALUES (?, ?, ?, ?, ?)').run(projectId, kind, name, ...values);
  } else if (!content && row.draft === null) db.prepare('DELETE FROM project_knowledge WHERE id=?').run(row.id);
  else db.prepare('UPDATE project_knowledge SET content=?, steps=? WHERE id=?').run(...values, row.id);
}
function saveAssistant(projectId, body) {
  const cur = db.prepare('SELECT * FROM project_assistant WHERE project_id=?').get(projectId);
  const row = { prompt: '', rules: '', skills: '', ...cur, ...pickText(body, ['prompt', 'rules', 'skills']), project_id: projectId };
  row.agent_id = body.agent_id !== undefined ? Number(body.agent_id) || 0 : cur?.agent_id ?? db.prepare(DEFAULT_AGENT).pluck().get();
  if (!find('agents', row.agent_id)) throw httpError(400, 'Choose an AI agent for the assistant');
  db.prepare(`INSERT INTO project_assistant (project_id, agent_id, prompt, rules, skills) VALUES (@project_id, @agent_id, @prompt, @rules, @skills)
    ON CONFLICT DO UPDATE SET agent_id=excluded.agent_id, prompt=excluded.prompt, rules=excluded.rules, skills=excluded.skills`).run(row);
}
function setStepAgent(projectId, step, agentId) {
  if (!find('agents', agentId)) throw httpError(400, `Choose an AI agent for the ${STEP_NAMES[step]} step`);
  db.prepare('INSERT INTO project_steps (project_id, step, agent_id) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET agent_id=excluded.agent_id').run(projectId, step, agentId);
}
function setStepFields(projectId, step, fields) {
  for (const [column, value] of Object.entries(fields)) db.prepare(`UPDATE project_steps SET ${column}=? WHERE project_id=? AND step=?`).run(value, projectId, step);
}
