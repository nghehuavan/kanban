// The five columns. Dragging a card sorts its column or moves the task to another one.
import { S, STEP_NAMES, currentProject, byId, mainAction, next, sendBack, stateOf } from './store.js';
import { $, el, icon, api, field, autoGrow, withLoading, openModal, closeModal, requiredField, cancelButton } from './ui.js';
import { openTask } from './task.js';
import { openStep } from './projects.js';

const COLUMNS = [
  { step: 'plan', icon: 'list', color: '#5b9dff' },
  { step: 'coding', icon: 'code', color: '#ffb547' },
  { step: 'review', icon: 'eye', color: '#b98aff' },
  { step: 'test', icon: 'flask', color: '#4cc9c0' },
  { step: 'done', icon: 'check', color: '#4fd18b' },
];
let dragged = null;

export function renderBoard() {
  const project = currentProject();
  if (!project) return;
  const scroll = [...document.querySelectorAll('.cards')].map((c) => c.scrollTop);
  $('#board').replaceChildren(...COLUMNS.map((col) => renderColumn(col, project)));
  document.querySelectorAll('.cards').forEach((c, i) => { c.scrollTop = scroll[i] || 0; });
}
function renderColumn({ step, icon: name, color }, project) {
  const tasks = [...S.tasks.values()].filter((t) => t.step === step).sort((a, b) => a.position - b.position || a.id - b.id);
  const cards = el('div', { class: 'cards' }, tasks.map(renderCard));
  const agent = byId(S.agents, project.steps[step]?.agent_id)?.name ?? '';
  const column = el('div', { class: 'kanban-col' },
    el('div', { class: 'col-head' },
      step === 'done' ? null : el('button', { class: 'button is-small is-quiet col-settings', title: `${STEP_NAMES[step]} settings`, 'aria-label': `${STEP_NAMES[step]} settings`, onclick: () => openStep(project, step) }, icon('settings')),
      icon(name), el('span', { class: 'col-name' }, STEP_NAMES[step]),
      step === 'done' ? el('span', { class: 'tag is-rounded' }, tasks.length)
        : el('span', { class: 'col-agent', title: `Agent: ${agent}` }, icon('agent'), el('span', { class: 'col-agent-name' }, agent)),
      step === 'done' ? null : el('button', { class: 'button is-small add', title: `Add task to ${STEP_NAMES[step]}`, 'aria-label': `Add task to ${STEP_NAMES[step]}`, onclick: () => newTask(step) }, icon('plus'))),
    cards);
  column.style.setProperty('--col-color', color);
  column.addEventListener('dragover', (e) => { if (!canDrop(step)) return; e.preventDefault(); placeMarker(cards, e.clientY); });
  column.addEventListener('dragleave', (e) => { if (!column.contains(e.relatedTarget)) removeMarker(); });
  column.addEventListener('drop', (e) => { if (!canDrop(step)) return; e.preventDefault(); dropTask(cards, e.clientY, step).catch(() => {}); }); // api() already showed the reason
  return column;
}
function renderCard(t) {
  const state = stateOf(t);
  const action = mainAction(t);
  const button = action && el('button', { class: `button is-small ${action.cls}`, onclick: (e) => {
    e.stopPropagation();
    withLoading(button, action.go).catch(() => {}); // api() already showed the reason
  } }, icon(action.icon), el('span', {}, action.label));
  const card = el('div', { class: `card is-${t.step === 'done' ? 'idle' : state.key}`, draggable: 'true', tabindex: '0', 'data-id': t.id, onclick: () => openTask(t.id),
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === card) openTask(t.id); } },
    el('div', { class: 'card-line' }, el('span', { class: 'name' }, t.title), el('span', { class: 'muted' }, `#${t.id}`)),
    t.agent_id ? el('div', { class: 'muted', title: 'AI agent chosen for this task' }, byId(S.agents, t.agent_id)?.name ?? '') : null,
    t.step === 'done' ? null : el('div', { class: 'card-foot' },
      el('span', { class: `state c-${state.key}` }, state.icon ? icon(state.icon) : null, state.label), button));
  card.addEventListener('dragstart', (e) => { dragged = t; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); });
  card.addEventListener('dragend', () => { dragged = null; card.classList.remove('dragging'); removeMarker(); });
  return card;
}

// ---- Dragging: inside a column, or to another one ----
/** A running task can only be sorted */
const canDrop = (step) => !!dragged && (dragged.step === step || dragged.actions.moveTo.includes(step) || dragged.actions.returnTo.includes(step));
const others = (cards) => [...cards.querySelectorAll('.card:not(.dragging)')];
const cardAfter = (cards, y) => others(cards).find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
function placeMarker(cards, y) {
  removeMarker();
  cards.insertBefore(el('div', { class: 'drop-marker', id: 'drop-marker' }), cardAfter(cards, y) || null);
}
function removeMarker() { $('#drop-marker')?.remove(); }
async function dropTask(cards, y, step) {
  removeMarker();
  const task = dragged;
  dragged = null; // dragend may not come when the board is drawn again
  const siblings = others(cards).map((c) => S.tasks.get(Number(c.dataset.id)));
  const after = cardAfter(cards, y);
  const i = after ? siblings.findIndex((s) => s.id === Number(after.dataset.id)) : siblings.length;
  const before = siblings[i - 1]?.position, behind = siblings[i]?.position;
  const position = before === undefined ? (behind === undefined ? undefined : behind - 1) : behind === undefined ? before + 1 : (before + behind) / 2;
  if (task.step !== step) { // the card moves when the server confirms
    await (task.actions.moveTo.includes(step) ? next(task, step, position) : sendBack(task, step, { position }));
    return;
  }
  if (position === undefined) return;
  task.position = position;
  renderBoard(); // show it before the server answers
  await api('PUT', `/api/tasks/${task.id}`, { position: task.position });
}

/** step: the column whose button was pressed */
function newTask(step) {
  const title = el('input', { placeholder: 'e.g. Add login feature' });
  const desc = el('textarea', { rows: 7, placeholder: 'Describe the requirements, scope and expected result…' });
  const titleField = requiredField('Title', title, 'Title is required');
  const submit = el('button', { class: 'button is-link', type: 'submit', form: 'task-form' }, 'Create task');
  desc.oninput = () => autoGrow(desc);
  const form = el('form', { id: 'task-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (submit.disabled || !titleField.validate()) return;
    withLoading(submit, async () => {
      const task = await api('POST', '/api/tasks', { project_id: S.projectId, title: title.value, description: desc.value });
      // The server creates every task in Plan. When the move fails, api() shows the reason and the task stays there.
      if (step !== task.step) await next(task, step).catch(() => {});
      if (form.isConnected) closeModal();
      openTask(task.id);
    }).catch(() => {});
  } },
    titleField.node, field('Description', desc),
    el('div', { class: 'hint' }, icon('info'), `The task starts in ${STEP_NAMES[step]}. Nothing runs until you press Run.`));
  desc.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
  openModal('New task', [form], [cancelButton(), submit], { guard: () => !!(title.value.trim() || desc.value.trim()) });
  title.focus();
}
