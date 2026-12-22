// Folder browsing and file suggestions
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { httpError } from './errors.js';
import { isDirectory } from './catalog.js';

// @ suggestions skip heavy folders and sensitive files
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

// Windows has no single root folder, so the picker needs the list of drives
const listDrives = () => (process.platform === 'win32' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `${c}:\\`).filter(isDirectory) : []);
/** Subfolders of a folder, for the folder picker */
export function listFolders(target, showHidden) {
  const dir = path.resolve(target || os.homedir());
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    const reason = { ENOENT: 'Folder does not exist', ENOTDIR: 'This path is not a folder', EACCES: 'No permission to open this folder', EPERM: 'No permission to open this folder' }[e.code];
    throw httpError(400, reason ? `${reason}: ${dir}` : e.message);
  }
  const dirs = entries
    .filter((e) => showHidden || !e.name.startsWith('.'))
    .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDirectory(path.join(dir, e.name))))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const parent = path.dirname(dir);
  return { path: dir, parent: parent === dir ? null : parent, drives: listDrives(), dirs };
}
