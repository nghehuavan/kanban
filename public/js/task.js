// One task: a tab per step with its document and run log, the actions of the current step, and the message box
import { S, STEPS, STEP_NAMES, byId, stateOf, run, reply, stop, next, sendBack, runLabel, nextLabel, defaultReturn } from './store.js';
import { $, el, icon, api, autoGrow, md, withLoading, toast, askConfirm } from './ui.js';

let task = null; // full task from GET /api/tasks/:id
let viewed = 'plan'; // step shown in the panel
let draft = null; // plan.md while it is being edited: { input, original, runCount }
let seq = 0;
export const isTaskOpen = () => !!task;

export async function openTask(id) {
  if (!await leaveDraft()) return;
  const mine = ++seq;
  const loaded = await api('GET', `/api/tasks/${id}`);
  if (mine !== seq) return; // another task was opened meanwhile
  if (task?.id !== id) clearComposer();
  task = loaded;
  viewed = homeStep();
  $('#task-title').value = task.title;
  $('#task-desc').value = task.description;
  $('#desc-box').open = !task.messages.length;
  $('#task-panel').classList.remove('hidden');
  autoGrow($('#task-desc'));
  render();
}
/** Returns false when the user keeps editing the plan */
export async function closeTask(force = false) {
  if (!force && !await leaveDraft()) return false;
  seq++;
  task = null;
  draft = null;
  clearComposer();
  $('#task-panel').classList.add('hidden');
  return true;
}
/** Load the task again after its state changed. The view follows the task to its new step. */
async function refresh() {
  const mine = ++seq;
  const loaded = await api('GET', `/api/tasks/${task.id}`);
  if (mine !== seq) return;
  const moved = loaded.step !== task.step;
  task = loaded;
  if (moved && !draft) viewed = homeStep();
  render();
}
/** The step to show first */
const homeStep = () => (task.step === 'done' ? 'test' : task.step);
async function view(step) {
  if (!await leaveDraft()) return;
  viewed = step;
  render();
}

// ---------- Editing plan.md ----------
/** Drop the draft, asking first when it has changes */
async function leaveDraft() {
  if (draft && draft.input.value.trim() !== draft.original && !await askConfirm('Discard your changes to plan.md?', 'Discard')) return false;
  draft = null;
  return true;
}
function editPlan(row) {
  const input = el('textarea', { class: 'textarea doc-editor', 'aria-label': 'plan.md', oninput: () => autoGrow(input) });
  input.value = row.result;
  draft = { input, original: row.result, runCount: row.run_count };
  render();
  input.focus({ preventScroll: true });
  input.setSelectionRange(0, 0);
}
function draftActions() {
  const save = el('button', { class: 'button is-small is-link', onclick: () => withLoading(save, async () => {
    const { input, runCount } = draft;
    const saved = await api('PUT', `/api/tasks/${task.id}/documents/plan.md`, { content: input.value, run_count: runCount });
    draft = null;
    if (task?.id !== saved.id) return;
    seq++; // this answer is newer than a refresh on its way
    task = saved;
    render();
    toast('plan.md saved', 'is-success');
  }).catch(() => {}) }, icon('check'), el('span', {}, 'Save plan.md')); // api() already showed the reason
  return [el('span', { class: 'spacer' }), el('button', { class: 'button is-small', onclick: () => view('plan') }, 'Cancel'), save];
}

// ---------- Rendering ----------
function render() {
  $('#step-tabs').replaceChildren(...task.steps.map((s) => {
    const state = stateOf(s);
    return el('button', { role: 'tab', class: `step-tab ${s.step === viewed ? 'is-active' : ''} ${s.step === task.step ? 'is-current' : ''}`, 'aria-selected': String(s.step === viewed), title: `${STEP_NAMES[s.step]}: ${state.label}`,
      onclick: () => view(s.step) }, STEP_NAMES[s.step], state.icon ? icon(state.icon, `c-${state.key}`) : null);
  }));
  renderStep(task.steps.find((s) => s.step === viewed));
  renderActions();
}
/** The Markdown document of a step, or the editor of plan.md */
function renderDocument(row) {
  const box = $('#step-result');
  box.classList.toggle('hidden', !row.result);
  if (!row.result || (draft && box.contains(draft.input))) return; // a live update must not disturb typing
  const name = `${row.step}.md`;
  const note = row.state !== 'done' ? 'From the last complete run' : row.stale ? 'Outdated, run again' : '';
  const canEdit = row.step === 'plan' && task.step !== 'done' && !task.actions.stop;
  box.replaceChildren(
    el('div', { class: 'result-head' }, icon('file'), name,
      row.verdict ? el('span', { class: `tag is-${row.verdict}` }, row.verdict === 'pass' ? 'Passed' : 'Failed') : null,
      note && !draft ? el('span', { class: 'c-stale' }, note) : null,
      el('span', { class: 'spacer' }),
      ...(draft ? [] : [
        canEdit ? el('button', { class: 'button is-small is-quiet', onclick: () => editPlan(row) }, icon('edit'), el('span', {}, 'Edit')) : null,
        el('a', { class: 'button is-small is-quiet', href: `/api/tasks/${task.id}/documents/${name}`, download: '', title: `Download ${name}`, 'aria-label': `Download ${name}` }, icon('download')),
      ])),
    draft ? draft.input : el('div', { class: 'md', html: md(row.result) }),
    draft ? el('p', { class: 'help' }, 'The next steps work from this version. Later results that already exist become outdated.') : '');
  if (draft) autoGrow(draft.input);
}
function renderStep(row) {
  const state = stateOf(row);
  $('#step-meta').replaceChildren(
    el('span', { class: `state c-${state.key}` }, state.icon ? icon(state.icon) : null, state.label),
    ...(row.run_count ? [el('span', {}, row.agent_name), el('span', {}, `Runs: ${row.run_count}`)] : []));
  renderDocument(row);
  const messages = task.messages.filter((m) => m.step === viewed);
  // A finished step can still carry a warning, e.g. a refused command
  const notes = row.state === 'done' ? messages.filter((m) => m.role === 'system') : [];
  $('#step-notes').replaceChildren(...notes.map((m) => el('p', {}, m.content)));
  // The log opens by itself when there is no result to read yet, or something needs attention
  $('#log-box').open = !row.result || row.state !== 'done' || !!row.stale;
  $('#log-box').classList.toggle('hidden', !messages.length && row.state !== 'running');
  $('#log').replaceChildren(...messages.map(renderMessage));
  if (draft) return;
  const body = $('#task-body');
  body.scrollTop = ['running', 'waiting', 'error'].includes(row.state) ? body.scrollHeight : 0;
}
const mentions = (html) => html.replace(/(^|\s)@([\w./-]+)/g, '$1<span class="mention">@$2</span>');
function renderMessage(m) {
  const node = el('div', { class: `msg ${m.role}`, 'data-id': m.id });
  const text = el('div');
  if (m.role === 'assistant') text.innerHTML = md(m.content);
  else text.textContent = m.content;
  if (m.role === 'user') text.innerHTML = mentions(text.innerHTML);
  node.append(text);
  if (m.attachments.length) {
    node.append(el('div', { class: 'atts' }, m.attachments.map((a) => el('a', { href: a.url, target: '_blank', rel: 'noopener' }, a.isImage ? el('img', { src: a.url, alt: a.name }) : a.name))));
  }
  if (m.role === 'user' || m.role === 'assistant') {
    node.append(el('div', { class: 'time' }, new Date(`${m.created_at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }),
      m.role === 'user' ? el('button', { class: 'link-button', title: 'Stop sending this message to the agents', onclick: () => api('DELETE', `/api/tasks/${m.task_id}/messages/${m.id}`).catch(() => {}) }, 'Remove') : null));
  }
  return node;
}
function renderActions() {
  const { actions: can } = task;
  const current = viewed === task.step || task.step === 'done';
  $('#composer').classList.toggle('hidden', !!draft || !current || can.stop); // text can go with Run, Reply or Return
  $('#step-actions').replaceChildren(...(draft ? draftActions() : current ? stepActions(can) : [
    el('span', { class: 'muted' }, `This task is in ${STEP_NAMES[task.step]}.`), el('span', { class: 'spacer' }),
    el('button', { class: 'button is-small', onclick: () => view(task.step) }, `Go to ${STEP_NAMES[task.step]}`)]));
  $('#msg-input').placeholder = `${can.reply ? 'Answer the agent' : task.step === 'done' ? 'Why the task goes back'
    : task.state === 'idle' ? 'Optional instructions for this run' : 'Feedback for the next run'}… type @ to pick a file`;
}
function stepActions(can) {
  const button = (label, name, cls, go) => {
    const b = el('button', { class: `button is-small ${cls}`, onclick: () => submit(b, go) }, icon(name), el('span', {}, label));
    return b;
  };
  const failed = task.state === 'done' && task.verdict === 'fail' && !task.stale;
  return [
    can.returnTo.length ? returnControl(failed || task.step === 'done', button) : null,
    el('span', { class: 'spacer' }),
    can.run ? agentControl() : null,
    can.stop ? button('Stop', 'stop', 'is-danger is-outlined', () => stop(task)) : null,
    can.run ? button(runLabel(task), 'play', can.next || can.reply || failed ? '' : 'is-link', (body) => run(task, body)) : null,
    can.reply ? button('Reply', 'send', 'is-link', (body) => reply(task, body)) : null,
    can.next ? button(nextLabel(task), 'next', 'is-link', () => next(task)) : null,
  ].filter(Boolean);
}
/** AI agent of the current step: the one of the project, or another one for this task only */
function agentControl() {
  const { id, step } = task;
  const usual = byId(S.agents, byId(S.projects, task.project_id)?.steps[step].agent_id);
  const select = el('select', { 'aria-label': `AI agent for ${STEP_NAMES[step]}`, onchange: () => {
    select.disabled = true; // the panel is drawn again when the server confirms
    api('PUT', `/api/tasks/${id}/agent`, { step, agent_id: Number(select.value) || null }).catch(() => render());
  } }, el('option', { value: '' }, `${usual?.name ?? 'Project agent'} (project)`),
  S.agents.filter((b) => b.id !== usual?.id || b.id === task.agent_id).map((b) => el('option', { value: b.id, selected: b.id === task.agent_id }, b.name)));
  return el('div', { class: 'select is-small', title: 'AI agent for this step of this task' }, select);
}
/** "Return to Coding", with a choice when several earlier steps are possible */
function returnControl(main, button) {
  const { returnTo } = task.actions;
  let to = defaultReturn(task);
  const back = button(`Return to ${STEP_NAMES[to]}`, 'back', main ? 'is-link' : '', (body) => sendBack(task, to, body));
  if (returnTo.length === 1) return back;
  const select = el('select', { 'aria-label': 'Step to return to', onchange: () => {
    to = select.value;
    back.lastChild.textContent = `Return to ${STEP_NAMES[to]}`;
  } }, STEPS.filter((s) => returnTo.includes(s)).map((s) => el('option', { value: s, selected: s === to }, STEP_NAMES[s])));
  return el('div', { class: 'return-control' }, back, el('div', { class: 'select is-small' }, select));
}
/** Send an action. Those that take the message box use its text and files, and clear it when they succeed. */
let busy = false;
async function submit(button, go) {
  if (busy) return;
  busy = true;
  const takesMessage = go.length > 0; // Stop and Move do not, so they do not wait for uploads
  try {
    const send = async () => go(...(takesMessage ? [await composerBody()] : []));
    const sent = await (button ? withLoading(button, send) : send());
    if (sent && takesMessage) clearComposer();
  } catch { /* api() already showed the reason */ } finally {
    busy = false;
  }
}
/** Ctrl/Cmd + Enter: answer when asked, otherwise run */
function submitDefault() {
  const { reply: canReply, run: canRun } = task.actions;
  if (canReply || canRun) submit(null, (body) => (canReply ? reply(task, body) : run(task, body)));
}

// ---------- Live updates ----------
export function onEvent(type, payload) {
  if (!task) return;
  if (type === 'task_deleted' ? payload.id !== task.id : (type === 'task' ? payload.id : payload.task_id) !== task.id) return;
  const log = $('#log');
  const body = $('#task-body');
  const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  if (type === 'task') refresh().catch(() => {});
  else if (type === 'task_deleted') closeTask(true);
  else if (type === 'message') {
    if (task.messages.some((m) => m.id === payload.id)) return;
    task.messages.push(payload);
    if (payload.step !== viewed) return;
    if (payload.role === 'assistant') log.querySelectorAll('.streaming').forEach((n) => n.remove());
    $('#log-box').classList.remove('hidden');
    log.append(renderMessage(payload));
  } else if (type === 'message_deleted') {
    task.messages = task.messages.filter((m) => m.id !== payload.id);
    log.querySelector(`[data-id="${payload.id}"]`)?.remove();
  } else if (type === 'log_cleared') {
    task.messages = task.messages.filter((m) => m.step !== payload.step || m.role === 'user');
    if (payload.step === viewed) log.replaceChildren(...task.messages.filter((m) => m.step === viewed).map(renderMessage));
  } else if (type === 'delta' && payload.step === viewed) {
    let node = log.querySelector(`.streaming[data-key="${CSS.escape(payload.key)}"]`);
    if (!node) { node = el('div', { class: 'msg assistant streaming', 'data-key': payload.key }); log.append(node); }
    node.innerHTML = md(payload.text);
  }
  if (follow && !draft) body.scrollTop = body.scrollHeight;
}
/** After a lost connection, or when settings changed */
export const syncTask = () => (task ? refresh().catch(() => {}) : undefined);

// ---------- Title, description, delete ----------
const save = (body) => api('PUT', `/api/tasks/${task.id}`, body).catch(() => {});
$('#task-title').onchange = (e) => { if (e.target.value.trim()) save({ title: e.target.value }); else e.target.value = task.title; };
$('#task-desc').onchange = (e) => save({ description: e.target.value });
$('#task-desc').oninput = (e) => autoGrow(e.target);
$('#desc-box').ontoggle = () => autoGrow($('#task-desc'));
$('#btn-task-del').onclick = async () => {
  const { id } = task;
  if (await askConfirm('Delete this task, its results, messages and attachments?')) await api('DELETE', `/api/tasks/${id}`).catch(() => {});
};

// ---------- Message box: text, attachments and @ file suggestions ----------
const input = $('#msg-input');
let attachments = [];
let uploading = Promise.resolve();

/** The text and files to send, once running uploads have finished */
async function composerBody() {
  await uploading;
  return { content: input.value.trim(), attachments };
}
function clearComposer() {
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
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (input.value.trim() || attachments.length) submitDefault(); }
  else if (open && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(M.index); }
  else if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMention(); }
});
input.addEventListener('blur', () => setTimeout(hideMention, 150));
