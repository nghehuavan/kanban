// SQLite: schema, first data and the built-in skills
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** An error with the HTTP status the API should answer with */
export const httpError = (status, message) => Object.assign(new Error(message), { status });

const DATA_DIR = path.resolve(process.env.KANBAN_DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'kanban.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('claude','antigravity')),
    command TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    effort TEXT NOT NULL DEFAULT '',
    extra_args TEXT NOT NULL DEFAULT '',
    auto_approve INTEGER NOT NULL DEFAULT 1,
    is_preferred INTEGER NOT NULL DEFAULT 0,  -- 1: the default agent, chosen by the agent check
    works INTEGER  -- result of the last check, NULL: not checked with these settings
  );
  CREATE TABLE IF NOT EXISTS skill_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    position INTEGER NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES skill_groups(id) ON DELETE RESTRICT,
    name TEXT NOT NULL COLLATE NOCASE,
    content TEXT,      -- NULL: use the content of the file
    file TEXT UNIQUE,  -- NULL: custom skill
    UNIQUE (group_id, name)
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS project_steps (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
    prompt TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    rules_draft TEXT,  -- rules proposed by an agent and waiting for the user, NULL: none
    PRIMARY KEY (project_id, step)
  );
  CREATE TABLE IF NOT EXISTS project_step_skills (
    project_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, step, skill_id),
    FOREIGN KEY (project_id, step) REFERENCES project_steps(project_id, step) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS project_knowledge (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('business','architecture','coding_style','skill')),
    name TEXT NOT NULL COLLATE NOCASE,
    content TEXT,  -- the version the steps receive, NULL: never applied
    draft TEXT,    -- written by an agent and waiting for the user, NULL: none
    steps TEXT NOT NULL DEFAULT '[]',
    UNIQUE (project_id, kind, name)
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    step TEXT NOT NULL DEFAULT 'plan' CHECK (step IN ('plan','coding','review','test','done')),
    position REAL NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS task_steps (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('idle','running','waiting','done','error','stopped')),
    verdict TEXT CHECK (verdict IN ('pass','fail')),
    result TEXT,       -- the Markdown document of the step: plan.md, coding.md, review.md or test.md
    stale INTEGER NOT NULL DEFAULT 0,
    run_count INTEGER NOT NULL DEFAULT 0,
    return_from TEXT,
    session_id TEXT,
    session_agent_id INTEGER,
    agent_name TEXT,
    agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,  -- NULL: use the agent of the project
    PRIMARY KEY (task_id, step)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    step TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system','error')),
    content TEXT NOT NULL DEFAULT '',
    attachments TEXT NOT NULL DEFAULT '[]',
    reply_to TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
  CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, step);
`;

/** CREATE TABLE IF NOT EXISTS does not change a table that is already there */
function addMissingColumns() {
  const text = "TEXT NOT NULL DEFAULT ''";
  for (const [table, name, type] of [['projects', 'rules', text], ['project_steps', 'prompt', text], ['project_steps', 'rules', text], ['project_steps', 'rules_draft', 'TEXT'], ['agents', 'is_preferred', 'INTEGER NOT NULL DEFAULT 0'], ['agents', 'works', 'INTEGER']]) {
    const exists = db.pragma(`table_info(${table})`).some((c) => c.name === name);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}

// ---------- Built-in skills ----------
const SKILLS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills');
// Folder name in server/skills/ -> group name, in display and prompt order
const DEFAULT_GROUPS = {
  plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test',
  frontend: 'Frontend', backend: 'Backend', database: 'Database', mobile: 'Mobile',
};
/** By file ("backend/laravel.md"): the first line is "# Name", the rest is the content */
export const defaultSkills = new Map(Object.keys(DEFAULT_GROUPS).flatMap((group) =>
  fs.readdirSync(path.join(SKILLS_DIR, group)).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const [heading, ...rest] = fs.readFileSync(path.join(SKILLS_DIR, group, f), 'utf8').split(/\r?\n/);
    return [`${group}/${f}`, { group, name: heading.replace(/^#\s+/, '').trim(), content: rest.join('\n').trim() }];
  })));

/** Add a row for every new skill file. The content stays in the file until it is edited in the UI. */
function registerDefaultSkills() {
  const groupIds = {};
  Object.entries(DEFAULT_GROUPS).forEach(([key, name], i) => {
    // A custom group that already has this name becomes the built-in one
    db.prepare('INSERT INTO skill_groups (name, position, is_default) VALUES (?, ?, 1) ON CONFLICT(name) DO UPDATE SET position=excluded.position, is_default=1').run(name, i);
    groupIds[key] = db.prepare('SELECT id FROM skill_groups WHERE name=?').pluck().get(name);
  });
  for (const [file, { group, name }] of defaultSkills) {
    if (db.prepare('SELECT 1 FROM skills WHERE file=?').get(file)) continue;
    // A new built-in skill must not collide with a custom skill of the same name
    const taken = db.prepare('SELECT 1 FROM skills WHERE group_id=? AND name=?').get(groupIds[group], name);
    db.prepare('INSERT INTO skills (group_id, name, file) VALUES (?, ?, ?)').run(groupIds[group], taken ? `${name} (built-in)` : name, file);
  }
}

// ---------- Start ----------
db.transaction(() => {
  const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agents'").get();
  db.exec(SCHEMA);
  addMissingColumns();
  registerDefaultSkills();
  // Model and effort are left to each CLI's own settings
  if (isNew) db.exec("INSERT INTO agents (name, type, command, auto_approve) VALUES ('claude_default', 'claude', 'claude', 1), ('agy_default', 'antigravity', 'agy', 1)");
})();

/** A run cannot survive a restart. Call only once this process owns the port, so a second start changes nothing. */
export const markInterrupted = db.transaction(() => {
  db.exec(`
    INSERT INTO messages (task_id, step, role, content) SELECT task_id, step, 'error', 'Interrupted by a server shutdown' FROM task_steps WHERE state='running';
    UPDATE task_steps SET state='error' WHERE state='running';
  `);
});
