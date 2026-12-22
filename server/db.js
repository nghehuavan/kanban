import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { PRESET_AGENTS, LEGACY_SKILLS, DEFAULT_PROJECT_PROMPT } from './presets.js';
import { defaultSkills } from './skills.js';

const AGENTS_SCHEMA = `CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`;

export const DATA_DIR = path.resolve(process.env.KANBAN_DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'kanban.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const BRAIN_PREFIX = { claude: 'claude', antigravity: 'agy', opencode: 'opencode' };
/** Automatic brain name: claude_<model>[_<effort>] / agy_<model>, with a numeric suffix when taken */
export function brainName(type, model, effort = '', excludeId = 0) {
  const base = `${BRAIN_PREFIX[type] || type}_${model || 'default'}${effort ? `_${effort}` : ''}`;
  const taken = db.prepare('SELECT 1 FROM brains WHERE name=? AND id<>?');
  let name = base;
  for (let n = 2; taken.get(name, excludeId); n++) name = `${base}_${n}`;
  return name;
}

const columnsOf = (table) =>
  db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((c) => c.name);
const agentColumns = columnsOf('agents');
const isNewAgentsTable = !agentColumns.length || agentColumns.includes('command');
const isBeforeSkills = agentColumns.length > 0 && !columnsOf('skills').length;
if (isBeforeSkills) backupDatabase();
if (agentColumns.includes('command')) splitAgentsAndBrains();

function backupDatabase() {
  const backup = path.join(DATA_DIR, `kanban.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.prepare('VACUUM INTO ?').run(backup);
  console.log(`Upgrading the database. Backup saved to ${backup}`);
}

/**
 * Upgrade databases where one "agents" row held both the role and the CLI settings.
 * Old rows become brains (ids are kept); rows that had a role prompt also become agents.
 */
function splitAgentsAndBrains() {
  db.transaction(() => {
    if (!agentColumns.includes('role_prompt')) db.exec("ALTER TABLE agents ADD COLUMN role_prompt TEXT NOT NULL DEFAULT ''");
    db.exec(`
      ALTER TABLE agents RENAME TO brains;
      ALTER TABLE projects RENAME COLUMN default_agent_id TO default_brain_id;
      ALTER TABLE tasks RENAME COLUMN agent_id TO brain_id;
      ALTER TABLE tasks RENAME COLUMN session_agent_id TO session_brain_id;
      ${AGENTS_SCHEMA}
      ALTER TABLE projects ADD COLUMN default_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL;
      ALTER TABLE tasks ADD COLUMN agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL;
      ALTER TABLE tasks ADD COLUMN session_agent_id INTEGER;
      UPDATE tasks SET brain_id = (SELECT default_brain_id FROM projects WHERE id = tasks.project_id) WHERE brain_id IS NULL;
    `);
    const old = db.prepare('SELECT * FROM brains ORDER BY id').all();
    for (const b of old) {
      if (!b.role_prompt.trim()) continue;
      const agentId = db.prepare('INSERT INTO agents (name, prompt) VALUES (?, ?)').run(b.name, b.role_prompt).lastInsertRowid;
      db.prepare('UPDATE projects SET default_agent_id=? WHERE default_brain_id=?').run(agentId, b.id);
      db.prepare('UPDATE tasks SET agent_id=? WHERE brain_id=?').run(agentId, b.id);
      db.prepare('UPDATE tasks SET session_agent_id=? WHERE session_brain_id=?').run(agentId, b.id);
    }
    db.prepare("UPDATE brains SET name = '#' || id").run(); // free the old names before renaming
    for (const b of old) db.prepare('UPDATE brains SET name=? WHERE id=?').run(brainName(b.type, b.model, '', b.id), b.id);
    db.exec('ALTER TABLE brains DROP COLUMN role_prompt');
  })();
}

const isNewBrainsTable = !columnsOf('brains').length;
db.exec(`
${AGENTS_SCHEMA}
CREATE TABLE IF NOT EXISTS brains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('claude','antigravity','opencode')),
  command TEXT NOT NULL,
  model TEXT DEFAULT '',
  effort TEXT NOT NULL DEFAULT '',
  extra_args TEXT DEFAULT '',
  auto_approve INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  default_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
  default_brain_id INTEGER REFERENCES brains(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  position REAL NOT NULL DEFAULT 0,
  agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
  brain_id INTEGER REFERENCES brains(id) ON DELETE SET NULL,
  agent_state TEXT NOT NULL DEFAULT 'idle',
  session_id TEXT,
  session_agent_id INTEGER,
  session_brain_id INTEGER,
  session_skills TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  attachments TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id);
`);

// Databases created before brains had an effort level
if (!columnsOf('brains').includes('effort')) db.exec("ALTER TABLE brains ADD COLUMN effort TEXT NOT NULL DEFAULT ''");

// Databases created before projects had a prompt: existing projects start with the default one
if (!columnsOf('projects').includes('prompt')) {
  db.transaction(() => {
    db.exec("ALTER TABLE projects ADD COLUMN prompt TEXT NOT NULL DEFAULT ''");
    db.prepare('UPDATE projects SET prompt=?').run(DEFAULT_PROJECT_PROMPT);
  })();
}

// The skills table is created last, so an interrupted upgrade runs again
db.transaction(() => {
  if (!columnsOf('agents').includes('role')) db.exec("ALTER TABLE agents ADD COLUMN role TEXT NOT NULL DEFAULT ''");
  if (!columnsOf('tasks').includes('session_skills')) db.exec("ALTER TABLE tasks ADD COLUMN session_skills TEXT NOT NULL DEFAULT ''");
  if (isBeforeSkills) upgradePresetAgents();
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL,
      kind TEXT NOT NULL,
      parent_id INTEGER REFERENCES skills(id),
      name TEXT NOT NULL,
      file TEXT UNIQUE,
      content TEXT
    );
    CREATE TABLE IF NOT EXISTS project_skills (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
      PRIMARY KEY (project_id, skill_id)
    );
  `);
  registerDefaultSkills();
})();

/** Give FE Dev and BE Dev their role, refresh skills that were never edited, and add Mobile Dev */
function upgradePresetAgents() {
  for (const a of PRESET_AGENTS) {
    if (!LEGACY_SKILLS[a.name]) continue;
    db.prepare("UPDATE agents SET role=? WHERE name=? AND role=''").run(a.role, a.name);
    db.prepare('UPDATE agents SET skills=? WHERE name=? AND skills=?').run(a.skills, a.name, LEGACY_SKILLS[a.name]);
  }
  const mobile = PRESET_AGENTS.find((a) => a.role === 'mobile');
  if (!db.prepare('SELECT 1 FROM agents WHERE name=?').get(mobile.name)) {
    db.prepare('INSERT INTO agents (name, role, prompt, skills) VALUES (@name, @role, @prompt, @skills)').run(mobile);
  }
}
/** Add a row for every new skill file. Content stays in the file until it is edited in the UI. */
function registerDefaultSkills() {
  const idOf = (file) => db.prepare('SELECT id FROM skills WHERE file=?').pluck().get(file);
  const ins = db.prepare('INSERT INTO skills (role, kind, parent_id, name, file) VALUES (?, ?, ?, ?, ?)');
  for (const s of defaultSkills.values()) {
    const id = idOf(s.file);
    if (id) db.prepare('UPDATE skills SET name=? WHERE id=?').run(s.name, id);
    else ins.run(s.role, s.kind, s.parent ? idOf(s.parent) : null, s.name, s.file);
  }
}

// Seed defaults only when the tables are first created, so deleted presets stay deleted
if (isNewAgentsTable) {
  const exists = db.prepare('SELECT 1 FROM agents WHERE name=?');
  const ins = db.prepare('INSERT INTO agents (name, role, prompt, skills) VALUES (@name, @role, @prompt, @skills)');
  for (const a of PRESET_AGENTS) if (!exists.get(a.name)) ins.run(a);
}
// Presets added after the first release: inserted once, so deleting them is permanent
if (db.pragma('user_version', { simple: true }) < 1) {
  db.transaction(() => {
    const fullstack = PRESET_AGENTS.find((a) => a.name === 'FullStack Dev');
    if (!db.prepare('SELECT 1 FROM agents WHERE name=?').get(fullstack.name)) {
      db.prepare('INSERT INTO agents (name, role, prompt, skills) VALUES (@name, @role, @prompt, @skills)').run(fullstack);
    }
    db.pragma('user_version = 1');
  })();
}
if (isNewBrainsTable) {
  // claude_default and agy_default: model and effort are left to each CLI's own settings
  const ins = db.prepare('INSERT INTO brains (name, type, command) VALUES (?, ?, ?)');
  for (const [type, command] of [
    ['claude', 'claude'],
    ['antigravity', 'agy'],
  ])
    ins.run(brainName(type, ''), type, command);
}

// Tasks left "running" by an unexpected shutdown are marked as errors
db.prepare("UPDATE tasks SET agent_state = 'error' WHERE agent_state = 'running'").run();

export const STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'];

export function parseMessage(m) {
  return m && { ...m, attachments: JSON.parse(m.attachments || '[]') };
}
