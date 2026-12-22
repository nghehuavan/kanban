import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import { db, UPLOAD_DIR, STATUSES, parseMessage, brainName } from './db.js';
import { runAgent, killTree } from './runner.js';
import { DEFAULT_PROJECT_PROMPT } from './presets.js';
import { ROLES } from './skills.js';
import { listSkills, createSkill, updateSkill, deleteSkill, projectSkillIds, setProjectSkills, skillsForRoles } from './skill-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 6789);
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}

const wrap = (fn) => (req, res) => {
  try {
    const out = fn(req, res);
    if (out instanceof Promise) out.catch((e) => res.status(e.status || 500).json({ error: e.message }));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
const httpError = (status, message) => Object.assign(new Error(message), { status });

// ---------- AI agents (role, prompt + base skills) ----------
const pickText = (body, fields) => Object.fromEntries(fields.filter((f) => body[f] !== undefined).map((f) => [f, String(body[f] ?? '').trim()]));
function updateRow(table, id, values) {
  const keys = Object.keys(values);
  if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...values, id });
  return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
}
const AGENT_FIELDS = ['name', 'role', 'prompt', 'skills'];
/** Roles are stored as "frontend,backend": known names, no duplicates, fixed order */
function normalizeRole(role) {
  const names = role.split(',').map((r) => r.trim()).filter(Boolean);
  if (names.some((r) => !ROLES.includes(r))) throw httpError(400, 'Invalid role');
  return ROLES.filter((r) => names.includes(r)).join(',');
}
app.get(
  '/api/agents',
  wrap((req, res) => res.json(db.prepare('SELECT * FROM agents ORDER BY id').all())),
);
app.post(
  '/api/agents',
  wrap((req, res) => {
    const a = { name: '', role: '', prompt: '', skills: '', ...pickText(req.body, AGENT_FIELDS) };
    if (!a.name) throw httpError(400, 'Agent name is required');
    a.role = normalizeRole(a.role);
    const r = db.prepare('INSERT INTO agents (name,role,prompt,skills) VALUES (@name,@role,@prompt,@skills)').run(a);
    res.json(db.prepare('SELECT * FROM agents WHERE id=?').get(r.lastInsertRowid));
  }),
);
app.put(
  '/api/agents/:id',
  wrap((req, res) => {
    if (!db.prepare('SELECT 1 FROM agents WHERE id=?').get(req.params.id)) throw httpError(404, 'Agent not found');
    const a = pickText(req.body, AGENT_FIELDS);
    if (a.name === '') throw httpError(400, 'Agent name is required');
    if (a.role !== undefined) a.role = normalizeRole(a.role);
    res.json(updateRow('agents', req.params.id, a));
  }),
);
app.delete(
  '/api/agents/:id',
  wrap((req, res) => {
    db.prepare('DELETE FROM agents WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  }),
);

// ---------- Technology skills ----------
app.get('/api/skills', wrap((req, res) => res.json(listSkills())));
app.post('/api/skills', wrap((req, res) => res.json(createSkill(req.body))));
app.put(
  '/api/skills/:id',
  wrap((req, res) => {
    const skill = updateSkill(req.params.id, req.body);
    if (!skill) throw httpError(404, 'Skill not found');
    res.json(skill);
  }),
);
app.delete(
  '/api/skills/:id',
  wrap((req, res) => {
    deleteSkill(req.params.id);
    res.json({ ok: true });
  }),
);

// ---------- AI brains (CLI + model) ----------
const BRAIN_TYPES = ['claude', 'antigravity', 'opencode'];
const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh']; // '' = CLI default
const CLAUDE_MODELS = ['fable', 'opus', 'sonnet', 'haiku'].map((id) => ({ id, label: id }));
function cleanBrain(body) {
  const b = pickText(body, ['type', 'command', 'model', 'effort', 'extra_args']);
  if (body.auto_approve !== undefined) b.auto_approve = body.auto_approve ? 1 : 0;
  if (b.type !== undefined && !BRAIN_TYPES.includes(b.type)) throw httpError(400, 'Invalid CLI type');
  if (b.effort !== undefined && !EFFORTS.includes(b.effort)) throw httpError(400, 'Invalid effort level');
  if (b.command === '') throw httpError(400, 'Command is required');
  return b;
}
app.get(
  '/api/brains',
  wrap((req, res) => res.json(db.prepare('SELECT * FROM brains ORDER BY id').all())),
);
app.post(
  '/api/brains',
  wrap((req, res) => {
    const b = { model: '', effort: '', extra_args: '', auto_approve: 0, ...cleanBrain(req.body) };
    if (!b.type || !b.command) throw httpError(400, 'CLI type and command are required');
    b.name = brainName(b.type, b.model, b.effort);
    const r = db.prepare('INSERT INTO brains (name,type,command,model,effort,extra_args,auto_approve) VALUES (@name,@type,@command,@model,@effort,@extra_args,@auto_approve)').run(b);
    res.json(db.prepare('SELECT * FROM brains WHERE id=?').get(r.lastInsertRowid));
  }),
);
app.put(
  '/api/brains/:id',
  wrap((req, res) => {
    const cur = db.prepare('SELECT * FROM brains WHERE id=?').get(req.params.id);
    if (!cur) throw httpError(404, 'Brain not found');
    const b = cleanBrain(req.body);
    const next = { ...cur, ...b };
    if (['type', 'model', 'effort'].some((k) => next[k] !== cur[k])) b.name = brainName(next.type, next.model, next.effort, cur.id);
    // A session belongs to one CLI, so it cannot be resumed after switching CLI type
    if (next.type !== cur.type) db.prepare('UPDATE tasks SET session_id=NULL WHERE session_brain_id=?').run(cur.id);
    res.json(updateRow('brains', cur.id, b));
  }),
);
app.delete(
  '/api/brains/:id',
  wrap((req, res) => {
    db.prepare('DELETE FROM brains WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  }),
);

// Models per CLI: fixed aliases for Claude, `agy models` for Antigravity (cached).
// Only runs a command already saved in the settings, never one from the request.
let agyModels = { at: 0, command: '', list: [] };
app.get(
  '/api/models/:type',
  wrap((req, res) => {
    if (req.params.type === 'claude') return res.json(CLAUDE_MODELS);
    if (req.params.type !== 'antigravity') return res.json([]);
    const command = db.prepare("SELECT command FROM brains WHERE type='antigravity' ORDER BY id LIMIT 1").get()?.command || 'agy';
    if (agyModels.command === command && Date.now() - agyModels.at < 10 * 60 * 1000) return res.json(agyModels.list);
    execFile(command, ['models'], { timeout: 15000 }, (err, stdout) => {
      if (err) return res.status(502).json({ error: 'Could not load the Antigravity model list' });
      const list = stdout
        .split('\n')
        .map((l) => l.split('\t'))
        .filter((c) => c.length > 1 && c[0].trim())
        .map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
      if (list.length) agyModels = { at: Date.now(), command, list };
      res.json(list);
    });
  }),
);

// ---------- Projects ----------
const withSkills = (project) => project && { ...project, skill_ids: projectSkillIds(project.id) };
const getProject = (id) => withSkills(db.prepare('SELECT * FROM projects WHERE id=?').get(id));
app.get(
  '/api/projects',
  wrap((req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY id').all().map(withSkills))),
);
app.post(
  '/api/projects',
  wrap((req, res) => {
    const p = String(req.body.path || '').trim();
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw httpError(400, 'Folder does not exist');
    const name = String(req.body.name || '').trim() || path.basename(p);
    const id = db.transaction(() => {
      const r = db
        .prepare('INSERT INTO projects (name,path,prompt,default_agent_id,default_brain_id) VALUES (?,?,?,?,?)')
        .run(name, p, String(req.body.prompt ?? DEFAULT_PROJECT_PROMPT).trim(), req.body.default_agent_id || null, req.body.default_brain_id || null);
      setProjectSkills(r.lastInsertRowid, req.body.skill_ids ?? []);
      return r.lastInsertRowid;
    })();
    res.json(getProject(id));
  }),
);
app.put(
  '/api/projects/:id',
  wrap((req, res) => {
    const cur = db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
    if (!cur) throw httpError(404, 'Project not found');
    const next = { ...cur, ...req.body };
    db.transaction(() => {
      db.prepare('UPDATE projects SET name=?, path=?, prompt=?, default_agent_id=?, default_brain_id=? WHERE id=?').run(next.name, next.path, String(next.prompt ?? '').trim(), next.default_agent_id || null, next.default_brain_id || null, cur.id);
      if (req.body.skill_ids !== undefined) setProjectSkills(cur.id, req.body.skill_ids);
    })();
    res.json(getProject(cur.id));
  }),
);
app.delete(
  '/api/projects/:id',
  wrap((req, res) => {
    db.prepare('DELETE FROM projects WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  }),
);

// File suggestions for @ (skips heavy folders and sensitive files)
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '.nuxt', '.cache', '.idea', '.vscode', '__pycache__', '.venv', 'venv', 'coverage', 'storage', 'target']);
const SENSITIVE = /(^\.env)|(\.(pem|key|p12|pfx|jks|keystore|sqlite|sql|dump|bak|log)$)|(credentials|secret)/i;
const fileCache = new Map();
function listProjectFiles(root) {
  const hit = fileCache.get(root);
  if (hit && Date.now() - hit.at < 20000) return hit.files;
  const files = [];
  const walk = (dir, depth) => {
    if (files.length > 10000 || depth > 12) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (SENSITIVE.test(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!IGNORE_DIRS.has(e.name)) walk(full, depth + 1);
      } else if (e.isFile()) files.push(path.relative(root, full));
    }
  };
  walk(root, 0);
  fileCache.set(root, { at: Date.now(), files });
  return files;
}
app.get(
  '/api/projects/:id/files',
  wrap((req, res) => {
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
    if (!p) throw httpError(404, 'Project not found');
    const q = String(req.query.q || '').toLowerCase();
    const files = listProjectFiles(p.path);
    const scored = [];
    for (const f of files) {
      const lf = f.toLowerCase();
      const base = path.basename(lf);
      let s = -1;
      if (!q) s = 1;
      else if (base.startsWith(q)) s = 3;
      else if (base.includes(q)) s = 2;
      else if (lf.includes(q)) s = 1;
      if (s > 0) scored.push([s, f]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].length - b[1].length);
    res.json(scored.slice(0, 20).map((x) => x[1]));
  }),
);

// ---------- Folder picker (Windows, macOS, Linux) ----------
const isDirectory = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false; // broken link or no access
  }
};
// Windows has no single root folder, so the picker needs the list of drives
const listDrives = () => (process.platform === 'win32' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `${c}:\\`).filter(isDirectory) : []);
app.get(
  '/api/fs/list',
  wrap((req, res) => {
    const dir = path.resolve(String(req.query.path || os.homedir()));
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      const reason = { ENOENT: 'Folder does not exist', ENOTDIR: 'This path is not a folder', EACCES: 'No permission to open this folder', EPERM: 'No permission to open this folder' }[e.code];
      throw httpError(400, reason ? `${reason}: ${dir}` : e.message);
    }
    const dirs = entries
      .filter((e) => req.query.hidden === '1' || !e.name.startsWith('.'))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name), entry: e }))
      .filter(({ entry, path: p }) => entry.isDirectory() || (entry.isSymbolicLink() && isDirectory(p)))
      .map(({ name, path: p }) => ({ name, path: p }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    res.json({ path: dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, drives: listDrives(), dirs });
  }),
);

// ---------- Tasks ----------
const TASK_SELECT = `SELECT t.*, a.name AS agent_name, b.name AS brain_name FROM tasks t
  LEFT JOIN projects p ON p.id = t.project_id
  LEFT JOIN agents a ON a.id = t.agent_id
  LEFT JOIN brains b ON b.id = COALESCE(t.brain_id, p.default_brain_id)`;
const getTask = (id) => db.prepare(`${TASK_SELECT} WHERE t.id=?`).get(id);
const emitTask = (id) => {
  const t = getTask(id);
  if (t) broadcast('task', t);
  return t;
};

app.get(
  '/api/projects/:id/tasks',
  wrap((req, res) => {
    res.json(db.prepare(`${TASK_SELECT} WHERE t.project_id=? ORDER BY t.position, t.id`).all(req.params.id));
  }),
);
app.post(
  '/api/tasks',
  wrap((req, res) => {
    const { project_id, title, description = '', status = 'todo' } = req.body;
    if (!project_id || !String(title || '').trim()) throw httpError(400, 'Title is required');
    if (!STATUSES.includes(status)) throw httpError(400, 'Invalid status');
    const project = db.prepare('SELECT * FROM projects WHERE id=?').get(project_id);
    if (!project) throw httpError(404, 'Project not found');
    // Omitted -> project default; null -> explicitly none
    const { agent_id = project.default_agent_id, brain_id = project.default_brain_id } = req.body;
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM tasks WHERE project_id=? AND status=?').get(project_id, status).p;
    const r = db.prepare('INSERT INTO tasks (project_id,title,description,status,agent_id,brain_id,position) VALUES (?,?,?,?,?,?,?)').run(project_id, String(title).trim(), description, status, agent_id || null, brain_id || null, pos);
    res.json(emitTask(r.lastInsertRowid));
  }),
);
app.get(
  '/api/tasks/:id',
  wrap((req, res) => {
    const t = getTask(req.params.id);
    if (!t) throw httpError(404, 'Task not found');
    const messages = db.prepare('SELECT * FROM messages WHERE task_id=? ORDER BY id').all(t.id).map(parseMessage);
    res.json({ ...t, messages, running: running.has(t.id) });
  }),
);
app.put(
  '/api/tasks/:id',
  wrap((req, res) => {
    const cur = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
    if (!cur) throw httpError(404, 'Task not found');
    const b = req.body;
    const next = {
      title: b.title !== undefined ? String(b.title).trim() || cur.title : cur.title,
      description: b.description ?? cur.description,
      status: STATUSES.includes(b.status) ? b.status : cur.status,
      position: typeof b.position === 'number' ? b.position : cur.position,
      agent_id: b.agent_id !== undefined ? b.agent_id || null : cur.agent_id,
      brain_id: b.brain_id !== undefined ? b.brain_id || null : cur.brain_id,
      agent_state: ['idle', 'done', 'waiting', 'error'].includes(b.agent_state) && !running.has(cur.id) ? b.agent_state : cur.agent_state,
    };
    db.prepare(
      `UPDATE tasks SET title=@title, description=@description, status=@status, position=@position,
    agent_id=@agent_id, brain_id=@brain_id, agent_state=@agent_state, updated_at=datetime('now') WHERE id=@id`,
    ).run({ ...next, id: cur.id });

    // First move to "In Progress" starts the agent automatically
    if (b.status === 'in_progress' && cur.status !== 'in_progress' && !running.has(cur.id)) {
      const count = db.prepare("SELECT COUNT(*) c FROM messages WHERE task_id=? AND role='user'").get(cur.id).c;
      if (count === 0) {
        try {
          startRun(cur.id, DEFAULT_REQUEST, []);
        } catch (e) {
          addMessage(cur.id, 'error', e.message);
        }
      }
    }
    res.json(emitTask(cur.id));
  }),
);
app.delete(
  '/api/tasks/:id',
  wrap((req, res) => {
    const ch = running.get(Number(req.params.id));
    if (ch) {
      ch.stoppedByUser = true;
      killTree(ch);
    }
    db.prepare('DELETE FROM tasks WHERE id=?').run(req.params.id);
    broadcast('task_deleted', { id: Number(req.params.id) });
    res.json({ ok: true });
  }),
);

// ---------- Conversation + agent runs ----------
const running = new Map(); // taskId -> child process

function addMessage(taskId, role, content, attachments = []) {
  const r = db.prepare('INSERT INTO messages (task_id,role,content,attachments) VALUES (?,?,?,?)').run(taskId, role, content, JSON.stringify(attachments));
  const m = parseMessage(db.prepare('SELECT * FROM messages WHERE id=?').get(r.lastInsertRowid));
  broadcast('message', m);
  return m;
}

const DEFAULT_REQUEST = 'Please start working on this task.';
const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag}>`;
const attachmentList = (attachments) => attachments.map((a) => `- ${a.path}`).join('\n');
/** Shorten long text but keep both ends: the conclusion is usually at the end */
const clip = (text, head = 800, tail = 1200) => (text.length <= head + tail ? text : `${text.slice(0, head)}\n[...]\n${text.slice(-tail)}`);

/**
 * Role, skills, task and history are sent once per session; project rules go with every message.
 * The user's request comes last, except CLI slash commands, which only work at the very start.
 */
function buildPrompt(project, agent, skills, task, userText, attachments, freshSession) {
  const context = [];
  if (freshSession && agent) {
    context.push(section('agent_role', `Your role: ${agent.name}`, agent.prompt, agent.skills && `Skills and guidelines:\n${agent.skills}`,
      skills.length && `Technologies of this project. Where these are more specific than the guidelines above, follow these:\n\n${skills.map((s) => `# ${s.name}\n${s.content}`).join('\n\n')}`));
  }
  if (project.prompt) {
    context.push(section('project_rules', 'Follow these rules. If they conflict with the agent role, these rules win. If they conflict with what the user explicitly asks for, the user wins.', project.prompt));
  }
  if (freshSession) {
    context.push(section('task', 'You are working on a task from a Kanban board.', `Title: ${task.title}`, task.description && `Description:\n${task.description}`));
    const history = db.prepare("SELECT * FROM messages WHERE task_id=? AND role IN ('user','assistant') ORDER BY id").all(task.id).map(parseMessage);
    history.pop(); // drop the current message (just saved)
    if (history.length) {
      const lines = history.slice(-30).map((m) => `[${m.role}] ${clip(m.content)}` + (m.attachments.length ? `\nAttached files:\n${attachmentList(m.attachments)}` : ''));
      context.push(section('conversation_history', 'Earlier conversation on this task, from a previous session:', lines.join('\n\n')));
    }
  }
  const files = attachments.length ? [section('attached_files', 'Read them directly from these paths:', attachmentList(attachments))] : [];
  const isCommand = /^\/[\w:-]+(\s|$)/.test(userText);
  const parts = isCommand ? [userText, ...files, ...context] : [...context, ...files, section('user_request', userText)];
  return parts.join('\n\n');
}

function startRun(taskId, userText, attachments) {
  if (running.has(taskId)) throw httpError(409, 'An agent is already running this task');
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);
  if (!task) throw httpError(404, 'Task not found');
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(task.project_id);
  const brain = db.prepare('SELECT * FROM brains WHERE id=?').get(task.brain_id || project.default_brain_id);
  if (!brain) throw httpError(400, 'No AI brain selected for this task or project');
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(task.agent_id); // optional

  const skills = agent ? skillsForRoles(project.id, agent.role) : [];
  const skillKey = skills.map((s) => s.id).sort((a, b) => a - b).join(',');

  addMessage(taskId, 'user', userText, attachments);
  const sameSession = task.session_id && task.session_brain_id === brain.id && task.session_agent_id === task.agent_id && task.session_skills === skillKey;
  const prompt = buildPrompt(project, agent, skills, task, userText, attachments, !sameSession);

  const status = ['backlog', 'todo'].includes(task.status) ? 'in_progress' : task.status;
  db.prepare("UPDATE tasks SET agent_state='running', status=?, updated_at=datetime('now') WHERE id=?").run(status, taskId);
  emitTask(taskId);

  const { child, done } = runAgent(
    brain,
    {
      prompt,
      cwd: project.path,
      sessionId: sameSession ? task.session_id : null,
      files: attachments.map((a) => a.path),
    },
    {
      onSession: (sid) => db.prepare('UPDATE tasks SET session_id=?, session_brain_id=?, session_agent_id=?, session_skills=? WHERE id=?').run(sid, brain.id, task.agent_id, skillKey, taskId),
      onMessage: (role, content) => addMessage(taskId, role, content),
      onDelta: (key, text) => broadcast('delta', { task_id: taskId, key, text }),
    },
  );
  running.set(taskId, child);

  done.then(({ state, note }) => {
    running.delete(taskId);
    if (child.stoppedByUser) {
      state = 'idle';
      note = 'Agent stopped.';
    }
    if (note) addMessage(taskId, state === 'error' ? 'error' : 'system', note);
    const cur = db.prepare('SELECT status FROM tasks WHERE id=?').get(taskId);
    if (!cur) return;
    const nextStatus = state === 'done' && cur.status === 'in_progress' ? 'review' : cur.status;
    db.prepare("UPDATE tasks SET agent_state=?, status=?, updated_at=datetime('now') WHERE id=?").run(state, nextStatus, taskId);
    emitTask(taskId);
    broadcast('delta_clear', { task_id: taskId });
  });
}

app.post(
  '/api/tasks/:id/messages',
  wrap((req, res) => {
    const text = String(req.body.content || '').trim();
    const attachments = Array.isArray(req.body.attachments) ? req.body.attachments : [];
    if (!text && !attachments.length) throw httpError(400, 'Message is empty');
    // only accept files inside the uploads folder
    const safe = attachments.filter((a) => a?.path && path.resolve(a.path).startsWith(UPLOAD_DIR + path.sep));
    startRun(Number(req.params.id), text || 'See the attached files.', safe);
    res.json({ ok: true });
  }),
);
// Start over: drop the conversation and session, then send the first request again in a new session
app.post(
  '/api/tasks/:id/restart',
  wrap((req, res) => {
    const task = getTask(req.params.id);
    if (!task) throw httpError(404, 'Task not found');
    if (running.has(task.id)) throw httpError(409, 'Stop the agent before restarting this task');
    if (!task.brain_name) throw httpError(400, 'No AI brain selected for this task or project'); // check before deleting anything
    const first = parseMessage(db.prepare("SELECT * FROM messages WHERE task_id=? AND role='user' ORDER BY id LIMIT 1").get(task.id));
    db.transaction(() => {
      db.prepare('DELETE FROM messages WHERE task_id=?').run(task.id);
      db.prepare("UPDATE tasks SET session_id=NULL, session_brain_id=NULL, session_agent_id=NULL, session_skills='', status='in_progress' WHERE id=?").run(task.id);
    })();
    broadcast('task_reset', { id: task.id });
    startRun(task.id, first?.content || DEFAULT_REQUEST, first?.attachments || []);
    res.json({ ok: true });
  }),
);
app.post(
  '/api/tasks/:id/stop',
  wrap((req, res) => {
    const child = running.get(Number(req.params.id));
    if (!child) throw httpError(400, 'Agent is not running');
    child.stoppedByUser = true;
    killTree(child, 'SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL');
    }, 5000);
    res.json({ ok: true });
  }),
);

// ---------- Attachment uploads ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_DIR, String(Number(req.params.id) || 0));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const name = Buffer.from(file.originalname, 'latin1')
        .toString('utf8')
        .replace(/[^\w.\-]+/g, '_')
        .slice(-100);
      cb(null, `${Date.now()}-${name}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});
app.post(
  '/api/tasks/:id/uploads',
  upload.array('files', 20),
  wrap((req, res) => {
    res.json(
      req.files.map((f) => ({
        name: Buffer.from(f.originalname, 'latin1').toString('utf8'),
        path: f.path,
        url: '/uploads/' + path.relative(UPLOAD_DIR, f.path).split(path.sep).map(encodeURIComponent).join('/'),
        isImage: /^image\//.test(f.mimetype),
      })),
    );
  }),
);

app.get('/api/meta', (req, res) => res.json({ statuses: STATUSES, home: os.homedir(), defaultProjectPrompt: DEFAULT_PROJECT_PROMPT }));

server.listen(PORT, HOST, () => {
  console.log(`AI Kanban is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

const shutdown = () => {
  for (const c of running.values()) killTree(c);
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
