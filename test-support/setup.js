// Import this first in every test: the tests never touch the real data folder
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-test-'));
process.env.KANBAN_DATA_DIR = path.join(TEMP, 'data'); // before the await, so it is set when the other imports run
process.on('exit', () => fs.rmSync(TEMP, { recursive: true, force: true }));

const { db } = await import('../server/db.js');
const { saveProject } = await import('../server/settings.js');
const { STEPS } = await import('../server/workflow.js');

/** A project in its own temporary folder. Every step uses the first agent. */
export function tempProject(name) {
  const dir = fs.mkdtempSync(path.join(TEMP, 'project-'));
  return saveProject(null, { name, path: dir, steps: Object.fromEntries(STEPS.map((s) => [s, { agent_id: 1 }])) });
}
/** What a finished step leaves behind, without running an agent */
export function writeDocument(taskId, step, content, verdict = null) {
  const version = db.prepare('SELECT COALESCE(MAX(version), 0) + 1 FROM documents WHERE task_id=? AND step=?').pluck().get(taskId, step);
  const { lastInsertRowid: id } = db.prepare("INSERT INTO documents (task_id, step, version, content, verdict, author) VALUES (?, ?, ?, ?, ?, 'agent')").run(taskId, step, version, content, verdict);
  db.prepare("INSERT INTO messages (task_id, step, role, content, final, document_id) VALUES (?, ?, 'assistant', '', 1, ?)").run(taskId, step, id);
  db.prepare("UPDATE task_steps SET state='done', verdict=?, result=?, run_count=run_count+1 WHERE task_id=? AND step=?").run(verdict, content, taskId, step);
}
