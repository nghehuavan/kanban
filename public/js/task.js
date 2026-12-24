// One task: a tab per step with the chat, the document versions and the log, the actions of the current step, and the message box
import { S, STEPS, STEP_NAMES, byId, stateOf, run, reply, stop, next, sendBack, runLabel, defaultReturn } from './store.js';
import { $, el, icon, api, autoGrow, md, withLoading, toast, askConfirm } from './ui.js';

let task = null; // full task from GET /api/tasks/:id
let viewed = 'plan'; // step shown in the dialog
let draft = null; // plan.md while it is being edited: { input, original, version }
let seq = 0;
const toggled = new Map(); // document id -> open or closed by the user
export const isTaskOpen = () => !!task;
export const openTaskId = () => task?.id ?? null;

/** step: the tab to show. Without it: the current step. */
export async function openTask(id, step) {
  if (!await leaveDraft()) return;
  const mine = ++seq;
  const loaded = await api('GET', `/api/tasks/${id}`);
  if (mine !== seq) return; // another task was opened meanwhile
  if (task?.id !== id) {
    clearComposer();
    toggled.clear();
  }
  task = loaded;
  viewed = step || homeStep();
  $('#task-number').textContent = `#${task.id}`;
  $('#task-title').value = task.title;
  $('#task-desc').value = task.description;
  $('#desc-box').open = !task.messages.length;
  $('#log-box').open = false;
  $('#task-panel').classList.remove('hidden');
  $('#task-dialog').focus();
  autoGrow($('#task-desc'));
  render();
}
/** Returns false when the user keeps editing the plan or the message */
export async function closeTask(force = false) {
  if (!force && !await leaveDraft()) return false;
  if (!force && hasMessage() && !await askConfirm('Discard the message you have not sent?', 'Discard')) return false;
  seq++;
  task = null;
  draft = null;
  shown = '';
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
  // Changed elsewhere, e.g. by a proposal of the assistant. What the user is typing stays.
  for (const [field, key] of [[$('#task-title'), 'title'], [$('#task-desc'), 'description']]) {
    if (field !== document.activeElement && field.value.trim() === task[key]) field.value = loaded[key];
  }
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
function editPlan(doc) {
  const input = el('textarea', { class: 'textarea doc-editor', 'aria-label': 'plan.md', oninput: () => autoGrow(input) });
  input.value = doc.content;
  draft = { input, original: doc.content, version: doc.version };
  toggled.delete(doc.id); // it is open while it is edited, and folds when a newer version comes
  render();
  autoGrow(input);
  input.focus({ preventScroll: true });
  input.setSelectionRange(0, 0);
  documentNode(doc)?.scrollIntoView({ block: 'start' });
}
function draftActions() {
  const save = el('button', { class: 'button is-small is-link', onclick: () => withLoading(save, async () => {
    const { input, version } = draft;
    const saved = await api('PUT', `/api/tasks/${task.id}/documents/plan.md`, { content: input.value, version });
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
  renderActions(); // first, because its height decides how far the log scrolls
  renderStep(task.steps.find((s) => s.step === viewed));
}
const latestOf = (step) => task.documents.findLast((d) => d.step === step);
const documentNode = (doc) => $(`#chat [data-document="${doc.id}"]`);
/** One version of a document, at the end of the message that brought it. The latest plan.md can be edited in place. */
function documentCard(doc) {
  const name = `${doc.step}.md`;
  const row = task.steps.find((s) => s.step === doc.step);
  const latest = latestOf(doc.step) === doc;
  const editing = latest && draft && doc.step === 'plan';
  const canEdit = latest && !draft && doc.step === 'plan' && task.step !== 'done' && !task.actions.stop;
  const tag = (text, cls = '') => el('span', { class: `tag ${cls}` }, text);
  const card = el('details', { class: `doc-card ${latest ? 'is-latest' : ''}`, 'data-document': doc.id },
    el('summary', {}, icon('file'), el('span', {}, `${name} v${doc.version}`),
      latest ? tag('Latest') : null,
      doc.verdict ? tag(doc.verdict === 'pass' ? 'Passed' : 'Failed', `is-${doc.verdict}`) : null,
      doc.author === 'user' ? el('span', { class: 'muted' }, 'Edited by you') : null,
      latest && row.stale ? el('span', { class: 'c-stale' }, 'Outdated') : null),
    el('div', { class: 'doc-tools' },
      canEdit ? el('button', { class: 'button is-small is-quiet', onclick: () => editPlan(doc) }, icon('edit'), el('span', {}, 'Edit')) : null,
      el('a', { class: 'button is-small is-quiet', href: `/api/tasks/${task.id}/documents/${name}?version=${doc.version}`, download: '' }, icon('download'), el('span', {}, 'Download'))),
    el('div', { class: 'doc-body' }, ...(editing
      ? [draft.input, el('p', { class: 'help' }, 'Saving adds a version. The next steps work from it, and later results that already exist become outdated.')]
      : [el('div', { class: 'md', html: md(doc.content) })])));
  card.open = editing || (toggled.get(doc.id) ?? latest);
  card.querySelector('summary').addEventListener('click', () => toggled.set(doc.id, !card.open)); // open changes after the click
  return card;
}
/** The plan is being edited in the chat, and a live update must not disturb that */
const isTyping = () => draft && $('#chat').contains(draft.input);
let shown = ''; // what the chat was last scrolled for
function renderStep(row) {
  const state = stateOf(row);
  const latest = latestOf(row.step);
  $('#step-meta').replaceChildren(
    el('span', { class: `state c-${state.key}` }, state.icon ? icon(state.icon) : null, state.label),
    ...(row.run_count ? [el('span', {}, row.agent_name), el('span', {}, `Runs: ${row.run_count}`)] : []),
    ...(latest ? [el('button', { class: 'link-button', title: 'Show it in the chat', onclick: () => {
      const card = documentNode(latest);
      if (!card) return;
      toggled.set(latest.id, true);
      card.open = true;
      card.scrollIntoView({ block: 'start' });
    } }, `Latest: ${row.step}.md v${latest.version}`)] : []));
  if (isTyping()) return;
  live = '';
  showMessages(task.messages.filter((m) => m.step === viewed));
  if (draft) return;
  const now = `${task.id} ${row.step} ${row.state} ${$('#chat').lastElementChild?.dataset.id}`;
  if (now === shown) return; // nothing new to read, e.g. after another agent was chosen
  shown = now;
  const body = $('#task-body');
  if (['running', 'waiting', 'error'].includes(row.state)) body.scrollTop = body.scrollHeight;
  else if ($('#chat').lastElementChild) $('#chat').lastElementChild.scrollIntoView({ block: 'start' }); // a document reads from its start
  else body.scrollTop = 0;
}
const mentions = (html) => html.replace(/(^|\s)@([\w./-]+)/g, '$1<span class="mention">@$2</span>');
/** What the agent thinks and does on the way. The chat has only the messages of the user, the replies of the agent, and problems. */
const isLog = (m) => m.role === 'tool' || (m.role === 'assistant' && !m.final);
function showMessages(messages) {
  $('#chat').replaceChildren(...messages.filter((m) => !isLog(m)).map(renderMessage));
  $('#log').replaceChildren(...messages.filter(isLog).map(renderLogEntry));
  showCounts();
}
function addMessage(m) {
  if (isLog(m)) $('#log').append(renderLogEntry(m));
  else $('#chat').append(renderMessage(m));
  showCounts();
}
const renderLogEntry = (m) => (m.role === 'tool' ? el('div', { class: 'log-tool' }, m.content) : el('div', { class: 'md', html: md(m.content) }));
let live = ''; // what the agent is writing now
/** Hide what is empty, and tell what the agent is doing while it runs */
function showCounts() {
  const entries = $('#log').children;
  const running = task.steps.find((s) => s.step === viewed).state === 'running';
  $('#log-box').classList.toggle('hidden', !entries.length);
  $('#log-count').textContent = entries.length || '';
  $('#live').classList.toggle('hidden', !running);
  if (!running) return;
  const last = entries[entries.length - 1];
  $('#live').replaceChildren(
    el('div', { class: 'msg-head' }, icon('loading', 'c-running'), el('b', {}, 'Agent')),
    live ? el('div', { class: 'md', html: md(live) }) : el('div', { class: 'live-action' }, last ? last.textContent.trim().slice(0, 200) : 'Working…'));
}
function renderMessage(m) {
  const node = el('div', { class: `msg ${m.role}`, 'data-id': m.id });
  const text = el('div', { class: m.role === 'assistant' ? 'md' : '' });
  if (m.role === 'assistant') text.innerHTML = md(m.content);
  else text.textContent = m.content;
  if (m.role === 'user') text.innerHTML = mentions(text.innerHTML);
  if (m.content) node.append(text);
  if (m.attachments.length) {
    node.append(el('div', { class: 'atts' }, m.attachments.map((a) => el('a', { href: a.url, target: '_blank', rel: 'noopener' }, a.isImage ? el('img', { src: a.url, alt: a.name }) : a.name))));
  }
  const doc = m.document_id && task.documents.find((d) => d.id === m.document_id);
  if (doc) {
    node.classList.add('has-document');
    node.append(documentCard(doc));
  }
  if (m.role === 'user' || m.role === 'assistant') {
    node.prepend(el('div', { class: 'msg-head' }, el('b', {}, m.role === 'user' ? 'You' : 'Agent'), new Date(`${m.created_at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })));
  }
  return node;
}
function renderActions() {
  const { actions: can } = task;
  const current = viewed === task.step || task.step === 'done';
  $('#composer').classList.toggle('hidden', !!draft || !current || can.stop); // text can also go with Run or Return
  $('#step-actions').replaceChildren(...(draft ? draftActions() : current ? stepActions(can) : [
    el('span', { class: 'muted' }, `This task is in ${STEP_NAMES[task.step]}.`), el('span', { class: 'spacer' }),
    el('button', { class: 'button is-small', onclick: () => view(task.step) }, `Go to ${STEP_NAMES[task.step]}`)]));
  $('#msg-input').placeholder = `${task.step === 'done' ? 'Why the task goes back' : task.state === 'waiting' ? 'Answer the agent'
    : can.reply ? 'Ask a question or request a change' : 'Optional instructions for this run'}… type @ to pick a file`;
  autoGrow($('#msg-input')); // it has no height while it is hidden
  $('#btn-send').classList.toggle('hidden', !can.reply && !can.run); // in Done, the text goes with Return
}
function stepActions(can) {
  const button = (label, name, cls, go, title) => {
    const b = el('button', { class: `button is-small ${cls}`, title, onclick: () => submit(b, go) }, icon(name), el('span', {}, label));
    return b;
  };
  const failed = task.state === 'done' && task.verdict === 'fail' && !task.stale;
  return [
    moveControl('Return', can.returnTo, defaultReturn(task), 'back', failed || task.step === 'done', (to) => (body) => sendBack(task, to, body), button),
    el('span', { class: 'spacer' }),
    can.run ? agentControl() : null,
    can.stop ? button('Stop', 'stop', 'is-danger is-outlined', () => stop(task)) : null,
    can.run ? button(runLabel(task), 'play', can.next || task.state === 'waiting' || failed ? '' : 'is-link', (body) => run(task, body), task.state === 'idle' ? 'Start the agent' : 'Starts a new session. The chat and the versions stay.') : null,
    moveControl('Move', can.moveTo, can.moveTo[0], 'next', !!can.next, (to) => () => next(task, to), button),
  ].filter(Boolean);
}
/** AI agent of the current step: the one of the project, or another one for this task only */
function agentControl() {
  const { id, step } = task;
  const usual = byId(S.agents, byId(S.projects, task.project_id)?.steps[step].agent_id);
  const select = el('select', { 'aria-label': `AI agent for ${STEP_NAMES[step]}`, onchange: () => {
    select.disabled = true; // the dialog is drawn again when the server confirms
    api('PUT', `/api/tasks/${id}/agent`, { step, agent_id: Number(select.value) || null }).catch(() => render());
  } }, el('option', { value: '' }, `${usual?.name ?? 'Project agent'} (project)`),
  S.agents.filter((b) => b.id !== usual?.id || b.id === task.agent_id).map((b) => el('option', { value: b.id, selected: b.id === task.agent_id }, b.name)));
  return el('div', { class: 'select is-small', title: 'AI agent for this step of this task' }, select);
}
/** "Return to Coding" or "Move to Review", with a choice when several columns are possible. go(to) gives the action, main: it is the one to suggest */
function moveControl(verb, targets, to, name, main, go, button) {
  if (!targets.length) return null;
  const label = () => `${verb} to ${STEP_NAMES[to]}`;
  let move;
  // Rebuilt for every choice, so the button always does what it says
  const draw = () => {
    const b = button(label(), name, main ? 'is-link' : '', go(to));
    move?.replaceWith(b);
    move = b;
  };
  draw();
  if (targets.length === 1) return move;
  const select = el('select', { 'aria-label': `Step to ${verb.toLowerCase()} to`, onchange: () => { to = select.value; draw(); } },
    targets.map((s) => el('option', { value: s, selected: s === to }, STEP_NAMES[s])));
  return el('div', { class: 'return-control' }, move, el('div', { class: 'select is-small' }, select));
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
    showSend();
  }
}
const hasMessage = () => !!(input.value.trim() || attachments.length);
const showSend = () => { $('#btn-send').disabled = busy || !hasMessage(); };
/** The send button and Ctrl/Cmd + Enter: continue the chat, or start the first run with the message */
function sendMessage() {
  const { reply: canReply, run: canRun } = task.actions;
  if (hasMessage() && (canReply || canRun)) submit($('#btn-send'), (body) => (canReply ? reply(task, body) : run(task, body)));
}

// ---------- Live updates ----------
export function onEvent(type, payload) {
  if (!task) return;
  if (type === 'task_deleted' ? payload.id !== task.id : (type === 'task' ? payload.id : payload.task_id) !== task.id) return;
  const body = $('#task-body');
  const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  if (type === 'task') refresh().catch(() => {});
  else if (type === 'task_deleted') closeTask(true);
  else if (type === 'message') {
    if (task.messages.some((m) => m.id === payload.id)) return;
    task.messages.push(payload);
    if (payload.step !== viewed) return;
    live = '';
    addMessage(payload);
  } else if (type === 'log_cleared') {
    task.messages = task.messages.filter((m) => m.step !== payload.step || m.role === 'user' || m.final);
    if (payload.step === viewed && !isTyping()) showMessages(task.messages.filter((m) => m.step === viewed));
  } else if (type === 'delta' && payload.step === viewed) {
    live = payload.text;
    showCounts();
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
  showSend();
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
$('#btn-send').onclick = sendMessage;
input.addEventListener('input', () => {
  autoGrow(input);
  showSend();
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
  autoGrow(input); showSend(); hideMention(); input.focus();
}
input.addEventListener('keydown', (e) => {
  const open = M.items.length > 0;
  const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (open && move) { e.preventDefault(); M.index = (M.index + move + M.items.length) % M.items.length; renderMention(); }
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sendMessage(); }
  else if (open && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(M.index); }
  else if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMention(); }
});
input.addEventListener('blur', () => setTimeout(hideMention, 150));
