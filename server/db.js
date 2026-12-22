import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { PRESET_AGENTS } from './presets.js';
import { DEFAULT_GROUPS, defaultSkills } from './skill-files.js';

const DATA_DIR = path.resolve(process.env.KANBAN_DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads-v2');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Version 1 used kanban.db. That file is left untouched.
export const db = new Database(path.join(DATA_DIR, 'kanban-v2.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agents'").get();

db.transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS brains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('claude','antigravity')),
      command TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      effort TEXT NOT NULL DEFAULT '',
      extra_args TEXT NOT NULL DEFAULT '',
      auto_approve INTEGER NOT NULL DEFAULT 0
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
    CREATE TABLE IF NOT EXISTS agents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
      brain_id INTEGER NOT NULL REFERENCES brains(id) ON DELETE RESTRICT,
      prompt TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS agent_skills (
      agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
      PRIMARY KEY (agent_id, skill_id)
    );
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS project_agents (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
      agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
      PRIMARY KEY (project_id, step)
    );
    CREATE TABLE IF NOT EXISTS project_skills (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
      PRIMARY KEY (project_id, skill_id)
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
      result TEXT,
      stale INTEGER NOT NULL DEFAULT 0,
      run_count INTEGER NOT NULL DEFAULT 0,
      return_from TEXT,
      session_id TEXT,
      session_brain_id INTEGER,
      agent_name TEXT,
      brain_name TEXT,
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
  `);
  registerDefaultSkills();
  if (isNew) seed();
})();

/** A run cannot survive a restart. Call only once this process owns the port, so a second start changes nothing. */
export const markInterrupted = db.transaction(() => {
  const interrupted = db.prepare("SELECT task_id, step FROM task_steps WHERE state='running'").all();
  for (const r of interrupted) {
    db.prepare("UPDATE task_steps SET state='error' WHERE task_id=? AND step=?").run(r.task_id, r.step);
    db.prepare("INSERT INTO messages (task_id, step, role, content) VALUES (?, ?, 'error', 'Interrupted by a server shutdown')").run(r.task_id, r.step);
  }
});

/** Add a row for every new skill file. Content stays in the file until it is edited in the UI. */
function registerDefaultSkills() {
  const groupIds = {};
  Object.entries(DEFAULT_GROUPS).forEach(([key, name], i) => {
    // A custom group that already has this name becomes the built-in one
    db.prepare('INSERT INTO skill_groups (name, position, is_default) VALUES (?, ?, 1) ON CONFLICT(name) DO UPDATE SET position=excluded.position, is_default=1').run(name, i);
    groupIds[key] = db.prepare('SELECT id FROM skill_groups WHERE name=?').pluck().get(name);
  });
  for (const s of defaultSkills.values()) {
    if (db.prepare('SELECT 1 FROM skills WHERE file=?').get(s.file)) continue;
    // A new built-in skill must not collide with a custom skill of the same name
    const taken = db.prepare('SELECT 1 FROM skills WHERE group_id=? AND name=?').get(groupIds[s.group], s.name);
    db.prepare('INSERT INTO skills (group_id, name, file) VALUES (?, ?, ?)').run(groupIds[s.group], taken ? `${s.name} (built-in)` : s.name, s.file);
  }
}

function seed() {
  // Model and effort are left to each CLI's own settings
  const brain = db.prepare('INSERT INTO brains (name, type, command) VALUES (?, ?, ?)');
  const claude = brain.run('claude_default', 'claude', 'claude').lastInsertRowid;
  brain.run('agy_default', 'antigravity', 'agy');
  for (const a of PRESET_AGENTS) {
    const id = db.prepare('INSERT INTO agents (name, step, brain_id, prompt) VALUES (?, ?, ?, ?)').run(a.name, a.step, claude, a.prompt).lastInsertRowid;
    db.prepare("INSERT INTO agent_skills SELECT ?, id FROM skills WHERE file LIKE ? || '/%'").run(id, a.step);
  }
}
