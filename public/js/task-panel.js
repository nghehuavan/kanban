// One task: a tab per step with its final result and run log, and the actions of the current step
import { S, STEPS, STEP_NAMES, byId } from './state.js';
import { $, el, icon, api, autoGrow, md, withLoading, askConfirm } from './ui.js';
import * as actions from './actions.js';
import { setComposer, composerBody, clearComposer } from './composer.js';

let task = null; // full task from GET /api/tasks/:id
let viewed = 'plan'; // step shown in the panel
let seq = 0;
export const isTaskOpen = () => !!task;

export async function openTask(id) {
  const mine = ++seq;
  const loaded = await api('GET', `/api/tasks/${id}`);
  if (mine !== seq) return; // another task was opened meanwhile
  task = loaded;
  viewed = task.step === 'done' ? 'test' : task.step;
  $('#task-title').value = task.title;
  $('#task-desc').value = task.description;
  $('#desc-box').open = !task.messages.length;
  $('#task-panel').classList.remove('hidden');
  autoGrow($('#task-desc'));
  render();
}
export function closeTask() {
  seq++;
  task = null;
  setComposer(null, { submit() {} });
  $('#task-panel').classList.add('hidden');
}
/** Load the task again after its state changed. The view follows the task to its new step. */
async function refresh() {
  const mine = ++seq;
  const loaded = await api('GET', `/api/tasks/${task.id}`);
  if (mine !== seq) return;
  if (loaded.step !== task.step) viewed = loaded.step === 'done' ? 'test' : loaded.step;
  task = loaded;
  render();
}

// ---- Rendering ----
function render() {
  const row = task.steps.find((s) => s.step === viewed);
  $('#step-tabs').replaceChildren(...task.steps.map((s) => {
    const state = actions.stateOf(s);
    return el('button', { role: 'tab', class: `step-tab ${s.step === viewed ? 'is-active' : ''} ${s.step === task.step ? 'is-current' : ''}`, 'aria-selected': String(s.step === viewed), title: `${STEP_NAMES[s.step]}: ${state.label}`,
      onclick: () => { viewed = s.step; render(); } }, STEP_NAMES[s.step], state.icon ? icon(state.icon, `c-${state.key}`) : null);
  }));
  renderStep(row);
  renderActions();
}
function renderStep(row) {
  const state = actions.stateOf(row);
  $('#step-meta').replaceChildren(
    el('span', { class: `state c-${state.key}` }, state.icon ? icon(state.icon) : null, state.label),
    ...(row.run_count ? [el('span', {}, row.brain_name), el('span', {}, `Runs: ${row.run_count}`)] : []));
  const result = $('#step-result');
  result.classList.toggle('hidden', !row.result);
  if (row.result) {
    const old = row.state !== 'done' ? 'From the last complete run' : row.stale ? 'Outdated, run again' : '';
    result.replaceChildren(
      el('div', { class: 'result-head' }, 'Final result',
        row.verdict ? el('span', { class: `tag is-${row.verdict}` }, row.verdict === 'pass' ? 'Passed' : 'Failed') : null,
        old ? el('span', { class: 'c-stale' }, old) : null),
      el('div', { class: 'md', html: md(row.result) }));
  }
  const messages = task.messages.filter((m) => m.step === viewed);
  // A finished step can still carry a warning, e.g. a refused command
  const notes = row.state === 'done' ? messages.filter((m) => m.role === 'system') : [];
  $('#step-notes').replaceChildren(...notes.map((m) => el('p', {}, m.content)));
  // The log opens by itself when there is no result to read yet, or something needs attention
  $('#log-box').open = !row.result || row.state !== 'done' || !!row.stale;
  $('#log-box').classList.toggle('hidden', !messages.length && row.state !== 'running');
  $('#log').replaceChildren(...messages.map(renderMessage));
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
  const usable = current && !can.stop; // text can go with Run, Reply or Return
  const button = (label, name, cls, go) => {
    const b = el('button', { class: `button is-small ${cls}`, onclick: () => submit(b, go) }, icon(name), el('span', {}, label));
    return b;
  };
  const failed = task.state === 'done' && task.verdict === 'fail' && !task.stale;
  const nodes = [];
  if (!current) nodes.push(el('span', { class: 'muted' }, `This task is in ${STEP_NAMES[task.step]}.`), el('span', { class: 'spacer' }),
    el('button', { class: 'button is-small', onclick: () => { viewed = task.step; render(); } }, `Go to ${STEP_NAMES[task.step]}`));
  else {
    if (can.returnTo.length) nodes.push(returnControl(failed || task.step === 'done', button));
    nodes.push(el('span', { class: 'spacer' }));
    if (can.run) nodes.push(brainControl());
    if (can.stop) nodes.push(button('Stop', 'stop', 'is-danger is-outlined', () => actions.stop(task).then(() => undefined)));
    if (can.run) nodes.push(button(actions.runLabel(task), 'play', can.next || can.reply || failed ? '' : 'is-link', (body) => actions.run(task, body)));
    if (can.reply) nodes.push(button('Reply', 'send', 'is-link', (body) => actions.reply(task, body)));
    if (can.next) nodes.push(button(actions.nextLabel(task), 'next', 'is-link', () => actions.next(task).then(() => undefined)));
  }
  $('#step-actions').replaceChildren(...nodes);
  $('#composer').classList.toggle('hidden', !usable);
  $('#msg-input').placeholder = can.reply ? 'Answer the agent… type @ to pick a file'
    : task.step === 'done' ? 'Why the task goes back… type @ to pick a file'
      : task.state === 'idle' ? 'Optional instructions for this run… type @ to pick a file' : 'Feedback for the next run… type @ to pick a file';
  // Ctrl/Cmd + Enter: answer when asked, otherwise run
  setComposer(task, { submit: () => {
    if (can.reply) submit(null, (body) => actions.reply(task, body));
    else if (can.run) submit(null, (body) => actions.run(task, body));
  } });
}
/** Brain of the current step: the one of the project, or another one for this task only */
function brainControl() {
  const { id, step } = task;
  const usual = byId(S.brains, byId(S.projects, task.project_id)?.steps[step].brain_id);
  const select = el('select', { 'aria-label': `Brain for ${STEP_NAMES[step]}`, onchange: () => {
    select.disabled = true; // the panel is drawn again when the server confirms
    api('PUT', `/api/tasks/${id}/brain`, { step, brain_id: Number(select.value) || null }).catch(() => render());
  } }, el('option', { value: '' }, `${usual?.name ?? 'Project brain'} (project)`),
  S.brains.filter((b) => b.id !== usual?.id || b.id === task.brain_id).map((b) => el('option', { value: b.id, selected: b.id === task.brain_id }, b.name)));
  return el('div', { class: 'select is-small', title: 'Brain for this step of this task' }, select);
}
/** "Return to Coding", with a choice when several earlier steps are possible */
function returnControl(main, button) {
  const { returnTo } = task.actions;
  let to = actions.defaultReturn(task);
  const back = button(`Return to ${STEP_NAMES[to]}`, 'back', main ? 'is-link' : '', (body) => actions.sendBack(task, to, body));
  if (returnTo.length === 1) return back;
  const select = el('select', { 'aria-label': 'Step to return to', onchange: () => {
    to = select.value;
    back.lastChild.textContent = `Return to ${STEP_NAMES[to]}`;
  } }, STEPS.filter((s) => returnTo.includes(s)).map((s) => el('option', { value: s, selected: s === to }, STEP_NAMES[s])));
  return el('div', { class: 'return-control' }, back, el('div', { class: 'select is-small' }, select));
}
/** Send the message box with an action. It is cleared only when the action used it and succeeded. */
let busy = false;
async function submit(button, go) {
  if (busy) return;
  busy = true;
  try {
    // Stop and Move take no message, so they do not wait for uploads
    const send = async () => go(...(go.length ? [await composerBody()] : []));
    const sent = await (button ? withLoading(button, send) : send());
    if (sent) clearComposer();
  } catch { /* api() already showed the reason */ } finally {
    busy = false;
  }
}

// ---- Live updates ----
export function onEvent(type, payload) {
  if (!task) return;
  if (type === 'task_deleted' ? payload.id !== task.id : (type === 'task' ? payload.id : payload.task_id) !== task.id) return;
  const log = $('#log');
  const body = $('#task-body');
  const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  if (type === 'task') refresh().catch(() => {});
  else if (type === 'task_deleted') closeTask();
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
  if (follow) body.scrollTop = body.scrollHeight;
}
/** After a lost connection, or when settings changed */
export const syncTask = () => (task ? refresh().catch(() => {}) : undefined);

// ---- Title, description, delete ----
const save = (body) => api('PUT', `/api/tasks/${task.id}`, body).catch(() => {});
$('#task-title').onchange = (e) => { if (e.target.value.trim()) save({ title: e.target.value }); else e.target.value = task.title; };
$('#task-desc').onchange = (e) => save({ description: e.target.value });
$('#task-desc').oninput = (e) => autoGrow(e.target);
$('#desc-box').ontoggle = () => autoGrow($('#task-desc'));
$('#btn-task-del').onclick = async () => {
  const { id } = task;
  if (await askConfirm('Delete this task, its results and its messages?')) await api('DELETE', `/api/tasks/${id}`).catch(() => {});
};
