// Settings: brains, skill groups, skills, agents and projects
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { defaultSkills } from './skill-files.js';
import { STEPS, STEP_NAMES } from './workflow.js';
import { httpError } from './errors.js';

const text = (value) => String(value ?? '').trim();
/** Keep only the given fields that are present in the request, as trimmed text */
const pickText = (body, fields) => Object.fromEntries(fields.filter((f) => body[f] !== undefined).map((f) => [f, text(body[f])]));
const find = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
function need(table, id, noun) {
  const row = find(table, id);
  if (!row) throw httpError(404, `${noun} not found`);
  return row;
}
const quoted = (names) => names.map((n) => `"${n}"`).join(', ');

// ---------- Brains: CLI + model ----------
const BRAIN_PREFIX = { claude: 'claude', antigravity: 'agy' };
const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh']; // '' = CLI default

/** Automatic name: claude_<model>[_<effort>] or agy_<model>, with a numeric suffix when taken */
function brainName({ id = 0, type, model, effort }) {
  const base = [BRAIN_PREFIX[type], model || 'default', effort].filter(Boolean).join('_');
  const taken = db.prepare('SELECT 1 FROM brains WHERE name=? AND id<>?');
  let name = base;
  for (let n = 2; taken.get(name, id); n++) name = `${base}_${n}`;
  return name;
}
export const listBrains = () => db.prepare('SELECT * FROM brains ORDER BY id').all();
export function saveBrain(id, body) {
  const cur = id ? need('brains', id, 'Brain') : null;
  const b = { type: '', command: '', model: '', effort: '', extra_args: '', auto_approve: 0, ...cur, ...pickText(body, ['type', 'command', 'model', 'effort', 'extra_args']) };
  if (body.auto_approve !== undefined) b.auto_approve = body.auto_approve ? 1 : 0;
  if (!Object.hasOwn(BRAIN_PREFIX, b.type)) throw httpError(400, 'Invalid CLI type');
  if (!EFFORTS.includes(b.effort)) throw httpError(400, 'Invalid effort level');
  if (!b.command) throw httpError(400, 'Command is required');
  if (!cur || ['type', 'model', 'effort'].some((k) => b[k] !== cur[k])) b.name = brainName(b);
  if (!cur) {
    return find('brains', db.prepare('INSERT INTO brains (name,type,command,model,effort,extra_args,auto_approve) VALUES (@name,@type,@command,@model,@effort,@extra_args,@auto_approve)').run(b).lastInsertRowid);
  }
  db.prepare('UPDATE brains SET name=@name, type=@type, command=@command, model=@model, effort=@effort, extra_args=@extra_args, auto_approve=@auto_approve WHERE id=@id').run(b);
  // A session belongs to one CLI, so it cannot be resumed after switching CLI type
  if (b.type !== cur.type) db.prepare('UPDATE task_steps SET session_id=NULL WHERE session_brain_id=?').run(cur.id);
  return find('brains', cur.id);
}
export function deleteBrain(id) {
  const users = db.prepare('SELECT name FROM agents WHERE brain_id=? ORDER BY name').pluck().all(id);
  if (users.length) throw httpError(400, `This brain is used by ${quoted(users)}. Choose another brain there first.`);
  db.prepare('DELETE FROM brains WHERE id=?').run(id);
}

// ---------- Skill groups ----------
export const listGroups = () => db.prepare('SELECT * FROM skill_groups ORDER BY position, id').all();
export function createGroup(body) {
  const name = text(body.name);
  if (!name) throw httpError(400, 'Group name is required');
  if (db.prepare('SELECT 1 FROM skill_groups WHERE name=?').get(name)) throw httpError(400, `A group named "${name}" already exists`);
  const r = db.prepare('INSERT INTO skill_groups (name, position) VALUES (?, (SELECT MAX(position)+1 FROM skill_groups))').run(name);
  return find('skill_groups', r.lastInsertRowid);
}
export function deleteGroup(id) {
  const group = need('skill_groups', id, 'Group');
  if (group.is_default) throw httpError(400, 'Built-in groups cannot be deleted');
  if (db.prepare('SELECT 1 FROM skills WHERE group_id=?').get(id)) throw httpError(400, 'Move or delete the skills in this group first');
  db.prepare('DELETE FROM skill_groups WHERE id=?').run(id);
}

// ---------- Skills ----------
const SKILL_SELECT = 'SELECT s.*, g.name AS group_name FROM skills s JOIN skill_groups g ON g.id = s.group_id';
const SKILL_ORDER = 'ORDER BY g.position, g.id, s.name';
/** Built-in skills that were never edited have no stored content and use their file */
const toSkill = (row) => ({
  id: row.id, group_id: row.group_id, group_name: row.group_name, name: row.name,
  content: row.content ?? defaultSkills.get(row.file)?.content ?? '',
  is_default: !!row.file,
  is_edited: !!row.file && row.content !== null,
});
const getSkill = (id) => toSkill(db.prepare(`${SKILL_SELECT} WHERE s.id=?`).get(id));
export const listSkills = () => db.prepare(`${SKILL_SELECT} ${SKILL_ORDER}`).all().map(toSkill);

export function saveSkill(id, body) {
  const cur = id ? need('skills', id, 'Skill') : null;
  if (cur?.file) {
    let content = body.content === undefined ? cur.content : text(body.content);
    if (body.reset || content === defaultSkills.get(cur.file)?.content) content = null;
    db.prepare('UPDATE skills SET content=? WHERE id=?').run(content, cur.id);
    return getSkill(cur.id);
  }
  const s = { id: 0, name: '', content: '', group_id: 0, ...cur, ...pickText(body, ['name', 'content']) };
  if (body.group_id !== undefined) s.group_id = Number(body.group_id) || 0;
  if (!s.name) throw httpError(400, 'Skill name is required');
  if (!find('skill_groups', s.group_id)) throw httpError(400, 'Choose a group');
  if (db.prepare('SELECT 1 FROM skills WHERE group_id=? AND name=? AND id<>?').get(s.group_id, s.name, s.id)) throw httpError(400, `This group already has a skill named "${s.name}"`);
  if (cur) db.prepare('UPDATE skills SET name=@name, content=@content, group_id=@group_id WHERE id=@id').run(s);
  else s.id = db.prepare('INSERT INTO skills (name, content, group_id) VALUES (@name, @content, @group_id)').run(s).lastInsertRowid;
  return getSkill(s.id);
}
export function deleteSkill(id) {
  if (need('skills', id, 'Skill').file) throw httpError(400, 'Built-in skills cannot be deleted');
  db.prepare('DELETE FROM skills WHERE id=?').run(id);
}

/** Skills of the agent and the project together. A skill chosen in both places appears once. */
export const mergedSkills = (agentId, projectId) => db.prepare(`${SKILL_SELECT}
  WHERE s.id IN (SELECT skill_id FROM agent_skills WHERE agent_id=? UNION SELECT skill_id FROM project_skills WHERE project_id=?) ${SKILL_ORDER}`)
  .all(agentId, projectId).map(toSkill);

/** Replace the skills of an agent or a project */
function setSkills(owner, ownerId, ids) {
  if (!Array.isArray(ids)) throw httpError(400, 'skill_ids must be a list');
  const unique = [...new Set(ids.map(Number))];
  if (unique.some((id) => !Number.isInteger(id) || !find('skills', id))) throw httpError(400, 'Unknown skill');
  db.prepare(`DELETE FROM ${owner}_skills WHERE ${owner}_id=?`).run(ownerId);
  const ins = db.prepare(`INSERT INTO ${owner}_skills (${owner}_id, skill_id) VALUES (?, ?)`);
  for (const id of unique) ins.run(ownerId, id);
}
const skillIds = (owner, id) => db.prepare(`SELECT skill_id FROM ${owner}_skills WHERE ${owner}_id=? ORDER BY skill_id`).pluck().all(id);

// ---------- Agents ----------
const toAgent = (a) => ({ ...a, skill_ids: skillIds('agent', a.id) });
const STEP_ORDER = "CASE step WHEN 'plan' THEN 0 WHEN 'coding' THEN 1 WHEN 'review' THEN 2 ELSE 3 END";
export const listAgents = () => db.prepare(`SELECT * FROM agents ORDER BY ${STEP_ORDER}, id`).all().map(toAgent);
const projectsUsing = (agentId) => db.prepare('SELECT DISTINCT p.name FROM project_agents pa JOIN projects p ON p.id = pa.project_id WHERE pa.agent_id=? ORDER BY p.name').pluck().all(agentId);

export const saveAgent = db.transaction((id, body) => {
  const cur = id ? need('agents', id, 'Agent') : null;
  const a = { id: 0, name: '', step: '', prompt: '', brain_id: 0, ...cur, ...pickText(body, ['name', 'step', 'prompt']) };
  if (body.brain_id !== undefined) a.brain_id = Number(body.brain_id) || 0;
  if (!a.name) throw httpError(400, 'Agent name is required');
  if (!STEPS.includes(a.step)) throw httpError(400, 'Choose the step of this agent');
  if (!find('brains', a.brain_id)) throw httpError(400, 'Choose a brain for this agent');
  if (cur && a.step !== cur.step) {
    const used = projectsUsing(cur.id);
    if (used.length) throw httpError(400, `The step cannot change while the agent is used by ${quoted(used)}`);
  }
  if (cur) db.prepare('UPDATE agents SET name=@name, step=@step, brain_id=@brain_id, prompt=@prompt WHERE id=@id').run(a);
  else a.id = db.prepare('INSERT INTO agents (name, step, brain_id, prompt) VALUES (@name, @step, @brain_id, @prompt)').run(a).lastInsertRowid;
  if (body.skill_ids !== undefined) setSkills('agent', a.id, body.skill_ids);
  return toAgent(find('agents', a.id));
});
export function deleteAgent(id) {
  const used = projectsUsing(id);
  if (used.length) throw httpError(400, `This agent is used by ${quoted(used)}. Choose another agent there first.`);
  db.prepare('DELETE FROM agents WHERE id=?').run(id);
}

// ---------- Projects ----------
const toProject = (p) => ({
  ...p,
  agents: Object.fromEntries(db.prepare('SELECT step, agent_id FROM project_agents WHERE project_id=?').raw().all(p.id)),
  skill_ids: skillIds('project', p.id),
});
export const listProjects = () => db.prepare('SELECT * FROM projects ORDER BY id').all().map(toProject);
export const getProject = (id) => toProject(need('projects', id, 'Project'));
export const isDirectory = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false; // missing, broken link or no access
  }
};

/** A project always has four agents, one for each step */
function setAgents(projectId, agents) {
  for (const step of STEPS) {
    const agent = find('agents', Number(agents?.[step]) || 0);
    if (!agent) throw httpError(400, `Choose an agent for the ${STEP_NAMES[step]} step`);
    if (agent.step !== step) throw httpError(400, `"${agent.name}" is not a ${STEP_NAMES[step]} agent`);
    db.prepare('INSERT INTO project_agents (project_id, step, agent_id) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET agent_id=excluded.agent_id').run(projectId, step, agent.id);
  }
}
export const saveProject = db.transaction((id, body) => {
  const cur = id ? need('projects', id, 'Project') : null;
  const p = { id: 0, name: '', path: '', prompt: '', ...cur, ...pickText(body, ['name', 'path', 'prompt']) };
  if ((!cur || p.path !== cur.path) && !(path.isAbsolute(p.path) && isDirectory(p.path))) throw httpError(400, 'Folder does not exist');
  p.name ||= path.basename(p.path) || p.path;
  if (cur) db.prepare('UPDATE projects SET name=@name, path=@path, prompt=@prompt WHERE id=@id').run(p);
  else p.id = db.prepare('INSERT INTO projects (name, path, prompt) VALUES (@name, @path, @prompt)').run(p).lastInsertRowid;
  if (!cur || body.agents !== undefined) setAgents(p.id, body.agents);
  if (body.skill_ids !== undefined) setSkills('project', p.id, body.skill_ids);
  return getProject(p.id);
});
