// Settings: AI agents, skills and projects
import path from 'node:path';
import { execFile } from 'node:child_process';
import { db, defaultSkills, httpError } from './db.js';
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
  const a = { id: 0, type: '', command: '', model: '', effort: '', extra_args: '', auto_approve: 1, works: null, ...cur, ...pickText(body, AGENT_TEXT) };
  if (body.auto_approve !== undefined) a.auto_approve = body.auto_approve ? 1 : 0;
  if (!Object.hasOwn(NAME_PREFIX, a.type)) throw httpError(400, 'Invalid CLI type');
  if (!EFFORTS.includes(a.effort)) throw httpError(400, 'Invalid effort level');
  if (!a.command) throw httpError(400, 'Command is required');
  if (!cur || ['type', 'model', 'effort'].some((k) => a[k] !== cur[k])) a.name = agentName(a);
  if (!cur || AGENT_TEXT.some((k) => a[k] !== cur[k])) a.works = lastResult(a);
  // A session belongs to one CLI, so it cannot be resumed after switching CLI type
  if (cur && a.type !== cur.type) db.prepare('UPDATE task_steps SET session_id=NULL WHERE session_agent_id=?').run(cur.id);
  return find('agents', store('agents', ['name', ...AGENT_TEXT, 'auto_approve', 'works'], a));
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
  const users = db.prepare('SELECT DISTINCT p.name FROM project_steps ps JOIN projects p ON p.id = ps.project_id WHERE ps.agent_id=? ORDER BY p.name').pluck().all(id);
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

// ---------- Skills and their groups ----------
export const listGroups = () => db.prepare('SELECT * FROM skill_groups ORDER BY position, id').all();
export function createGroup(body) {
  const name = text(body.name);
  if (!name) throw httpError(400, 'Group name is required');
  if (db.prepare('SELECT 1 FROM skill_groups WHERE name=?').get(name)) throw httpError(400, `A group named "${name}" already exists`);
  const position = db.prepare('SELECT MAX(position)+1 FROM skill_groups').pluck().get();
  return find('skill_groups', store('skill_groups', ['name', 'position'], { name, position }));
}
export function deleteGroup(id) {
  if (need('skill_groups', id, 'Group').is_default) throw httpError(400, 'Built-in groups cannot be deleted');
  if (db.prepare('SELECT 1 FROM skills WHERE group_id=?').get(id)) throw httpError(400, 'Move or delete the skills in this group first');
  db.prepare('DELETE FROM skill_groups WHERE id=?').run(id);
}

const SKILL_SELECT = 'SELECT s.*, g.name AS group_name FROM skills s JOIN skill_groups g ON g.id = s.group_id';
const SKILL_ORDER = 'ORDER BY g.position, g.id, s.name';
/** Built-in skills that were never edited have no stored content and use their file */
const toSkill = ({ file, content, ...row }) => ({
  ...row,
  content: content ?? defaultSkills.get(file)?.content ?? '',
  is_default: !!file,
  is_edited: !!file && content !== null,
});
const getSkill = (id) => toSkill(db.prepare(`${SKILL_SELECT} WHERE s.id=?`).get(id));
export const listSkills = () => db.prepare(`${SKILL_SELECT} ${SKILL_ORDER}`).all().map(toSkill);
/** Skills of one step of a project, in prompt order */
export const stepSkills = (projectId, step) => db.prepare(`${SKILL_SELECT}
  JOIN project_step_skills ps ON ps.skill_id = s.id WHERE ps.project_id=? AND ps.step=? ${SKILL_ORDER}`).all(projectId, step).map(toSkill);

export function saveSkill(id, body) {
  const cur = id ? need('skills', id, 'Skill') : null;
  if (cur?.file) { // built-in: only the content can change
    let content = body.content === undefined ? cur.content : text(body.content);
    if (body.reset || content === defaultSkills.get(cur.file)?.content) content = null;
    store('skills', ['content'], { id, content });
    return getSkill(id);
  }
  const s = { id: 0, name: '', content: '', group_id: 0, ...cur, ...pickText(body, ['name', 'content']) };
  if (body.group_id !== undefined) s.group_id = Number(body.group_id) || 0;
  if (!s.name) throw httpError(400, 'Skill name is required');
  if (!find('skill_groups', s.group_id)) throw httpError(400, 'Choose a group');
  if (db.prepare('SELECT 1 FROM skills WHERE group_id=? AND name=? AND id<>?').get(s.group_id, s.name, s.id)) throw httpError(400, `This group already has a skill named "${s.name}"`);
  return getSkill(store('skills', ['name', 'content', 'group_id'], s));
}
export function deleteSkill(id) {
  if (need('skills', id, 'Skill').file) throw httpError(400, 'Built-in skills cannot be deleted');
  db.prepare('DELETE FROM skills WHERE id=?').run(id);
}

// ---------- Projects ----------
/** steps: { plan: { agent_id, prompt, rules, skill_ids }, coding: … } */
const toProject = (p) => ({
  ...p,
  steps: Object.fromEntries(db.prepare('SELECT step, agent_id, prompt, rules FROM project_steps WHERE project_id=?').all(p.id).map(({ step, ...row }) => [step, {
    ...row,
    skill_ids: db.prepare('SELECT skill_id FROM project_step_skills WHERE project_id=? AND step=? ORDER BY skill_id').pluck().all(p.id, step),
  }])),
});
export const listProjects = () => db.prepare('SELECT * FROM projects ORDER BY id').all().map(toProject);
export const getProject = (id) => toProject(need('projects', id, 'Project'));

/** Only the given steps and fields change, but every step of a new project needs an agent */
export const saveProject = db.transaction((id, body) => {
  const cur = id ? need('projects', id, 'Project') : null;
  const p = { id: 0, name: '', path: '', prompt: '', rules: '', ...cur, ...pickText(body, ['name', 'path', 'prompt', 'rules']) };
  if (p.path !== cur?.path && !(path.isAbsolute(p.path) && isDirectory(p.path))) throw httpError(400, 'Folder does not exist');
  p.name ||= path.basename(p.path) || p.path;
  p.id = store('projects', ['name', 'path', 'prompt', 'rules'], p);
  for (const step of STEPS) {
    const given = body.steps?.[step] ?? {};
    const { agent_id: agentId, skill_ids: skillIds } = given;
    if (agentId !== undefined || !cur) setStepAgent(p.id, step, Number(agentId) || 0);
    setStepText(p.id, step, pickText(given, ['prompt', 'rules']));
    if (skillIds !== undefined) setStepSkills(p.id, step, skillIds);
  }
  return getProject(p.id);
});
function setStepAgent(projectId, step, agentId) {
  if (!find('agents', agentId)) throw httpError(400, `Choose an AI agent for the ${STEP_NAMES[step]} step`);
  db.prepare('INSERT INTO project_steps (project_id, step, agent_id) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET agent_id=excluded.agent_id').run(projectId, step, agentId);
}
function setStepText(projectId, step, texts) {
  for (const [column, value] of Object.entries(texts)) db.prepare(`UPDATE project_steps SET ${column}=? WHERE project_id=? AND step=?`).run(value, projectId, step);
}
function setStepSkills(projectId, step, ids) {
  if (!Array.isArray(ids)) throw httpError(400, 'skill_ids must be a list');
  const unique = [...new Set(ids.map(Number))];
  if (unique.some((id) => !Number.isInteger(id) || !find('skills', id))) throw httpError(400, 'Unknown skill');
  db.prepare('DELETE FROM project_step_skills WHERE project_id=? AND step=?').run(projectId, step);
  const add = db.prepare('INSERT INTO project_step_skills (project_id, step, skill_id) VALUES (?, ?, ?)');
  for (const id of unique) add.run(projectId, step, id);
}
