import { db } from './db.js';
import { SLOTS, defaultSkills } from './skills.js';

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const kindOrder = "CASE s.kind WHEN 'language' THEN 0 WHEN 'framework' THEN 1 WHEN 'database' THEN 2 ELSE 3 END";
const needsLanguage = (role, kind) => role === 'backend' && kind === 'framework';

/** Unedited default skills have no stored content and use their file */
const toSkill = (row) => row && {
  id: row.id, role: row.role, kind: row.kind, parent_id: row.parent_id, name: row.name,
  content: row.content ?? defaultSkills.get(row.file)?.content ?? '',
  is_default: !!row.file,
  is_edited: !!row.file && row.content !== null,
};
const findRow = (id) => db.prepare('SELECT * FROM skills WHERE id=?').get(id);

export const listSkills = () => db.prepare(`SELECT s.* FROM skills s LEFT JOIN skills p ON p.id = s.parent_id
  ORDER BY s.role='mobile', s.role='backend', ${kindOrder}, p.name COLLATE NOCASE, s.name COLLATE NOCASE`).all().map(toSkill);

function requireFreeName(skill, name) {
  if (!name) throw badRequest('Skill name is required');
  if (db.prepare('SELECT 1 FROM skills WHERE role=? AND kind=? AND parent_id IS ? AND name=? COLLATE NOCASE AND id<>?')
    .get(skill.role, skill.kind, skill.parent_id, name, skill.id || 0)) throw badRequest(`A skill named "${name}" already exists here`);
}
export function createSkill(body) {
  const { role, kind } = body;
  if (!Object.hasOwn(SLOTS, role) || !SLOTS[role].includes(kind)) throw badRequest('Invalid skill type');
  const parent_id = needsLanguage(role, kind) ? Number(body.parent_id) || null : null;
  if (needsLanguage(role, kind)) {
    const parent = parent_id && findRow(parent_id);
    if (parent?.role !== 'backend' || parent.kind !== 'language') throw badRequest('Choose the language of this framework');
  }
  const name = String(body.name ?? '').trim();
  requireFreeName({ role, kind, parent_id }, name);
  const r = db.prepare('INSERT INTO skills (role,kind,parent_id,name,content) VALUES (?,?,?,?,?)').run(role, kind, parent_id, name, String(body.content ?? '').trim());
  return toSkill(findRow(r.lastInsertRowid));
}
/** Returns undefined when the skill does not exist. Role, kind and language cannot change. */
export function updateSkill(id, body) {
  const row = findRow(id);
  if (!row) return undefined;
  const name = body.name === undefined ? row.name : String(body.name ?? '').trim();
  let content = body.content === undefined ? row.content : String(body.content ?? '').trim();
  if (row.file) {
    if (name !== row.name) throw badRequest('Default skills cannot be renamed');
    if (body.reset || content === defaultSkills.get(row.file)?.content) content = null;
  } else requireFreeName(row, name);
  db.prepare('UPDATE skills SET name=?, content=? WHERE id=?').run(name, content, id);
  return toSkill(findRow(id));
}
export function deleteSkill(id) {
  const row = findRow(id);
  if (!row) return;
  if (row.file) throw badRequest('Default skills cannot be deleted');
  if (db.prepare('SELECT 1 FROM skills WHERE parent_id=?').get(id)) throw badRequest('Delete the frameworks of this language first');
  db.prepare('DELETE FROM skills WHERE id=?').run(id);
}

export const projectSkillIds = (projectId) => db.prepare('SELECT skill_id FROM project_skills WHERE project_id=? ORDER BY skill_id').pluck().all(projectId);
/** Replace a project's skills: one per slot, and a backend framework needs its own language */
export function setProjectSkills(projectId, ids) {
  if (!Array.isArray(ids)) throw badRequest('skill_ids must be a list');
  const rows = [...new Set(ids.map(Number))].map((id) => {
    const row = Number.isInteger(id) && findRow(id);
    if (!row) throw badRequest('Unknown skill');
    return row;
  });
  if (new Set(rows.map((r) => `${r.role}/${r.kind}`)).size !== rows.length) throw badRequest('Choose only one skill of each type');
  for (const r of rows) {
    if (r.parent_id && !rows.some((x) => x.id === r.parent_id)) throw badRequest(`${r.name} does not match the selected language`);
  }
  db.transaction(() => {
    db.prepare('DELETE FROM project_skills WHERE project_id=?').run(projectId);
    const ins = db.prepare('INSERT INTO project_skills (project_id, skill_id) VALUES (?, ?)');
    for (const r of rows) ins.run(projectId, r.id);
  })();
}
/** The project's skills for an agent's roles ("frontend,backend"), grouped by role, from general to specific */
export function skillsForRoles(projectId, roles) {
  const find = db.prepare(`SELECT s.* FROM project_skills ps JOIN skills s ON s.id = ps.skill_id WHERE ps.project_id=? AND s.role=? ORDER BY ${kindOrder}`);
  return roles.split(',').flatMap((role) => find.all(projectId, role)).map(toSkill);
}
