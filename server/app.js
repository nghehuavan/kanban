// REST API and WebSocket
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import { db, UPLOAD_DIR } from './db.js';
import { httpError } from './errors.js';
import { suggestFiles, listFolders } from './files.js';
import * as catalog from './catalog.js';
import * as engine from './engine.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const HOST = process.env.HOST || '127.0.0.1';
/**
 * Other websites open in the same browser must not be able to start agents or read the board.
 * The Host check stops hostnames that were pointed at this computer; it is off when the server listens on all addresses.
 */
function sameOrigin(req) {
  const { origin, host = '' } = req.headers;
  if (!['0.0.0.0', '::'].includes(HOST) && ![...LOCAL_HOSTS, HOST].includes(host.replace(/:\d+$/, ''))) return false;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const app = express();
app.use((req, res, next) => (sameOrigin(req) ? next() : res.status(403).json({ error: 'Cross-origin requests are not allowed' })));
app.use(express.json({ limit: '5mb' }));
app.use(express.static(PUBLIC_DIR));
// An attached HTML file must not run with the rights of the board
app.use('/uploads', express.static(UPLOAD_DIR, { setHeaders: (res) => res.set({ 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' }) }));

/** Send what the handler returns as JSON */
const reply = (fn) => (req, res, next) => {
  Promise.resolve().then(() => fn(req)).then((data) => res.json(data ?? { ok: true }), next);
};
const idOf = (req) => Number(req.params.id);
const crud = (url, { list, save, remove }) => {
  app.get(url, reply(list));
  app.post(url, reply((req) => save(null, req.body)));
  app.put(`${url}/:id`, reply((req) => save(idOf(req), req.body)));
  app.delete(`${url}/:id`, reply((req) => remove(idOf(req))));
};

// ---------- Settings ----------
crud('/api/brains', { list: catalog.listBrains, save: catalog.saveBrain, remove: catalog.deleteBrain });
crud('/api/skills', { list: catalog.listSkills, save: catalog.saveSkill, remove: catalog.deleteSkill });
crud('/api/agents', { list: catalog.listAgents, save: catalog.saveAgent, remove: catalog.deleteAgent });
crud('/api/projects', { list: catalog.listProjects, save: catalog.saveProject, remove: engine.deleteProject });
app.get('/api/skill-groups', reply(catalog.listGroups));
app.post('/api/skill-groups', reply((req) => catalog.createGroup(req.body)));
app.delete('/api/skill-groups/:id', reply((req) => catalog.deleteGroup(idOf(req))));

// Models per CLI: fixed aliases for Claude, `agy models` for Antigravity (cached).
// Only runs a command already saved in the settings, never one from the request.
const CLAUDE_MODELS = ['fable', 'opus', 'sonnet', 'haiku'].map((id) => ({ id, label: id }));
let agyModels = { at: 0, command: '', list: [] };
function loadAgyModels() {
  const command = db.prepare("SELECT command FROM brains WHERE type='antigravity' ORDER BY id LIMIT 1").pluck().get() || 'agy';
  if (agyModels.command === command && Date.now() - agyModels.at < 10 * 60 * 1000) return agyModels.list;
  return new Promise((resolve, reject) => {
    execFile(command, ['models'], { timeout: 15000 }, (err, stdout) => {
      if (err) return reject(httpError(502, 'Could not load the Antigravity model list'));
      const list = stdout.split('\n').map((l) => l.split('\t')).filter((c) => c.length > 1 && c[0].trim())
        .map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
      if (list.length) agyModels = { at: Date.now(), command, list };
      resolve(list);
    });
  });
}
app.get('/api/models/:type', reply((req) => ({ claude: () => CLAUDE_MODELS, antigravity: loadAgyModels }[req.params.type]?.() ?? [])));

// ---------- Files ----------
app.get('/api/meta', reply(() => ({ home: os.homedir() })));
app.get('/api/fs/list', reply((req) => listFolders(String(req.query.path || ''), req.query.hidden === '1')));
app.get('/api/projects/:id/files', reply((req) => suggestFiles(catalog.getProject(idOf(req)).path, String(req.query.q || ''))));

// ---------- Tasks ----------
app.get('/api/projects/:id/tasks', reply((req) => engine.listTasks(idOf(req))));
app.post('/api/tasks', reply((req) => engine.createTask(req.body)));
app.get('/api/tasks/:id', reply((req) => engine.getTask(idOf(req))));
app.put('/api/tasks/:id', reply((req) => engine.updateTask(idOf(req), req.body)));
app.delete('/api/tasks/:id', reply((req) => engine.deleteTask(idOf(req))));
app.delete('/api/tasks/:id/messages/:messageId', reply((req) => engine.deleteInput(idOf(req), Number(req.params.messageId))));

/** Only files inside the upload folder may be attached */
function withAttachments(body) {
  const list = Array.isArray(body.attachments) ? body.attachments : [];
  return { ...body, attachments: list.filter((a) => typeof a?.path === 'string' && path.resolve(a.path).startsWith(UPLOAD_DIR + path.sep)) };
}
for (const [action, fn] of Object.entries({ run: engine.runStep, reply: engine.replyStep, next: engine.nextStep, return: engine.returnStep, stop: engine.stopStep })) {
  app.post(`/api/tasks/:id/${action}`, reply((req) => {
    fn(idOf(req), withAttachments(req.body));
    return engine.getTask(idOf(req));
  }));
}

const originalName = (file) => Buffer.from(file.originalname, 'latin1').toString('utf8');
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_DIR, String(idOf(req)));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, `${randomUUID().slice(0, 8)}-${originalName(file).replace(/[^\w.-]+/g, '_').slice(-100)}`),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});
app.post('/api/tasks/:id/uploads', (req, res, next) => {
  try {
    engine.getTask(idOf(req)); // refuse files for unknown tasks before writing them
    next();
  } catch (e) {
    next(e);
  }
}, upload.array('files', 20), reply((req) => req.files.map((f) => ({
  name: originalName(f),
  path: f.path,
  url: `/uploads/${path.relative(UPLOAD_DIR, f.path).split(path.sep).map(encodeURIComponent).join('/')}`,
  isImage: /^image\//.test(f.mimetype),
}))));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err instanceof multer.MulterError ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.message });
});

// ---------- Live updates ----------
export const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }) => sameOrigin(req) });
wss.on('error', () => {}); // it repeats the server's errors, which index.js reports
for (const type of ['task', 'task_deleted', 'message', 'message_deleted', 'log_cleared', 'delta']) {
  engine.events.on(type, (payload) => {
    const data = JSON.stringify({ type, payload });
    for (const c of wss.clients) if (c.readyState === 1) c.send(data);
  });
}
