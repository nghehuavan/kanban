// Message box: text, attachments and @ file suggestions
import { $, el, icon, api, autoGrow } from './ui.js';

const input = $('#msg-input');
let task = null;
let attachments = [];
let onSubmit = () => {};
let uploading = Promise.resolve();

export function setComposer(currentTask, { submit }) {
  if (currentTask?.id !== task?.id) clearComposer();
  task = currentTask;
  onSubmit = submit;
}
/** The text and files to send, once running uploads have finished */
export async function composerBody() {
  await uploading;
  return { content: input.value.trim(), attachments };
}
export function clearComposer() {
  input.value = ''; attachments = [];
  autoGrow(input); renderAttachments(); hideMention();
}

// ---- Attachments: pick, drop or paste ----
function uploadFiles(files) {
  if (files.length && task) uploading = Promise.all([uploading, upload(files)]).catch(() => {}); // api() shows the reason
}
async function upload(files) {
  const { id } = task;
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name || `paste-${Date.now()}.png`);
  const saved = await api('POST', `/api/tasks/${id}/uploads`, form);
  if (task?.id !== id) return; // another task was opened meanwhile
  attachments = [...attachments, ...saved];
  renderAttachments();
}
function renderAttachments() {
  $('#attach-list').replaceChildren(...attachments.map((a) => el('span', { class: 'tag is-medium' },
    a.isImage ? el('img', { src: a.url, alt: '' }) : icon('file'), a.name,
    el('button', { class: 'delete is-small', 'aria-label': `Remove ${a.name}`, onclick: () => { attachments = attachments.filter((x) => x !== a); renderAttachments(); } }))));
}
$('#file-input').onchange = (e) => { uploadFiles([...e.target.files]); e.target.value = ''; };
const panel = $('#task-panel');
const canDrop = (e) => e.dataTransfer.types.includes('Files') && !$('#composer').classList.contains('hidden');
let depth = 0;
const showOverlay = (on) => $('#drop-overlay').classList.toggle('hidden', !on);
panel.addEventListener('dragenter', (e) => { if (canDrop(e)) { depth++; showOverlay(true); } });
panel.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; showOverlay(false); } });
panel.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
panel.addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  depth = 0; showOverlay(false);
  if (canDrop(e)) uploadFiles([...e.dataTransfer.files]);
});
input.addEventListener('paste', (e) => {
  const files = [...e.clipboardData.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile());
  if (files.length) { e.preventDefault(); uploadFiles(files); }
});

// ---- File suggestions when typing @ ----
const M = { items: [], index: 0, start: -1, timer: null };
input.addEventListener('input', () => {
  autoGrow(input);
  clearTimeout(M.timer);
  const pos = input.selectionStart;
  const m = input.value.slice(0, pos).match(/(^|\s)@([\w./-]*)$/);
  if (!m) return hideMention();
  M.start = pos - m[2].length - 1;
  M.timer = setTimeout(async () => {
    M.items = await api('GET', `/api/projects/${task.project_id}/files?q=${encodeURIComponent(m[2])}`);
    M.index = 0; renderMention();
  }, 120);
});
function renderMention() {
  if (!M.items.length) return hideMention();
  const box = $('#mention-box');
  box.replaceChildren(...M.items.map((f, i) => el('div', { class: i === M.index ? 'active' : '', onmousedown: (e) => { e.preventDefault(); pickMention(i); } }, f)));
  box.classList.remove('hidden');
  box.children[M.index]?.scrollIntoView({ block: 'nearest' });
}
function hideMention() { M.items = []; $('#mention-box').classList.add('hidden'); }
function pickMention(i) {
  const insert = `@${M.items[i]} `;
  input.value = input.value.slice(0, M.start) + insert + input.value.slice(input.selectionStart);
  input.selectionStart = input.selectionEnd = M.start + insert.length;
  autoGrow(input); hideMention(); input.focus();
}
input.addEventListener('keydown', (e) => {
  const open = M.items.length > 0;
  const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (open && move) { e.preventDefault(); M.index = (M.index + move + M.items.length) % M.items.length; renderMention(); }
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (input.value.trim() || attachments.length) onSubmit(); }
  else if (open && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(M.index); }
  else if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMention(); }
});
input.addEventListener('blur', () => setTimeout(hideMention, 150));
