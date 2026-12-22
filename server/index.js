// Starts the server: REST API and WebSocket
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MulterError } from 'multer';
import { WebSocketServer } from 'ws';
import { UPLOAD_DIR, markInterrupted } from './db.js';
import { checkAgent, checkType } from './agent-check.js';
import * as files from './files.js';
import * as knowledge from './knowledge.js';
import * as settings from './settings.js';
import * as tasks from './tasks.js';
import { STEP_RULES } from './workflow.js';

const PORT = Number(process.env.PORT || 6789);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Other websites open in the same browser must not be able to start agents or read the board.
 * The Host check stops hostnames that were pointed at this computer; it is off when the server listens on all addresses.
 */
function sameOrigin({ headers: { origin, host = '' } }) {
  const known = ['localhost', '127.0.0.1', '[::1]', HOST].includes(host.replace(/:\d+$/, ''));
  if (!known && !['0.0.0.0', '::'].includes(HOST)) return false;
  return !origin || (URL.canParse(origin) && new URL(origin).host === host);
}

const app = express();
app.use((req, res, next) => (sameOrigin(req) ? next() : res.status(403).json({ error: 'Cross-origin requests are not allowed' })));
app.use(express.json({ limit: '5mb' }));
app.use(express.static(PUBLIC_DIR));
// An attached HTML file must not run with the rights of the board
app.use('/uploads', express.static(UPLOAD_DIR, { setHeaders: (res) => res.set({ 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' }) }));

// ---------- Routes: each handler gets (id, body, req), and what it returns is sent as JSON ----------
const route = (method, url, handler, ...middleware) => app[method](url, ...middleware, async (req, res, next) => {
  try {
    res.json(await handler(Number(req.params.id), req.body ?? {}, req) ?? { ok: true });
  } catch (e) {
    next(e);
  }
});
const crud = (url, list, save, remove) => {
  route('get', url, list);
  route('post', url, (id, body) => save(null, body));
  route('put', `${url}/:id`, save);
  route('delete', `${url}/:id`, remove);
};

crud('/api/agents', settings.listAgents, settings.saveAgent, settings.deleteAgent);
route('post', '/api/agents/check', (id, body) => checkType(body.type));
route('post', '/api/agents/test', (id, body) => settings.testSettings(body));
route('post', '/api/agents/:id/check', (id) => checkAgent(id));
crud('/api/skills', settings.listSkills, settings.saveSkill, settings.deleteSkill);
route('get', '/api/skill-groups', settings.listGroups);
route('post', '/api/skill-groups', (id, body) => settings.createGroup(body));
route('delete', '/api/skill-groups/:id', settings.deleteGroup);
crud('/api/projects', settings.listProjects, settings.saveProject, (id) => { knowledge.forget(id); tasks.deleteProject(id); });
route('get', '/api/projects/:id/knowledge', knowledge.getKnowledge);
route('post', '/api/projects/:id/knowledge/generate', knowledge.generate);
route('post', '/api/projects/:id/knowledge/stop', knowledge.stop);
route('put', '/api/projects/:id/knowledge/:documentId', (id, body, req) => knowledge.applyDocument(id, req.params.documentId, body));
route('delete', '/api/projects/:id/knowledge/:documentId', (id, body, req) => knowledge.deleteDocument(id, req.params.documentId));
route('delete', '/api/projects/:id/knowledge/:documentId/draft', (id, body, req) => knowledge.discardDraft(id, req.params.documentId));
route('get', '/api/models/:type', (id, body, req) => settings.listModels(req.params.type));

route('get', '/api/meta', () => ({ home: os.homedir(), step_rules: STEP_RULES, dev: process.env.KANBAN_DEV === '1' }));
route('get', '/api/fs/list', (id, body, req) => files.listFolders(String(req.query.path || ''), req.query.hidden === '1'));
route('get', '/api/projects/:id/files', (id, body, req) => files.suggestFiles(settings.getProject(id).path, String(req.query.q || '')));

route('get', '/api/projects/:id/tasks', tasks.listTasks);
route('post', '/api/tasks', (id, body) => tasks.createTask(body));
route('get', '/api/tasks/:id', tasks.getTask);
route('put', '/api/tasks/:id', tasks.updateTask);
route('delete', '/api/tasks/:id', tasks.deleteTask);
route('put', '/api/tasks/:id/agent', tasks.setAgent);
route('post', '/api/tasks/:id/run', tasks.runStep);
route('post', '/api/tasks/:id/reply', tasks.replyStep);
route('post', '/api/tasks/:id/next', tasks.nextStep);
route('post', '/api/tasks/:id/return', tasks.returnStep);
route('post', '/api/tasks/:id/stop', tasks.stopStep);
route('put', '/api/tasks/:id/documents/:name', (id, body, req) => tasks.savePlan(id, req.params.name, body));
app.get('/api/tasks/:id/documents/:name', (req, res) => {
  const { result } = tasks.getDocument(Number(req.params.id), req.params.name);
  res.attachment(`task-${Number(req.params.id)}-${req.params.name}`).type('text/markdown').send(`${result}\n`);
});
route('delete', '/api/tasks/:id/messages/:messageId', (id, body, req) => tasks.deleteInput(id, Number(req.params.messageId)));
route('post', '/api/tasks/:id/uploads', (id, body, req) => req.files.map(files.describeUpload),
  (req, res, next) => { tasks.getTask(Number(req.params.id)); next(); }, // refuse files for unknown tasks before writing them
  files.receiveUploads);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err instanceof MulterError ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.message });
});

// ---------- Live updates ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }) => sameOrigin(req) });
wss.on('error', () => {}); // it repeats the server's errors, which are reported below
const broadcast = (type) => (payload) => {
  const data = JSON.stringify({ type, payload });
  for (const c of wss.clients) if (c.readyState === 1) c.send(data);
};
for (const type of ['task', 'task_deleted', 'message', 'message_deleted', 'log_cleared', 'delta']) tasks.events.on(type, broadcast(type));
knowledge.events.on('knowledge', broadcast('knowledge'));

// ---------- Start and stop ----------
server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is in use. AI Kanban may already be running; set PORT to use another port.` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  markInterrupted();
  console.log(`AI Kanban is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    tasks.stopAll();
    knowledge.stopAll();
    process.exit(0);
  });
}
