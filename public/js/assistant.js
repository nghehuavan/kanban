// The assistant: a chat about the board, in a dialog above it and above the task
import { S, STEP_NAMES, byId, currentProject, reload } from './store.js';
import { $, el, icon, api, askConfirm, autoGrow, md, taskLinks, withLoading } from './ui.js';
import { openAssistantSettings, selectProject } from './projects.js';
import { isTaskOpen, openTask, openTaskId } from './task.js';

const panel = $('#assistant'), box = $('#assistant-chat'), input = $('#assistant-input'), history = $('#assistant-history');
let chats = []; // of the open project, newest first
let chat = null; // the chat on screen, null: a new one
let running = null; // id of the chat the assistant is working in, whichever is on screen
let live = { activity: '', text: '' }; // what it is doing now
let seq = 0;

export const isAssistantOpen = () => !panel.classList.contains('hidden');

// ---------- Open and close ----------
/** One button beside Research, and one in the task, which covers the first */
const toggles = document.querySelectorAll('.assistant-toggle');
function show(open) {
  panel.classList.toggle('hidden', !open);
  $('#assistant-backdrop').classList.toggle('hidden', !open);
  for (const b of toggles) {
    b.classList.remove('has-news');
    b.setAttribute('aria-expanded', String(open));
  }
}
export function closeAssistant() {
  show(false);
  toggles[isTaskOpen() ? 1 : 0].focus();
}
for (const b of toggles) {
  b.onclick = () => {
    if (isAssistantOpen()) return closeAssistant();
    show(true);
    render();
    input.focus();
  };
}
$('#assistant-close').onclick = closeAssistant;
$('#assistant-backdrop').onclick = closeAssistant;
$('#assistant-settings').onclick = () => openAssistantSettings(currentProject());
$('#assistant-new').onclick = () => { openChat(null); input.focus(); };

// ---------- Loading ----------
/** Load the chats of the open project and show one. Without an id: the chat that is running, or the newest one. null: a new chat. */
async function load(id) {
  const mine = ++seq;
  const project = currentProject();
  if (!project) { chats = []; chat = null; running = null; return; }
  const list = await api('GET', `/api/projects/${project.id}/assistant`);
  if (mine !== seq) return;
  chats = list.chats;
  running = list.running?.chat_id ?? null;
  live = { activity: list.running?.activity ?? '', text: '' };
  await openChat(id !== undefined ? id : running ?? chats[0]?.id ?? null);
}
/** A chat that was started elsewhere, by a tool outside the app or on another page. The one on screen stays. */
async function refreshHistory(projectId) {
  const list = await api('GET', `/api/projects/${projectId}/assistant`);
  if (projectId !== S.projectId) return;
  chats = list.chats;
  renderHistory();
}
async function openChat(id) {
  const mine = ++seq;
  const loaded = id ? await api('GET', `/api/assistant/chats/${id}`) : null;
  if (mine !== seq) return; // another chat or project was opened meanwhile
  chat = loaded;
  render();
}
async function deleteChat(button, { id, title }) {
  if (!await askConfirm(`Delete the chat "${title}"?\n\nIts messages and proposals are deleted too. Tasks and settings stay as they are. This cannot be undone.`, 'Delete chat')) return;
  await withLoading(button, () => api('DELETE', `/api/assistant/chats/${id}`)).then(() => forgetChat(id)).catch(() => {}); // api() already showed the reason
  input.focus();
}
/** A chat was deleted here or on another page. When it was on screen, the newest one takes its place. */
function forgetChat(id) {
  if (!chats.some((c) => c.id === id)) return;
  chats = chats.filter((c) => c.id !== id);
  if (chat?.id !== id) return renderHistory();
  chat = null;
  render();
  load().catch(() => {});
}
let shownProject = null;
document.addEventListener('project-changed', () => {
  if (shownProject === S.projectId) return renderHead(); // only its settings changed
  shownProject = S.projectId;
  chat = null;
  chats = [];
  running = null;
  if (isAssistantOpen() && !currentProject()) show(false);
  else show(isAssistantOpen());
  render();
  load().catch(() => {}); // api() already showed the reason
});
document.addEventListener('settings-changed', () => renderHead());
/** After a lost connection */
export const syncAssistant = () => load(chat?.id ?? null).catch(() => {});

// ---------- Rendering ----------
function render() {
  renderHead();
  box.replaceChildren(...(chat?.messages.length ? chat.messages.map(renderMessage)
    : [el('p', { class: 'muted' }, 'Ask about the tasks, documents and settings of your projects, or say what should be done next. Nothing changes and no agent runs before you approve it.')]));
  renderLive();
  toEnd();
}
function renderHead() {
  const project = currentProject();
  if (!project) return;
  $('#assistant-info').textContent = [project.name, byId(S.agents, project.assistant.agent_id)?.name].filter(Boolean).join(' · ');
  renderHistory();
}
/** The column on the left: every chat of the project, newest first */
function renderHistory() {
  $('#assistant-new').classList.toggle('is-active', !chat);
  history.replaceChildren(...chats.map((c) => {
    const active = c.id === chat?.id;
    const isBusy = c.id === running;
    const remove = el('button', { class: 'button is-small is-quiet is-del', type: 'button', disabled: isBusy, title: isBusy ? 'Stop the assistant first' : 'Delete this chat', 'aria-label': `Delete the chat ${c.title}`, onclick: () => deleteChat(remove, c) }, icon('trash'));
    return el('div', { class: `chat-row ${active ? 'is-active' : ''}` },
      el('button', { class: 'chat-open', type: 'button', title: c.title, 'aria-current': active ? 'true' : 'false', onclick: () => openChat(c.id).then(() => input.focus()).catch(() => {}) },
        el('span', { class: 'chat-name' }, c.title),
        el('span', { class: 'role-sub' }, isBusy ? 'Answering…' : new Date(`${c.created_at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))),
      remove);
  }));
}
function renderMessage(m) {
  if (m.role === 'proposal') return renderProposal(m);
  const node = el('div', { class: `msg ${m.role}`, 'data-id': m.id });
  if (m.role === 'assistant') node.append(el('div', { class: 'md', html: taskLinks(md(m.content)) }));
  else node.textContent = m.content;
  return node;
}
// ---------- Proposals ----------
const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const SETTINGS = ['update_project', 'update_step', 'update_knowledge'];
function renderProposal(m) {
  const pending = m.state === 'pending';
  const [{ type }] = m.changes;
  const boxes = m.changes.map((c) => el('input', { type: 'checkbox', checked: true, 'aria-label': c.label, onchange: () => showCount() }));
  const several = m.changes.length > 1;
  const lines = m.changes.map((c, i) => el('div', { class: 'change' },
    el('div', { class: 'change-head' }, pending && several ? boxes[i] : null, el('span', {}, c.label, c.task_id ? el('span', { class: 'muted' }, ` #${c.task_id}`) : null), pending ? null : changeState(m, c)),
    changeDetails(c)));
  const selected = () => boxes.flatMap((b, i) => (b.checked ? [i] : []));
  const verb = { run_step: 'Run', delete_task: 'Delete' }[type] ?? 'Apply';
  const main = el('button', { class: `button is-small ${type === 'delete_task' ? 'is-danger' : 'is-link'}`, type: 'button', onclick: () => decide(main, m, selected()) });
  const showCount = () => {
    main.textContent = several ? `${verb} ${count(selected().length, type === 'delete_task' ? 'task' : 'change')}` : verb;
    main.disabled = !selected().length;
  };
  showCount();
  const dismiss = el('button', { class: 'button is-small', type: 'button', onclick: () => withLoading(dismiss, async () => update(await api('POST', `/api/assistant/proposals/${m.id}/dismiss`))).catch(() => {}) }, 'Dismiss');
  return el('div', { class: `msg proposal is-${m.state}`, 'data-id': m.id },
    el('div', { class: 'proposal-title' }, m.content), lines,
    pending ? el('div', { class: 'proposal-foot' }, dismiss, main) : m.state === 'dismissed' ? el('div', { class: 'muted' }, 'Dismissed') : null);
}
/** What became of a change after the user decided */
function changeState(m, { result, type }) {
  if (m.state === 'dismissed') return null;
  if (!result) return el('span', { class: 'muted' }, 'Skipped');
  if (!result.ok) return el('span', { class: 'c-error' }, result.error);
  const open = result.task_id ? el('button', { class: 'link-button', type: 'button', 'data-task': result.task_id, 'data-step': result.step ?? '' }, 'Open') : null;
  if (type === 'run_step' && !result.outcome) return el('span', { class: 'c-running' }, icon('loading'), 'Running ', open);
  const [label, look] = type === 'run_step' ? runOutcome(result.outcome) : [type === 'delete_task' ? 'Deleted' : 'Applied', 'done'];
  return el('span', { class: `c-${look}` }, label, ' ', result.outcome?.state === 'deleted' ? null : open);
}
/** Label and color of a run that ended */
function runOutcome({ state, verdict, answered }) {
  if (answered) return ['Answered', 'done'];
  if (state === 'done') return { pass: ['Passed', 'done'], fail: ['Failed', 'fail'] }[verdict] ?? ['Finished', 'done'];
  return { waiting: ['Has a question', 'waiting'], stopped: ['Stopped', 'stopped'], deleted: ['Task deleted', 'stopped'] }[state] ?? ['Error', 'error'];
}
const display = (value) => (Array.isArray(value) ? value.map((s) => STEP_NAMES[s] ?? s).join(', ') : String(value ?? '')) || '(empty)';
function changeDetails({ before, after }) {
  if (!after) return null;
  const isShort = Object.keys(after).length === 1 && after.column; // the label says it already
  if (isShort) return null;
  return el('details', { open: !before }, el('summary', {}, before ? 'Before and after' : 'Details'), Object.keys(after).map((key) => el('div', {},
    el('div', { class: 'muted' }, key.replaceAll('_', ' ')),
    before && key in before ? el('div', { class: 'value is-before' }, display(before[key])) : null,
    el('div', { class: 'value' }, display(after[key])))));
}
let deciding = false; // a second click must not send the same decision again
async function decide(button, m, indexes) {
  if (deciding) return;
  deciding = true;
  const chosen = indexes.map((i) => m.changes[i]);
  if (await isSure(chosen)) await apply(button, m, indexes, chosen);
  deciding = false;
}
async function apply(button, m, indexes, chosen) {
  await withLoading(button, async () => {
    update(await api('POST', `/api/assistant/proposals/${m.id}/apply`, { indexes }));
    if (!chosen.some((c) => SETTINGS.includes(c.type))) return;
    await reload('projects');
    await selectProject(S.projectId);
    document.dispatchEvent(new Event('settings-changed'));
  }).catch(() => {}); // api() already showed the reason
}
async function isSure(changes) {
  const [{ type, task_id: taskId, project_id: projectId }] = changes;
  if (type === 'delete_task') return askConfirm(`${changes.map((c) => `${c.label} #${c.task_id}`).join('\n')}\n\nResults, messages and attachments are deleted too. This cannot be undone.`, `Delete ${count(changes.length, 'task')}`);
  if (type !== 'run_step') return true;
  const tasks = await api('GET', `/api/projects/${projectId}/tasks`).catch(() => []);
  const other = tasks.find((t) => t.id !== taskId && t.state === 'running');
  return !other || askConfirm(`"${other.title}" is also running in this project folder. Two agents may change the same files. Run anyway?`, 'Run anyway');
}
/** Show the new state of a message */
const update = (message) => onAssistant({ project_id: S.projectId, chat_id: message.chat_id, running: running === message.chat_id, message });

/** The bubble that tells what the assistant is doing, and the buttons that depend on it */
function renderLive() {
  $('#assistant-live')?.remove();
  const here = !!chat && running === chat.id;
  if (here) {
    box.append(el('div', { id: 'assistant-live', class: 'msg assistant' },
      el('div', { class: 'msg-head' }, icon('loading', 'c-running'), el('b', {}, 'Assistant')),
      live.text ? el('div', { class: 'md', html: md(live.text) }) : el('div', { class: 'live-action' }, live.activity ? `${live.activity.replaceAll('_', ' ')}…` : 'Working…')));
  }
  $('#assistant-stop').classList.toggle('hidden', !here);
  showSend();
}
const isAtEnd = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
const toEnd = () => { box.scrollTop = box.scrollHeight; };

// ---------- Live updates ----------
export function onAssistant({ project_id: projectId, chat_id: chatId, running: isRunning, activity, delta, message, deleted }) {
  if (projectId !== S.projectId) return;
  if (deleted) return forgetChat(chatId);
  const before = running;
  if (isRunning && running !== chatId) live = { activity: '', text: '' };
  if (isRunning) running = chatId;
  else if (running === chatId) running = null;
  if (running !== before) renderHistory();
  if (activity) live = { activity, text: '' };
  if (delta) live = { ...live, text: delta };
  if (message && !['user', 'proposal'].includes(message.role) && !isAssistantOpen()) toggles.forEach((b) => b.classList.add('has-news'));
  if (message?.role === 'proposal' && !chats.some((c) => c.id === chatId)) {
    if (!isAssistantOpen()) toggles.forEach((b) => b.classList.add('has-news')); // no answer of the assistant follows this one
    refreshHistory(projectId).catch(() => {}); // api() already showed the reason
  }
  if (chat?.id !== chatId) return showSend();
  const follow = isAtEnd() || message?.role === 'user';
  if (message) {
    const at = chat.messages.findIndex((m) => m.id === message.id);
    if (at < 0) {
      chat.messages.push(message);
      if (chat.messages.length === 1) box.replaceChildren();
      box.append(renderMessage(message));
    } else {
      chat.messages[at] = message;
      box.querySelector(`[data-id="${message.id}"]`)?.replaceWith(renderMessage(message));
    }
    if (message.role !== 'proposal') live = { activity: '', text: '' };
  }
  renderLive();
  if (follow) toEnd();
}

// ---------- Sending ----------
let busy = false;
const showSend = () => { $('#assistant-send').disabled = busy || running !== null || !input.value.trim(); };
async function send() {
  const content = input.value.trim();
  if (!content || busy || running !== null) return;
  const { id: projectId } = currentProject();
  busy = true;
  try {
    const isNew = !chat;
    const sent = await withLoading($('#assistant-send'), () => api('POST', `/api/projects/${projectId}/assistant/messages`, { content, chat_id: chat?.id, task_id: openTaskId() ?? undefined }));
    if (input.value.trim() === content) { input.value = ''; autoGrow(input); }
    if (projectId !== S.projectId) return; // another project was opened meanwhile
    if (isNew) await load(sent.id); // the list has a new chat
  } catch { /* api() already showed the reason */ } finally {
    busy = false;
    showSend();
  }
}
$('#assistant-send').onclick = send;
$('#assistant-stop').onclick = () => withLoading($('#assistant-stop'), () => api('POST', `/api/projects/${S.projectId}/assistant/stop`)).catch(() => {});
input.oninput = () => { autoGrow(input); showSend(); };
input.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); send(); } };

// ---------- Links to tasks ----------
box.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-task]');
  if (!link) return;
  const id = Number(link.dataset.task);
  try {
    const task = await api('GET', `/api/tasks/${id}`);
    if (task.project_id !== S.projectId) {
      await selectProject(task.project_id);
      if (task.project_id !== S.projectId) return; // the user keeps editing the plan
    }
    await openTask(id, link.dataset.step || undefined);
    if (openTaskId() === id) show(false); // it would cover the task
  } catch { /* api() already showed the reason */ }
});
