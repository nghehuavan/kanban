// SQLite: schema and first data
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

/** An error with the HTTP status the API should answer with */
export const httpError = (status, message) => Object.assign(new Error(message), { status });

export const DATA_DIR = path.resolve(process.env.KANBAN_DATA_DIR || 'data');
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
    lean INTEGER NOT NULL DEFAULT 1,  -- 1: load no MCP servers and skills from the CLI's own settings, to save tokens
    is_preferred INTEGER NOT NULL DEFAULT 0,  -- 1: the default agent, chosen by the agent check
    works INTEGER,  -- result of the last check, NULL: not checked with these settings
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS project_steps (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
    prompt TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT '',  -- sent to this step only
    built_in_skills INTEGER NOT NULL DEFAULT 1,  -- 1: also send the built-in skills of this step
    rules_draft TEXT,  -- rules proposed by an agent and waiting for the user, NULL: none
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (project_id, step)
  );
  CREATE TABLE IF NOT EXISTS project_assistant (  -- the settings of the assistant, in the same form as those of a step
    project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
    prompt TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS project_knowledge (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('business','architecture','coding_style','skill')),
    name TEXT NOT NULL COLLATE NOCASE,
    content TEXT,  -- the version the steps receive, NULL: never applied
    draft TEXT,    -- written by an agent and waiting for the user, NULL: none
    steps TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (project_id, kind, name)
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    step TEXT NOT NULL DEFAULT 'plan' CHECK (step IN ('plan','coding','review','test','done')),
    position REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    seen_document_id INTEGER NOT NULL DEFAULT 0,  -- the session knows the documents and messages up to these
    seen_message_id INTEGER NOT NULL DEFAULT 0,
    return_sent INTEGER NOT NULL DEFAULT 0,  -- 1: the session has received the report of return_from
    chat_state TEXT,  -- the state from before a chat that was interrupted. An answer brings it back.
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (task_id, step)
  );
  CREATE TABLE IF NOT EXISTS documents (  -- every version of the documents; the latest one is also task_steps.result
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    verdict TEXT CHECK (verdict IN ('pass','fail')),
    author TEXT NOT NULL CHECK (author IN ('agent','user')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (task_id, step, version)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    step TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system','error')),
    content TEXT NOT NULL DEFAULT '',
    attachments TEXT NOT NULL DEFAULT '[]',
    reply_to TEXT,
    final INTEGER NOT NULL DEFAULT 0,  -- 1: the question or result a run of the agent ended with. Its other messages belong to the log
    document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,  -- the version this message brought
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS assistant_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    session_id TEXT,
    session_agent_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS assistant_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES assistant_chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant','proposal','system','error')),
    content TEXT NOT NULL DEFAULT '',
    changes TEXT,  -- proposal only: JSON list, see proposals.js
    state TEXT CHECK (state IN ('pending','applied','dismissed')),  -- proposal only
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_assistant_messages_chat ON assistant_messages(chat_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
  CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, step);
`;

/**
 * What counts as a change of a row and sets its updated_at. Columns only the server needs are not listed: sessions, positions, results of the agent check.
 * A parent table is updated with it, so a task shows the last change of its steps, and a project that of its settings.
 */
const TRACKED = {
  agents: { columns: ['name', 'type', 'command', 'model', 'effort', 'extra_args', 'auto_approve', 'lean'] },
  projects: { columns: ['name', 'path', 'prompt', 'rules'] },
  project_steps: { columns: ['agent_id', 'prompt', 'rules', 'skills', 'built_in_skills', 'rules_draft'], parent: 'projects', key: 'project_id' },
  project_assistant: { columns: ['agent_id', 'prompt', 'rules', 'skills'], parent: 'projects', key: 'project_id' },
  project_knowledge: { columns: ['name', 'content', 'draft', 'steps'], parent: 'projects', key: 'project_id' },
  tasks: { columns: ['title', 'description', 'step'] },
  task_steps: { columns: ['state', 'verdict', 'result', 'stale', 'run_count', 'agent_id'], parent: 'tasks', key: 'task_id' },
  documents: { columns: ['content', 'verdict'], parent: 'tasks', key: 'task_id' },
  messages: { columns: ['content', 'document_id', 'final'] },
  assistant_chats: { columns: ['title'] },
  assistant_messages: { columns: ['content', 'changes', 'state'], parent: 'assistant_chats', key: 'chat_id' },
};
/** Saving the same values again is no change */
const TRIGGERS = Object.entries(TRACKED).map(([table, { columns, parent, key }]) => {
  const touch = (row) => (parent ? `UPDATE ${parent} SET updated_at=datetime('now') WHERE id=${row}.${key};` : '');
  const trigger = (event, when, body) => `CREATE TRIGGER IF NOT EXISTS ${table}_${event.split(' ')[0].toLowerCase()}d AFTER ${event} ON ${table} ${when} BEGIN ${body} END;`;
  return [
    trigger(`UPDATE OF ${columns}`, `WHEN ${columns.map((c) => `OLD.${c} IS NOT NEW.${c}`).join(' OR ')}`, `UPDATE ${table} SET updated_at=datetime('now') WHERE rowid=NEW.rowid; ${touch('NEW')}`),
    ...(parent ? [trigger('INSERT', '', touch('NEW')), trigger('DELETE', '', touch('OLD'))] : []),
  ].join('\n');
}).join('\n');

/** Not in SCHEMA: an older database gets this column from updateColumns(). Without the index, deleting a task reads all messages once per document. */
const DOCUMENT_INDEX = 'CREATE INDEX IF NOT EXISTS idx_messages_document ON messages(document_id)';

/** The agent to use until the user chooses one */
export const DEFAULT_AGENT = 'SELECT id FROM agents ORDER BY is_preferred DESC, id LIMIT 1';

/** CREATE TABLE IF NOT EXISTS does not change a table that is already there. */
function updateColumns() {
  const text = "TEXT NOT NULL DEFAULT ''";
  for (const [table, name, type] of [['projects', 'rules', text], ['project_steps', 'skills', text], ['agents', 'lean', 'INTEGER NOT NULL DEFAULT 1'], ['project_steps', 'prompt', text], ['project_steps', 'rules', text], ['project_steps', 'rules_draft', 'TEXT'], ['project_steps', 'built_in_skills', 'INTEGER NOT NULL DEFAULT 1'], ['agents', 'is_preferred', 'INTEGER NOT NULL DEFAULT 0'], ['agents', 'works', 'INTEGER'], ['task_steps', 'seen_document_id', 'INTEGER NOT NULL DEFAULT 0'], ['task_steps', 'seen_message_id', 'INTEGER NOT NULL DEFAULT 0'], ['task_steps', 'return_sent', 'INTEGER NOT NULL DEFAULT 0'], ['task_steps', 'chat_state', 'TEXT']]) {
    const exists = db.pragma(`table_info(${table})`).some((c) => c.name === name);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  // The project itself has no skills any more, only its steps
  if (db.pragma('table_info(projects)').some((c) => c.name === 'skills')) db.exec('ALTER TABLE projects DROP COLUMN skills');
  const hasColumn = (name) => db.pragma('table_info(messages)').some((c) => c.name === name);
  // Older messages do not say how a run ended: take the last one of the agent before the user wrote again
  if (!hasColumn('final')) {
    db.exec(`
      ALTER TABLE messages ADD COLUMN final INTEGER NOT NULL DEFAULT 0;
      UPDATE messages AS m SET final=1 WHERE role='assistant' AND COALESCE(
        (SELECT n.role FROM messages n WHERE n.task_id=m.task_id AND n.step=m.step AND n.id>m.id AND n.role IN ('user','assistant') ORDER BY n.id LIMIT 1), 'user')='user';
    `);
  }
  if (!hasColumn('document_id')) addFirstVersions();
}
/** Documents had no versions: the one of each step becomes v1, on the message that brought it */
function addFirstVersions() {
  db.exec(`
    ALTER TABLE messages ADD COLUMN document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL;
    UPDATE task_steps SET seen_message_id=COALESCE((SELECT MAX(m.id) FROM messages m WHERE m.task_id=task_steps.task_id AND m.step=task_steps.step AND m.role='assistant'), 0);
  `);
  for (const { task_id: taskId, step, result, verdict } of db.prepare("SELECT * FROM task_steps WHERE result IS NOT NULL AND result<>''").all()) {
    const { lastInsertRowid: id } = db.prepare("INSERT INTO documents (task_id, step, version, content, verdict, author) VALUES (?, ?, 1, ?, ?, 'agent')").run(taskId, step, result, verdict);
    const linked = db.prepare(`UPDATE messages SET document_id=?, content='', final=1 WHERE id=
      (SELECT MAX(id) FROM messages WHERE task_id=? AND step=? AND role='assistant' AND content=?)`).run(id, taskId, step, result);
    if (!linked.changes) db.prepare("INSERT INTO messages (task_id, step, role, content, final, document_id) VALUES (?, ?, 'system', ?, 1, ?)").run(taskId, step, `${step}.md`, id);
  }
}

// ---------- Start ----------
db.transaction(() => {
  const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agents'").get();
  db.exec(SCHEMA);
  updateColumns();
  db.exec(DOCUMENT_INDEX);
  db.exec(TRIGGERS);
  // Model and effort are left to each CLI's own settings
  if (isNew) db.exec("INSERT INTO agents (name, type, command, auto_approve) VALUES ('claude_default', 'claude', 'claude', 1), ('agy_default', 'antigravity', 'agy', 1)");
  // Projects from before the assistant
  db.exec(`INSERT INTO project_assistant (project_id, agent_id) SELECT p.id, a.id FROM projects p, (${DEFAULT_AGENT}) a
    WHERE p.id NOT IN (SELECT project_id FROM project_assistant)`);
})();

/** A run cannot survive a restart. Call only once this process owns the port, so a second start changes nothing. */
export const markInterrupted = db.transaction(() => {
  db.exec(`
    INSERT INTO messages (task_id, step, role, content) SELECT task_id, step, 'error', 'Interrupted by a server shutdown' FROM task_steps WHERE state='running';
    UPDATE task_steps SET chat_state=NULL WHERE state='running' AND step IN ('coding','test'); -- they may have changed files
    UPDATE task_steps SET state='error' WHERE state='running';
  `);
});
