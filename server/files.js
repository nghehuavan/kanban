// Files on disk: project folders, @ suggestions and uploads
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { UPLOAD_DIR, httpError } from './db.js';

export const isDirectory = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false; // missing, broken link or no access
  }
};

// ---------- Folder picker ----------
const LIST_ERRORS = { ENOENT: 'Folder does not exist', ENOTDIR: 'This path is not a folder', EACCES: 'No permission to open this folder', EPERM: 'No permission to open this folder' };
// Windows has no single root folder, so the picker needs the list of drives
const listDrives = () => (process.platform === 'win32' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `${c}:\\`).filter(isDirectory) : []);
export function listFolders(target, showHidden) {
  const dir = path.resolve(target || os.homedir());
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    throw httpError(400, LIST_ERRORS[e.code] ? `${LIST_ERRORS[e.code]}: ${dir}` : e.message);
  }
  const dirs = entries
    .filter((e) => showHidden || !e.name.startsWith('.'))
    .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDirectory(path.join(dir, e.name))))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const parent = path.dirname(dir);
  return { path: dir, parent: parent === dir ? null : parent, drives: listDrives(), dirs };
}

// ---------- @ suggestions: skip heavy folders and sensitive files ----------
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', '.nuxt', '.cache', '.idea', '.vscode', '__pycache__', '.venv', 'venv', 'coverage', 'storage', 'target']);
const SENSITIVE = /(^\.env)|(\.(pem|key|p12|pfx|jks|keystore|sqlite|sql|dump|bak|log)$)|(credentials|secret)/i;
const cache = new Map();

function listFiles(root) {
  const hit = cache.get(root);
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
  cache.set(root, { at: Date.now(), files });
  return files;
}
/** Up to 20 project files matching the query, best matches first */
export function suggestFiles(root, query) {
  const q = query.toLowerCase();
  const score = (file) => {
    const name = path.basename(file).toLowerCase();
    if (name.startsWith(q)) return 3;
    if (name.includes(q)) return 2;
    return file.toLowerCase().includes(q) ? 1 : 0;
  };
  return listFiles(root).map((f) => [score(f), f]).filter(([s]) => s)
    .sort((a, b) => b[0] - a[0] || a[1].length - b[1].length)
    .slice(0, 20).map(([, f]) => f);
}

// ---------- Uploads: one folder per task ----------
const originalName = (file) => Buffer.from(file.originalname, 'latin1').toString('utf8');
const uploadDir = (taskId) => path.join(UPLOAD_DIR, String(Number(taskId)));
export const receiveUploads = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = uploadDir(req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, `${randomUUID().slice(0, 8)}-${originalName(file).replace(/[^\w.-]+/g, '_').slice(-100)}`),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
}).array('files', 20);
export const describeUpload = (file) => ({
  name: originalName(file),
  path: file.path,
  url: `/uploads/${path.relative(UPLOAD_DIR, file.path).split(path.sep).map(encodeURIComponent).join('/')}`,
  isImage: file.mimetype.startsWith('image/'),
});
/** Runs in the background. The retries cover an agent that is still closing and holds a file open. */
export const removeUploads = (taskId) => fs.promises.rm(uploadDir(taskId), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  .catch((e) => console.error(`Could not delete the attachments of task ${taskId}: ${e.message}`));

// ---------- Step documents as files, for the agents that open them when they need them ----------
const documentDir = (taskId) => path.join(uploadDir(taskId), 'documents');
export const documentPath = (taskId, step, version = 'latest') => path.join(documentDir(taskId), `${step}.${version === 'latest' ? version : `v${version}`}.md`);
/** Write the folder again from the database, which stays the source. documents: [{ step, version, content }] with every version, in any order. */
export function writeDocuments(taskId, documents) {
  const latest = new Map();
  for (const d of documents) if (d.version > (latest.get(d.step)?.version ?? 0)) latest.set(d.step, d);
  try {
    fs.rmSync(documentDir(taskId), { recursive: true, force: true });
    if (documents.length) fs.mkdirSync(documentDir(taskId), { recursive: true });
    for (const d of documents) fs.writeFileSync(documentPath(taskId, d.step, d.version), d.content);
    for (const d of latest.values()) fs.writeFileSync(documentPath(taskId, d.step), d.content);
  } catch (e) {
    throw httpError(500, `Could not write the documents of this task: ${e.message}`);
  }
}

/** Only files inside the upload folder may be attached */
export const onlyUploads = (list) => (Array.isArray(list) ? list : [])
  .filter((a) => typeof a?.path === 'string' && path.resolve(a.path).startsWith(UPLOAD_DIR + path.sep));
