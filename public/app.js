// ================= Constants =================
// Thin-stroke SVG icons (24x24 grid)
const ICONS = {
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  robot: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/>',
  brain: '<path d="M12 5a3 3 0 0 0-5.8-1A3 3 0 0 0 4 9a3.5 3.5 0 0 0 .5 6A3.5 3.5 0 0 0 12 18zM12 5a3 3 0 0 1 5.8-1A3 3 0 0 1 20 9a3.5 3.5 0 0 1-.5 6A3.5 3.5 0 0 1 12 18zM12 5v13"/>',
  book: '<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14"/>',
  folder: '<path d="M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  file: '<path d="M14 3H6v18h12V7zM14 3v4h4"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  clip: '<path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14.5 7"/>',
  send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  loading: '<path d="M21 12a9 9 0 1 1-6-8.5"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 17h.01"/>',
  warning: '<path d="M12 4L2.5 20h19zM12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};
const COLUMNS = [
  { key: 'backlog', name: 'Queue', icon: 'inbox', color: '#9aa3b8' },
  { key: 'todo', name: 'To Do', icon: 'list', color: '#5b9dff' },
  { key: 'in_progress', name: 'In Progress', icon: 'play', color: '#ffb547' },
  { key: 'review', name: 'Review', icon: 'eye', color: '#b98aff' },
  { key: 'done', name: 'Done', icon: 'check', color: '#4fd18b' },
];
const AGENT_STATES = {
  idle: { label: 'Not started' },
  running: { icon: 'loading', label: 'Agent working' },
  waiting: { icon: 'question', label: 'Agent needs input' },
  done: { icon: 'check', label: 'Agent finished' },
  error: { icon: 'warning', label: 'Error' },
};
const AGENT_TYPES = { claude: 'Claude CLI', antigravity: 'Antigravity CLI', opencode: 'OpenCode CLI' };

// ================= State =================
const S = { agents: [], skills: [], brains: [], projects: [], projectId: null, tasks: new Map(), task: null, attachments: [], home: '' };
const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c);
  return e;
};
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const icon = (name, cls = '') => el('span', { class: `icon ${cls}`, html: svg(name) });
document.querySelectorAll('[data-icon]').forEach((n) => { n.innerHTML = svg(n.dataset.icon); });

// Form field using Bulma's field/label/control structure
let fieldSeq = 0;
function field(label, control, { required, extra } = {}) {
  control.id ||= `f-${++fieldSeq}`;
  const isSelect = control.tagName === 'SELECT';
  if (!isSelect) control.classList.add(control.tagName === 'TEXTAREA' ? 'textarea' : 'input');
  return el('div', { class: 'field' },
    el('label', { class: 'label', for: control.id }, label, required ? el('span', { class: 'required' }, ' *') : null),
    isSelect ? el('div', { class: 'select is-fullwidth' }, control) : control,
    extra);
}
function autoGrow(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + t.offsetHeight - t.clientHeight}px`; }
// Lock the button during API calls to prevent double submits
async function withLoading(btn, fn) {
  btn.classList.add('is-loading'); btn.disabled = true;
  try { return await fn(); } finally { btn.classList.remove('is-loading'); btn.disabled = false; }
}

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || res.statusText, 'is-danger'); throw new Error(data.error); }
  return data;
}
let toastTimer;
function toast(msg, cls = 'is-warning') {
  const t = $('#toast'); t.textContent = msg; t.className = `notification ${cls}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
}

// ================= WebSocket realtime =================
function connectWS() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = (e) => {
    const { type, payload } = JSON.parse(e.data);
    if (type === 'task') onTaskUpdate(payload);
    else if (type === 'task_deleted') { S.tasks.delete(payload.id); renderBoard(); if (S.task?.id === payload.id) closeTask(); }
    else if (type === 'task_reset' && S.task?.id === payload.id) { S.task.messages = []; $('#chat').innerHTML = ''; }
    else if (type === 'message' && S.task?.id === payload.task_id) {
      if (payload.role === 'assistant') clearStreaming();
      S.task.messages.push(payload); appendMessage(payload);
    } else if (type === 'delta' && S.task?.id === payload.task_id) showStreaming(payload.key, payload.text);
    else if (type === 'delta_clear' && S.task?.id === payload.task_id) clearStreaming();
  };
  ws.onclose = () => setTimeout(connectWS, 1500);
}
function onTaskUpdate(t) {
  if (t.project_id === S.projectId) { S.tasks.set(t.id, t); renderBoard(); }
  if (S.task?.id === t.id) { Object.assign(S.task, t); renderTaskMeta(); }
}

// ================= Projects =================
async function loadAll() {
  const meta = await api('GET', '/api/meta');
  S.home = meta.home; S.defaultProjectPrompt = meta.defaultProjectPrompt;
  [S.agents, S.skills, S.brains, S.projects] = await Promise.all([api('GET', '/api/agents'), api('GET', '/api/skills'), api('GET', '/api/brains'), api('GET', '/api/projects')]);
  renderProjects();
  const saved = Number(localStorage.getItem('projectId'));
  const p = S.projects.find((x) => x.id === saved) || S.projects[0];
  if (p) selectProject(p.id);
}
// The agent is optional. A brain is required to run, so "None" only shows while nothing is selected.
const toOptions = (items, selected, withNone) => [
  ...(withNone ? [el('option', { value: '' }, 'None')] : []),
  ...items.map((x) => el('option', { value: x.id, selected: x.id === selected }, x.name)),
];
const agentOptions = (selected) => toOptions(S.agents, selected, true);
const brainOptions = (selected) => toOptions(S.brains, selected, !S.brains.some((b) => b.id === selected));
const idOf = (select) => Number(select.value) || null;

// ---- Technologies of a project: one skill per slot ----
const ROLE_NAMES = { frontend: 'Front-End', backend: 'Back-End', mobile: 'Mobile' };
const KIND_NAMES = { language: 'Language', framework: 'Framework', database: 'Database', platform: 'Platform' };
const SLOTS = { frontend: ['framework'], backend: ['language', 'framework', 'database'], mobile: ['platform'] };
function skillPickers(selectedIds = []) {
  const chosen = (list) => list.find((x) => selectedIds.includes(x.id))?.id;
  const inSlot = (role, kind) => S.skills.filter((x) => x.role === role && x.kind === kind);
  const selects = [];
  const picker = (role, kind) => {
    const list = inSlot(role, kind);
    const select = el('select', {}, toOptions(list, chosen(list), true));
    selects.push(select);
    return select;
  };
  const frontend = picker('frontend', 'framework');
  const language = picker('backend', 'language');
  const framework = picker('backend', 'framework');
  const database = picker('backend', 'database');
  const mobile = picker('mobile', 'platform');
  // Only frameworks of the selected language are offered
  const fillFrameworks = (selected) => {
    const list = inSlot('backend', 'framework').filter((x) => x.parent_id === idOf(language));
    framework.replaceChildren(...toOptions(list, selected, true));
    framework.disabled = !list.length;
  };
  const group = (title, ...fields) => el('fieldset', { class: 'tech-group' }, el('legend', {}, title), el('div', { class: 'form-grid is-tech' }, fields));
  fillFrameworks(chosen(inSlot('backend', 'framework')));
  language.addEventListener('input', () => fillFrameworks());
  return {
    node: el('div', { class: 'tech' },
      el('div', { class: 'label' }, 'Technologies'),
      el('p', { class: 'help' }, 'Skills added for agents with the matching role. After a change, the next message in a task starts a new session.'),
      group('Front-End', field('Framework', frontend)),
      group('Back-End', field('Language', language), field('Framework', framework), field('Database', database)),
      group('Mobile', field('Platform', mobile))),
    ids: () => selects.map(idOf).filter(Boolean),
  };
}
function renderProjects() {
  const ul = $('#project-list'); ul.innerHTML = '';
  for (const p of S.projects) {
    ul.append(el('li', {},
      el('button', { class: p.id === S.projectId ? 'is-active' : '', title: p.path, onclick: () => selectProject(p.id) }, icon('folder'), el('span', {}, p.name))));
  }
}
async function selectProject(id) {
  S.projectId = id; localStorage.setItem('projectId', id);
  const p = S.projects.find((x) => x.id === id);
  renderProjects();
  $('#empty').classList.add('hidden'); $('#board').classList.remove('hidden'); $('#board-header').classList.remove('hidden');
  $('#project-name').textContent = p.name; $('#project-path').textContent = p.path;
  $('#project-agent').textContent = S.agents.find((a) => a.id === p.default_agent_id)?.name || 'None';
  $('#project-brain').textContent = S.brains.find((b) => b.id === p.default_brain_id)?.name || 'None';
  const tasks = await api('GET', `/api/projects/${id}/tasks`);
  S.tasks = new Map(tasks.map((t) => [t.id, t]));
  renderBoard();
}
// ---- Project settings: name, defaults for new tasks, prompt, removal ----
$('#btn-project-settings').onclick = () => {
  const project = S.projects.find((p) => p.id === S.projectId);
  const name = el('input', { value: project.name });
  const agent = el('select', {}, agentOptions(project.default_agent_id));
  const brain = el('select', {}, brainOptions(project.default_brain_id));
  const tech = skillPickers(project.skill_ids);
  const prompt = el('textarea', { rows: 12, placeholder: 'Rules every agent must follow in this project…' }, project.prompt);
  const nameField = requiredField('Project name', name, 'Name is required');
  const body = () => ({ name: name.value.trim(), default_agent_id: idOf(agent), default_brain_id: idOf(brain), prompt: prompt.value.trim(), skill_ids: tech.ids() });
  const initial = JSON.stringify(body());
  const reset = el('button', { class: 'button is-small', type: 'button', onclick: () => { prompt.value = S.defaultProjectPrompt; prompt.focus(); } }, 'Reset to default');
  const remove = el('button', { class: 'button is-quiet is-del', type: 'button', onclick: () => removeProject(project) }, icon('trash'), el('span', {}, 'Remove project'));
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'project-form' }, 'Save');
  const form = el('form', { id: 'project-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (save.disabled || !nameField.validate()) return;
    withLoading(save, async () => {
      Object.assign(project, await api('PUT', `/api/projects/${project.id}`, body()));
      if (form.isConnected) closeModal();
      await selectProject(S.projectId);
      toast('Project saved', 'is-success');
    });
  } },
    nameField.node,
    el('div', { class: 'form-grid' }, field('Default agent', agent), field('Default brain', brain)),
    tech.node,
    field('Project prompt', prompt, { extra: el('div', { class: 'prompt-foot' },
      el('p', { class: 'help' }, 'Sent with every message to any agent in this project, including ongoing conversations. Leave empty to send nothing.'), reset) }));
  openModal('Project settings', [form], [remove, el('span', { class: 'spacer' }), el('button', { class: 'button', type: 'button', 'data-close': 'modal' }, 'Cancel'), save],
    { guard: () => JSON.stringify(body()) !== initial });
  name.focus();
};
async function removeProject(project) {
  if (!await askConfirm(`Remove "${project.name}" and all its tasks from the board? The folder on disk is not deleted.`, 'Remove')) return;
  await api('DELETE', `/api/projects/${project.id}`);
  closeModal();
  S.projects = S.projects.filter((p) => p.id !== project.id); S.projectId = null;
  localStorage.removeItem('projectId');
  $('#board').classList.add('hidden'); $('#board-header').classList.add('hidden'); $('#empty').classList.remove('hidden');
  renderProjects();
}

// ================= Board + drag and drop =================
let dragId = null;
function renderBoard() {
  const board = $('#board'); board.innerHTML = '';
  for (const col of COLUMNS) {
    const tasks = [...S.tasks.values()].filter((t) => t.status === col.key).sort((a, b) => a.position - b.position || a.id - b.id);
    const cards = el('div', { class: 'cards' }, tasks.map(renderCard));
    const column = el('div', { class: 'kanban-col', 'data-status': col.key },
      el('div', { class: 'col-head' },
        icon(col.icon), col.name, el('span', { class: 'tag is-rounded' }, tasks.length),
        el('button', { class: 'button is-small is-quiet add', title: 'Add task', 'aria-label': `Add task to ${col.name}`, onclick: () => newTaskDialog(col.key) }, icon('plus'))),
      cards);
    column.style.setProperty('--col-color', col.color);
    column.addEventListener('dragover', (e) => { if (!dragId) return; e.preventDefault(); column.classList.add('drag-over'); placeMarker(cards, e.clientY); });
    column.addEventListener('dragleave', (e) => { if (!column.contains(e.relatedTarget)) { column.classList.remove('drag-over'); removeMarker(); } });
    column.addEventListener('drop', (e) => { e.preventDefault(); column.classList.remove('drag-over'); dropTask(col.key, cards, e.clientY); });
    board.append(column);
  }
}
function renderCard(t) {
  const st = AGENT_STATES[t.agent_state] || AGENT_STATES.idle;
  const card = el('div', { class: `card ${t.agent_state}`, draggable: 'true', tabindex: '0', 'data-id': t.id, onclick: () => openTask(t.id),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); openTask(t.id); } } },
    el('div', { class: 'card-line' }, el('span', { class: 'name' }, t.title),
      st.icon ? el('span', { title: st.label }, icon(st.icon, `c-${t.agent_state}`)) : null),
    el('div', { class: 'card-foot' },
      el('span', { class: 'tag' }, [t.agent_name, t.brain_name].filter(Boolean).join(' · ') || 'No brain'),
      el('span', { class: 'muted' }, '#' + t.id)));
  card.addEventListener('dragstart', (e) => { dragId = t.id; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); });
  card.addEventListener('dragend', () => { dragId = null; card.classList.remove('dragging'); removeMarker(); });
  return card;
}
function cardAfter(container, y) {
  return [...container.querySelectorAll('.card:not(.dragging)')].find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
}
function placeMarker(container, y) {
  removeMarker();
  const after = cardAfter(container, y);
  const m = el('div', { class: 'drop-marker', id: 'drop-marker' });
  after ? container.insertBefore(m, after) : container.append(m);
}
function removeMarker() { $('#drop-marker')?.remove(); }
async function dropTask(status, container, y) {
  removeMarker();
  const id = dragId; if (!id) return;
  const after = cardAfter(container, y);
  const siblings = [...container.querySelectorAll('.card:not(.dragging)')].map((c) => S.tasks.get(Number(c.dataset.id)));
  const idx = after ? siblings.findIndex((s) => s.id === Number(after.dataset.id)) : siblings.length;
  const prev = siblings[idx - 1]?.position, next = siblings[idx]?.position;
  const position = prev == null && next == null ? 1 : prev == null ? next - 1 : next == null ? prev + 1 : (prev + next) / 2;
  const t = S.tasks.get(id); Object.assign(t, { status, position }); renderBoard(); // optimistic
  await api('PUT', `/api/tasks/${id}`, { status, position });
}

function newTaskDialog(status) {
  const title = el('input', { placeholder: 'e.g. Add login feature' });
  const error = el('p', { class: 'help is-danger hidden' }, 'Title is required');
  const desc = el('textarea', { rows: 7, placeholder: 'Describe the requirements, scope and expected result…' });
  const project = S.projects.find((p) => p.id === S.projectId);
  const agent = el('select', {}, agentOptions(project.default_agent_id));
  const brain = el('select', {}, brainOptions(project.default_brain_id));
  const statusSel = el('select', {}, COLUMNS.map((c) => el('option', { value: c.key, selected: c.key === status }, c.name)));
  const submit = el('button', { class: 'button is-link', type: 'submit', form: 'task-form' }, 'Create task');
  const setError = (on) => { title.classList.toggle('is-danger', on); error.classList.toggle('hidden', !on); };
  title.oninput = () => setError(false);
  desc.oninput = () => autoGrow(desc);
  const form = el('form', { id: 'task-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    if (!title.value.trim()) { setError(true); title.focus(); return; }
    withLoading(submit, async () => {
      await api('POST', '/api/tasks', { project_id: S.projectId, title: title.value, description: desc.value, status: statusSel.value, agent_id: idOf(agent), brain_id: idOf(brain) });
      if (form.isConnected) closeModal();
    });
  } },
    field('Title', title, { required: true, extra: error }),
    field('Description', desc),
    el('div', { class: 'form-grid is-three' }, field('Status', statusSel), field('Agent', agent), field('Brain', brain)),
    el('div', { class: 'hint' }, icon('info'), 'Drag a task to "In Progress" to start its agent.'));
  desc.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
  openModal('New task', [form], [el('button', { class: 'button', type: 'button', 'data-close': 'modal' }, 'Cancel'), submit]);
  title.focus();
}

// ================= Task panel / conversation =================
async function openTask(id) {
  S.task = await api('GET', `/api/tasks/${id}`);
  S.attachments = []; renderAttachments();
  $('#task-panel').classList.remove('hidden');
  $('#task-title').value = S.task.title;
  $('#task-desc').value = S.task.description || '';
  $('#desc-box').open = !S.task.messages.length;
  autoGrow($('#task-desc')); autoGrow($('#msg-input'));
  renderTaskMeta();
  const chat = $('#chat'); chat.innerHTML = '';
  if (!S.task.messages.length) chat.append(el('div', { class: 'muted' }, 'No conversation yet. Send a message to start the agent.'));
  S.task.messages.forEach(appendMessage);
  $('#msg-input').focus();
}
function closeTask() { S.task = null; $('#task-panel').classList.add('hidden'); hideMention(); }
function renderTaskMeta() {
  const t = S.task;
  const ss = $('#task-status'); ss.innerHTML = '';
  ss.append(...COLUMNS.map((c) => el('option', { value: c.key, selected: c.key === t.status }, c.name)));
  const proj = S.projects.find((p) => p.id === t.project_id);
  $('#task-agent').replaceChildren(...agentOptions(t.agent_id));
  $('#task-brain').replaceChildren(...brainOptions(t.brain_id || proj?.default_brain_id));
  const st = AGENT_STATES[t.agent_state] || AGENT_STATES.idle;
  $('#task-state').replaceChildren(...(st.icon ? [icon(st.icon, `c-${t.agent_state}`)] : []), st.label);
  $('#btn-stop').classList.toggle('hidden', t.agent_state !== 'running');
  $('#btn-send').disabled = $('#btn-restart').disabled = t.agent_state === 'running';
}
$('#task-title').onchange = (e) => api('PUT', `/api/tasks/${S.task.id}`, { title: e.target.value });
$('#task-desc').onchange = (e) => api('PUT', `/api/tasks/${S.task.id}`, { description: e.target.value });
$('#task-desc').oninput = (e) => autoGrow(e.target);
$('#desc-box').ontoggle = () => autoGrow($('#task-desc'));
$('#task-status').onchange = (e) => api('PUT', `/api/tasks/${S.task.id}`, { status: e.target.value });
$('#task-agent').onchange = (e) => api('PUT', `/api/tasks/${S.task.id}`, { agent_id: idOf(e.target) });
$('#task-brain').onchange = (e) => api('PUT', `/api/tasks/${S.task.id}`, { brain_id: idOf(e.target) });
$('#btn-task-del').onclick = async () => { if (await askConfirm('Delete this task and its conversation?')) { await api('DELETE', `/api/tasks/${S.task.id}`); closeTask(); } };
$('#btn-stop').onclick = () => api('POST', `/api/tasks/${S.task.id}/stop`);

$('#btn-restart').onclick = async (e) => {
  const { id } = S.task;
  const btn = e.currentTarget;
  if (!await askConfirm('Start this task over? Its conversation will be deleted and the agent will run again from your first request.', 'Restart')) return;
  try { await withLoading(btn, () => api('POST', `/api/tasks/${id}/restart`)); } finally { if (S.task) renderTaskMeta(); }
};

// Minimal Markdown
function md(text) {
  const blocks = String(text).split(/```/);
  return blocks.map((b, i) => {
    if (i % 2) { const nl = b.indexOf('\n'); return `<pre><code>${esc(nl >= 0 ? b.slice(nl + 1) : b)}</code></pre>`; }
    return esc(b)
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|\s)@([\w./\-]+)/g, '$1<span class="mention">@$2</span>')
      .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  }).join('');
}
function appendMessage(m) {
  const chat = $('#chat');
  chat.querySelector(':scope > .muted')?.remove();
  const node = el('div', { class: `msg ${m.role}` });
  if (m.role === 'assistant') node.innerHTML = md(m.content);
  else if (m.role === 'user') node.innerHTML = esc(m.content).replace(/(^|\s)@([\w./\-]+)/g, '$1<span class="mention">@$2</span>');
  else node.textContent = m.content;
  if (m.attachments?.length) {
    node.append(el('div', { class: 'atts' }, m.attachments.map((a) => a.isImage
      ? el('a', { href: a.url, target: '_blank' }, el('img', { src: a.url, alt: a.name }))
      : el('a', { href: a.url, target: '_blank' }, a.name))));
  }
  if (m.role === 'user' || m.role === 'assistant') node.append(el('span', { class: 'time' }, new Date(m.created_at + 'Z').toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })));
  const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  const streaming = chat.querySelector('.streaming');
  streaming ? chat.insertBefore(node, streaming) : chat.append(node);
  if (atBottom) chat.scrollTop = chat.scrollHeight;
}
function showStreaming(key, text) {
  const chat = $('#chat');
  let node = chat.querySelector(`.streaming[data-key="${CSS.escape(key)}"]`);
  if (!node) { node = el('div', { class: 'msg assistant streaming', 'data-key': key }); chat.append(node); }
  node.innerHTML = md(text);
  chat.scrollTop = chat.scrollHeight;
}
function clearStreaming() { $('#chat').querySelectorAll('.streaming').forEach((n) => n.remove()); }

// ---- Send message ----
async function send() {
  const input = $('#msg-input');
  const content = input.value.trim();
  if (!content && !S.attachments.length) return;
  if (S.task.agent_state === 'running') return toast('The agent is running. Wait for it or press Stop.');
  await api('POST', `/api/tasks/${S.task.id}/messages`, { content, attachments: S.attachments });
  input.value = ''; autoGrow(input); S.attachments = []; renderAttachments();
}
$('#btn-send').onclick = send;

// ---- File attachments: pick / drop / paste ----
async function uploadFiles(files) {
  if (!files.length || !S.task) return;
  const fd = new FormData();
  for (const f of files) fd.append('files', f, f.name || `paste-${Date.now()}.png`);
  const res = await api('POST', `/api/tasks/${S.task.id}/uploads`, fd);
  S.attachments.push(...res); renderAttachments();
}
function renderAttachments() {
  const box = $('#attach-list'); box.innerHTML = '';
  S.attachments.forEach((a, i) => box.append(el('span', { class: 'tag is-medium' },
    a.isImage ? el('img', { src: a.url, alt: '' }) : icon('file'), a.name,
    el('button', { class: 'delete is-small', 'aria-label': `Remove ${a.name}`, onclick: () => { S.attachments.splice(i, 1); renderAttachments(); } }))));
}
$('#file-input').onchange = (e) => { uploadFiles([...e.target.files]); e.target.value = ''; };
const panel = $('#task-panel');
let dragDepth = 0;
panel.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; $('#drop-overlay').classList.remove('hidden'); } });
panel.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop-overlay').classList.add('hidden'); } });
panel.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
panel.addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault(); dragDepth = 0; $('#drop-overlay').classList.add('hidden');
  uploadFiles([...e.dataTransfer.files]);
});
$('#msg-input').addEventListener('paste', (e) => {
  const files = [...e.clipboardData.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile());
  if (files.length) { e.preventDefault(); uploadFiles(files); }
});

// ---- File suggestions when typing @ ----
const M = { items: [], index: 0, start: -1, timer: null };
const input = $('#msg-input');
input.addEventListener('input', () => {
  autoGrow(input);
  const pos = input.selectionStart;
  const m = input.value.slice(0, pos).match(/(^|\s)@([\w./\-]*)$/);
  if (!m) return hideMention();
  M.start = pos - m[2].length - 1;
  clearTimeout(M.timer);
  M.timer = setTimeout(async () => {
    M.items = await api('GET', `/api/projects/${S.task.project_id}/files?q=${encodeURIComponent(m[2])}`);
    M.index = 0; renderMention();
  }, 120);
});
function renderMention() {
  const box = $('#mention-box');
  if (!M.items.length) return hideMention();
  box.innerHTML = '';
  M.items.forEach((f, i) => box.append(el('div', { class: i === M.index ? 'active' : '', onmousedown: (e) => { e.preventDefault(); pickMention(i); } }, f)));
  box.classList.remove('hidden');
  box.children[M.index]?.scrollIntoView({ block: 'nearest' });
}
function hideMention() { M.items = []; $('#mention-box').classList.add('hidden'); }
function pickMention(i) {
  const f = M.items[i]; if (!f) return;
  const pos = input.selectionStart;
  const insert = '@' + f + ' ';
  input.value = input.value.slice(0, M.start) + insert + input.value.slice(pos);
  input.selectionStart = input.selectionEnd = M.start + insert.length;
  autoGrow(input); hideMention(); input.focus();
}
input.addEventListener('keydown', (e) => {
  const open = !$('#mention-box').classList.contains('hidden');
  if (open && e.key === 'ArrowDown') { e.preventDefault(); M.index = (M.index + 1) % M.items.length; renderMention(); }
  else if (open && e.key === 'ArrowUp') { e.preventDefault(); M.index = (M.index - 1 + M.items.length) % M.items.length; renderMention(); }
  else if (open && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(M.index); }
  else if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMention(); }
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
});
input.addEventListener('blur', () => setTimeout(hideMention, 150));

// ================= Modal =================
// guard: returns true when there are unsaved edits, so closing needs confirmation
let modalGuard = null;
function openModal(title, children, footer = [], { cls = '', guard = null } = {}) {
  modalGuard = guard;
  $('#modal-title').textContent = title;
  $('#modal-body').replaceChildren(...children);
  $('#modal-foot').replaceChildren(...footer);
  $('#modal').className = `modal is-active ${cls}`;
}
function closeModal() { $('#modal').classList.remove('is-active'); modalGuard = null; }
async function requestCloseModal() {
  if (modalGuard?.() && !await askConfirm('You have unsaved changes. Discard them?', 'Discard')) return;
  closeModal();
}

// Confirmation box replacing the browser's confirm()
let confirmDone = null;
function askConfirm(text, yes = 'Delete') {
  confirmDone?.(false);
  $('#confirm-text').textContent = text; $('#confirm-yes').textContent = yes;
  $('#confirm').classList.add('is-active');
  $('#confirm-yes').focus();
  return new Promise((resolve) => { confirmDone = resolve; });
}
function answerConfirm(ok) { $('#confirm').classList.remove('is-active'); confirmDone?.(ok); confirmDone = null; }

document.addEventListener('click', (e) => {
  const answer = e.target.closest('[data-confirm]');
  if (answer) return answerConfirm(answer.dataset.confirm === 'yes');
  const c = e.target.closest('[data-close]');
  if (c) c.dataset.close === 'modal' ? requestCloseModal() : closeTask();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (confirmDone) answerConfirm(false);
  else if (P.done) closePicker(null);
  else if ($('#modal').classList.contains('is-active')) requestCloseModal();
  else if (S.task) { document.activeElement?.blur(); closeTask(); } // blur first so pending edits are saved
});

// ---- Folder picker: resolves to the chosen path, or null when cancelled ----
const P = { done: null, current: null, seq: 0 };
async function browseFolder(dir) {
  const seq = ++P.seq;
  const hidden = $('#picker-hidden').checked ? '&hidden=1' : '';
  const r = await api('GET', `/api/fs/list?path=${encodeURIComponent(dir)}${hidden}`);
  if (seq !== P.seq) return; // a newer request or a closed picker wins
  P.current = r;
  $('#picker-path').textContent = r.path;
  $('#picker-up').disabled = !r.parent;
  $('#picker-ok').disabled = false;
  $('#picker-drive-box').classList.toggle('hidden', !r.drives.length);
  $('#picker-drive').replaceChildren(...r.drives.map((d) => el('option', { value: d, selected: r.path.toUpperCase().startsWith(d) }, d)));
  $('#picker-filter').value = '';
  renderFolders();
  $('#picker-list').scrollTop = 0;
}
function renderFolders() {
  const q = $('#picker-filter').value.trim().toLowerCase();
  const dirs = P.current.dirs.filter((d) => d.name.toLowerCase().includes(q));
  $('#picker-list').replaceChildren(...(dirs.length
    ? dirs.map((d) => el('button', { type: 'button', title: d.path, onclick: () => browseFolder(d.path) }, icon('folder'), el('span', {}, d.name)))
    : [el('p', { class: 'muted' }, q ? 'No matching folders' : 'No subfolders')]));
}
function chooseFolder(start) {
  P.current = null;
  $('#picker-ok').disabled = true;
  $('#picker-path').textContent = ''; $('#picker-list').replaceChildren(); $('#picker-filter').value = '';
  $('#picker').classList.add('is-active');
  $('#picker-filter').focus();
  browseFolder(start || S.home).catch(() => browseFolder(S.home)); // a mistyped path falls back to home
  return new Promise((resolve) => { P.done = resolve; });
}
function closePicker(result) {
  P.seq++;
  $('#picker').classList.remove('is-active');
  P.done?.(result); P.done = null;
}
$('#picker').addEventListener('click', (e) => {
  const action = e.target.closest('[data-picker]')?.dataset.picker;
  if (action) closePicker(action === 'ok' ? P.current.path : null);
});
$('#picker-home').onclick = () => browseFolder(S.home);
$('#picker-up').onclick = () => browseFolder(P.current.parent);
$('#picker-drive').onchange = (e) => browseFolder(e.target.value);
$('#picker-hidden').onchange = () => browseFolder(P.current?.path || S.home);
$('#picker-filter').oninput = () => { if (P.current) renderFolders(); };

// ---- Add project ----
$('#btn-add-project').onclick = () => {
  const name = el('input', { placeholder: 'Defaults to folder name' });
  const pathInput = el('input', { id: 'project-dir', class: 'input', placeholder: 'Full path of the folder' });
  pathInput.value = S.home;
  const agent = el('select', {}, agentOptions(S.agents[0]?.id));
  const brain = el('select', {}, brainOptions(S.brains[0]?.id));
  const tech = skillPickers();
  const choose = el('button', { class: 'button', type: 'button', onclick: async () => {
    const dir = await chooseFolder(pathInput.value.trim());
    if (dir) pathInput.value = dir;
    choose.focus();
  } }, 'Choose');
  const submit = el('button', { class: 'button is-link', onclick: () => withLoading(submit, async () => {
    const p = await api('POST', '/api/projects', { name: name.value, path: pathInput.value, default_agent_id: idOf(agent), default_brain_id: idOf(brain), skill_ids: tech.ids() });
    S.projects.push(p); closeModal(); selectProject(p.id);
  }) }, 'Add project');
  openModal('Add project', [el('div', { class: 'form-stack' },
    el('div', { class: 'field' },
      el('label', { class: 'label', for: 'project-dir' }, 'Project folder'),
      el('div', { class: 'path-row' }, pathInput,
        choose)),
    field('Project name', name),
    el('div', { class: 'form-grid' }, field('Default agent', agent), field('Default brain', brain)),
    tech.node)],
  [el('button', { class: 'button', 'data-close': 'modal' }, 'Cancel'), submit]);
};

// ---- Settings editor: item list on the left, form on the right ----
// cfg: { title, noun, key (list in S), url, blank(), form(item) -> { form, focus, label(), sub(), body(), validate(), shown? }, deleteNote?(item) }
// Items with is_default cannot be deleted; their button restores the original content instead.
function openEditor(cfg) {
  const noun = cfg.noun.toLowerCase();
  const list = el('div', { class: 'role-list' });
  const pane = el('div', { class: 'role-pane' });
  let entries = [];
  const addBtn = el('button', { class: 'button is-quiet', onclick: () => {
    const entry = createEntry(cfg.blank());
    entries.push(entry); select(entry); entry.node.scrollIntoView({ block: 'nearest' }); entry.view.focus.focus();
  } }, icon('plus'), el('span', {}, `Add ${noun}`));

  function createEntry(item) {
    const entry = { item, dirty: false, view: null };
    const name = el('span', { class: 'role-name' }), sub = el('span', { class: 'role-sub' });
    entry.node = el('button', { class: 'role-item', onclick: () => select(entry) }, name, sub);
    entry.refresh = () => {
      name.textContent = entry.view.label() || `New ${noun}`;
      sub.textContent = [entry.view.sub(), entry.dirty && 'Unsaved'].filter(Boolean).join(' · ');
      entry.node.classList.toggle('is-dirty', entry.dirty);
    };
    entry.save = el('button', { class: 'button is-link', onclick: () => saveEntry(entry) }, 'Save');
    entry.del = el('button', { class: 'button is-danger is-outlined foot-left', onclick: () => removeEntry(entry) });
    setItem(entry, item);
    list.insertBefore(entry.node, addBtn);
    return entry;
  }
  function setItem(entry, item) {
    entry.item = item; entry.dirty = false;
    entry.view = cfg.form(item);
    entry.view.form.addEventListener('input', () => { entry.dirty = true; entry.refresh(); });
    entry.view.form.addEventListener('submit', (e) => { e.preventDefault(); if (!entry.save.disabled) saveEntry(entry); });
    entry.del.textContent = item.is_default ? 'Reset to default' : item.id ? `Delete ${noun}` : 'Discard';
    entry.del.classList.toggle('is-danger', !item.is_default);
    entry.del.disabled = !!item.is_default && !item.is_edited;
    entry.refresh();
  }
  function select(entry) {
    entries.forEach((x) => x.node.classList.toggle('is-active', x === entry));
    pane.replaceChildren(entry ? entry.view.form : el('p', { class: 'empty' }, `No ${noun}s yet.`));
    pane.scrollTop = 0;
    const close = el('button', { class: 'button', 'data-close': 'modal' }, 'Close');
    $('#modal-foot').replaceChildren(...(entry ? [entry.del, close, entry.save] : [close]));
    entry?.view.shown?.();
  }
  async function saveEntry(entry) {
    if (!entry.view.validate()) return;
    await withLoading(entry.save, async () => {
      const { item } = entry;
      const saved = item.id ? await api('PUT', `${cfg.url}/${item.id}`, entry.view.body()) : await api('POST', cfg.url, entry.view.body());
      await applySaved(entry, saved, `${cfg.noun} saved`);
    });
  }
  async function applySaved(entry, saved, message) {
    const i = S[cfg.key].findIndex((x) => x.id === saved.id);
    i >= 0 ? (S[cfg.key][i] = saved) : S[cfg.key].push(saved);
    const active = entry.node.classList.contains('is-active');
    setItem(entry, saved);
    if (active) select(entry);
    toast(message, 'is-success');
    await refreshAgentViews();
  }
  async function removeEntry(entry) {
    const { item } = entry;
    if (item.is_default) {
      if (!await askConfirm(`Restore the original content of "${item.name}"? Your changes will be lost.`, 'Reset')) return;
      return applySaved(entry, await api('PUT', `${cfg.url}/${item.id}`, { reset: true }), `${cfg.noun} reset`);
    }
    if (item.id) {
      if (!await askConfirm([`Delete ${noun} "${item.name}"?`, cfg.deleteNote?.(item)].filter(Boolean).join(' '))) return;
      await api('DELETE', `${cfg.url}/${item.id}`);
      S[cfg.key] = S[cfg.key].filter((x) => x.id !== item.id);
      S.projects = await api('GET', '/api/projects'); // the server clears this default on affected projects
      await refreshAgentViews();
    }
    entry.node.remove();
    entries = entries.filter((x) => x !== entry);
    select(entries[0]);
  }

  list.append(addBtn);
  entries = S[cfg.key].map(createEntry);
  openModal(cfg.title, [list, pane], [], { cls: 'is-roles', guard: () => entries.some((x) => x.dirty) });
  select(entries[0]);
}
// Refresh dropdowns and card labels after settings change
async function refreshAgentViews() {
  if (S.projectId) await selectProject(S.projectId);
  if (!S.task) return;
  const t = S.tasks.get(S.task.id);
  if (t) Object.assign(S.task, t);
  renderTaskMeta();
}
// Required input with an inline error below it
function requiredField(label, input, message) {
  const error = el('p', { class: 'help is-danger hidden' }, message);
  const show = (on) => { input.classList.toggle('is-danger', on); error.classList.toggle('hidden', !on); };
  input.addEventListener('input', () => show(false));
  return {
    node: field(label, input, { required: true, extra: error }),
    validate: () => { const ok = !!input.value.trim(); show(!ok); if (!ok) input.focus(); return ok; },
  };
}
const submitOnEnter = () => el('button', { type: 'submit', hidden: true }); // lets Enter save the form

// ---- AI agents: role, prompt + base skills ----
$('#btn-agents').onclick = () => openEditor({
  title: 'AI Agents', noun: 'Agent', key: 'agents', url: '/api/agents',
  blank: () => ({ name: '', role: '', prompt: '', skills: '' }),
  form: agentForm,
});
function agentForm(a) {
  const name = el('input', { value: a.name, placeholder: 'e.g. QA Engineer' });
  const roles = Object.entries(ROLE_NAMES).map(([k, v]) => ({ key: k, name: v, box: el('input', { type: 'checkbox', checked: a.role.split(',').includes(k) }) }));
  const checked = () => roles.filter((r) => r.box.checked);
  const prompt = el('textarea', { rows: 7, placeholder: 'Who the agent is and how it should work…' }, a.prompt);
  const skills = el('textarea', { rows: 7, placeholder: 'Skills, rules and checklists the agent should apply…' }, a.skills);
  for (const t of [prompt, skills]) t.addEventListener('input', () => autoGrow(t));
  const nameField = requiredField('Name', name, 'Name is required');
  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      nameField.node,
      el('fieldset', { class: 'field roles' }, el('legend', { class: 'label' }, 'Role'),
        el('div', { class: 'role-checks' }, roles.map((r) => el('label', { class: 'checkbox' }, r.box, r.name))),
        el('p', { class: 'help' }, 'Decides which of the project\'s technology skills this agent receives. Select several for a full-stack agent, or none to send only the base skills.')),
      field('Prompt', prompt),
      field('Base skills', skills, { extra: el('p', { class: 'help' }, 'Prompt and skills are sent when a conversation starts. Changes do not affect ongoing conversations.') }),
      submitOnEnter()),
    focus: name,
    label: () => name.value.trim(),
    sub: () => checked().map((r) => r.name).join(' · '),
    body: () => ({ name: name.value, role: checked().map((r) => r.key).join(','), prompt: prompt.value, skills: skills.value }),
    validate: nameField.validate,
    shown: () => { autoGrow(prompt); autoGrow(skills); },
  };
}

// ---- Technology skills ----
$('#btn-skills').onclick = () => openEditor({
  title: 'Skills', noun: 'Skill', key: 'skills', url: '/api/skills',
  blank: () => ({ name: '', role: 'frontend', kind: 'framework', parent_id: null, content: '' }),
  form: skillForm,
  deleteNote: (skill) => {
    const names = S.projects.filter((p) => p.skill_ids.includes(skill.id)).map((p) => p.name);
    return names.length ? `It will be removed from: ${names.join(', ')}.` : '';
  },
});
function skillForm(k) {
  // Role, type and language are fixed once saved, so selections in projects stay valid
  const types = Object.entries(SLOTS).flatMap(([role, kinds]) => kinds.map((kind) => [`${role}/${kind}`, `${ROLE_NAMES[role]} · ${KIND_NAMES[kind]}`]));
  const type = el('select', { disabled: !!k.id }, types.map(([v, label]) => el('option', { value: v, selected: v === `${k.role}/${k.kind}` }, label)));
  const languages = S.skills.filter((x) => x.role === 'backend' && x.kind === 'language');
  const language = el('select', { disabled: !!k.id }, toOptions(languages, k.parent_id));
  const name = el('input', { value: k.name, placeholder: 'e.g. Svelte', readonly: !!k.is_default });
  const content = el('textarea', { rows: 14, placeholder: 'Rules the agent should follow for this technology…' }, k.content);
  content.addEventListener('input', () => autoGrow(content));
  const nameField = requiredField('Name', name, 'Name is required');
  const languageField = field('Language', language);
  const isFramework = () => type.value === 'backend/framework';
  const showLanguage = () => languageField.classList.toggle('hidden', !isFramework());
  type.addEventListener('input', showLanguage);
  showLanguage();
  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      nameField.node,
      el('div', { class: 'form-grid' }, field('Type', type), languageField),
      field('Content', content, { extra: el('p', { class: 'help' }, 'Sent when a conversation starts, if the project uses this skill. Changes do not affect ongoing conversations.') }),
      submitOnEnter()),
    focus: name,
    label: () => name.value.trim(),
    sub: () => [types.find(([v]) => v === type.value)[1], isFramework() && language.selectedOptions[0]?.textContent, k.is_edited && 'Edited'].filter(Boolean).join(' · '),
    body: () => {
      const [role, kind] = type.value.split('/');
      return { name: name.value, content: content.value, role, kind, parent_id: isFramework() ? idOf(language) : null };
    },
    validate: nameField.validate,
    shown: () => autoGrow(content),
  };
}

// ---- AI brains: CLI + model ----
const DEFAULT_COMMANDS = { claude: 'claude', antigravity: 'agy', opencode: 'opencode' };
const BRAIN_PREFIX = { claude: 'claude', antigravity: 'agy', opencode: 'opencode' };
const CUSTOM_MODEL = '__custom__';
const EFFORTS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high' };
// Antigravity lists one model per effort (gemini-x-low, gemini-x-high…). Show them as one model:
// variants maps effort -> full model id. Other models have no variants and use --effort.
function groupModels(type, models) {
  const groups = new Map();
  for (const m of models) {
    const [, base, effort] = (type === 'antigravity' && m.id.match(/^(.+)-(low|medium|high|xhigh)$/)) || [null, m.id, ''];
    if (!groups.has(base)) groups.set(base, { id: base, label: m.label.replace(/\s*\([^)]*\)$/, ''), variants: new Map() });
    groups.get(base).variants.set(effort, m.id);
  }
  return [...groups.values()].map((g) => (g.variants.size === 1 && g.variants.has('') ? { ...g, variants: null } : g));
}
const modelCache = {};
function loadModels(type) {
  modelCache[type] ||= api('GET', `/api/models/${type}`).catch(() => { delete modelCache[type]; return []; });
  return modelCache[type];
}
$('#btn-brains').onclick = () => openEditor({
  title: 'AI Brains', noun: 'Brain', key: 'brains', url: '/api/brains',
  blank: () => ({ name: '', type: 'claude', command: 'claude', model: 'opus', effort: '', extra_args: '', auto_approve: 0 }),
  form: brainForm,
});
function brainForm(b) {
  // OpenCode is only offered for brains that already use it
  const types = Object.entries(AGENT_TYPES).filter(([k]) => k !== 'opencode' || b.type === 'opencode');
  const type = el('select', {}, types.map(([k, v]) => el('option', { value: k, selected: k === b.type }, v)));
  const model = el('select');
  const effort = el('select');
  let groups = [];
  const custom = el('input', { class: 'input custom-model hidden', placeholder: 'Model name', 'aria-label': 'Custom model name' });
  const command = el('input', { value: b.command, placeholder: 'Command name or absolute path' });
  const extra = el('input', { value: b.extra_args || '', placeholder: 'Optional CLI flags' });
  const auto = el('input', { type: 'checkbox', class: 'switch', checked: !!b.auto_approve });
  const autoName = el('div', { class: 'auto-name' });
  const commandField = requiredField('Command', command, 'Command is required');
  const effortField = field('Effort', effort);

  const current = () => (model.value === CUSTOM_MODEL
    ? groupModels(type.value, [{ id: custom.value.trim(), label: '' }])[0]
    : groups.find((g) => g.id === model.value)) || { id: '', variants: null };
  const modelValue = () => { const m = current(); return m.variants ? m.variants.get(effort.value) : m.id; };
  const effortValue = () => (current().variants || type.value === 'opencode' ? '' : effort.value);
  // Keep the saved name (it may carry a numeric suffix) until CLI, model or effort changes
  const label = () => (b.id && type.value === b.type && modelValue() === (b.model || '') && effortValue() === (b.effort || '')
    ? b.name : [BRAIN_PREFIX[type.value], modelValue() || 'default', effortValue()].filter(Boolean).join('_'));
  const showName = () => { autoName.textContent = label(); };
  function fillEfforts(wanted) {
    const { variants } = current();
    const levels = ['', ...Object.keys(EFFORTS)].filter((k) => !variants || variants.has(k));
    effort.replaceChildren(...levels.map((k) => el('option', { value: k }, EFFORTS[k] || 'CLI default')));
    effort.value = [wanted, '', 'medium'].find((k) => levels.includes(k)) ?? levels[0];
    effortField.classList.toggle('hidden', type.value === 'opencode');
  }
  // value is the full model id; wantedEffort applies when the id itself carries no effort
  function fillModels(models, value, wantedEffort) {
    const known = [...models];
    if (value && !known.some((m) => m.id === value)) known.unshift({ id: value, label: value });
    groups = groupModels(type.value, known);
    model.replaceChildren(el('option', { value: '' }, 'CLI default'),
      ...groups.map((m) => el('option', { value: m.id, title: m.label }, m.id)),
      el('option', { value: CUSTOM_MODEL }, 'Custom…'));
    const [id, level] = groups.flatMap((g) => [...(g.variants || [['', g.id]])].map(([k, full]) => [g.id, k, full]))
      .find(([, , full]) => full === value) || ['', ''];
    model.value = id;
    fillEfforts(level || wantedEffort);
  }
  async function updateModels(value, wantedEffort) {
    const forType = type.value;
    fillModels([], value, wantedEffort);
    const models = await loadModels(forType);
    if (type.value !== forType) return; // CLI changed while loading
    if (model.value !== CUSTOM_MODEL) fillModels(models, modelValue(), effort.value);
    showName();
  }
  type.addEventListener('input', () => {
    if (!command.value || Object.values(DEFAULT_COMMANDS).includes(command.value)) command.value = DEFAULT_COMMANDS[type.value];
    custom.classList.add('hidden'); custom.value = '';
    const same = type.value === b.type;
    updateModels(same ? b.model || '' : '', same ? b.effort : '');
    showName();
  });
  model.addEventListener('input', () => {
    const on = model.value === CUSTOM_MODEL;
    custom.classList.toggle('hidden', !on);
    if (on) custom.focus();
    fillEfforts(effort.value);
    showName();
  });
  custom.addEventListener('input', () => { fillEfforts(effort.value); showName(); });
  effort.addEventListener('input', showName);
  fillModels([], b.model || '', b.effort); showName();
  let loaded = false;

  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      el('div', { class: 'form-grid is-three' }, field('CLI', type), field('Model', model, { extra: custom }), effortField),
      el('div', { class: 'field' }, el('div', { class: 'label' }, 'Name (automatic)'), autoName),
      el('div', { class: 'form-grid' }, commandField.node, field('Extra arguments', extra)),
      el('label', { class: 'switch-row' },
        el('span', {}, el('span', { class: 'switch-title' }, 'Auto-approve permissions'),
          el('span', { class: 'help' }, 'The CLI edits files and runs commands without asking. Enable only for projects you trust.')),
        auto),
      submitOnEnter()),
    focus: type,
    label,
    sub: () => AGENT_TYPES[type.value],
    body: () => ({ type: type.value, model: modelValue(), effort: effortValue(), command: command.value, extra_args: extra.value, auto_approve: auto.checked }),
    validate: () => {
      if (model.value === CUSTOM_MODEL && !custom.value.trim()) { custom.classList.add('is-danger'); custom.focus(); return false; }
      return commandField.validate();
    },
    shown: () => { if (!loaded) { loaded = true; updateModels(model.value === CUSTOM_MODEL ? '' : modelValue(), effort.value); } },
  };
}

connectWS();
loadAll();
