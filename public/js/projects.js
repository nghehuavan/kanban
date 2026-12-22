// Project list, and the dialog to add or change a project
import { S, STEPS, STEP_NAMES, reload, currentProject, byId } from './state.js';
import { $, el, icon, api, field, withLoading, toast, openModal, closeModal, askConfirm, cancelButton } from './ui.js';
import { chooseFolder } from './folder-picker.js';
import { skillPicker, defaultSkillIds } from './skill-picker.js';
import { renderBoard } from './board.js';
import { closeTask, syncTask } from './task-panel.js';

function renderProjects() {
  $('#project-list').replaceChildren(...S.projects.map((p) => el('li', {},
    el('button', { class: p.id === S.projectId ? 'is-active' : '', title: p.path, onclick: () => selectProject(p.id) }, icon('folder'), el('span', {}, p.name)))));
}
export async function selectProject(id) {
  if (id !== S.projectId) closeTask();
  S.projectId = id;
  const p = currentProject();
  if (p) localStorage.setItem('projectId', id);
  else localStorage.removeItem('projectId');
  renderProjects();
  $('#empty').classList.toggle('hidden', !!p);
  $('#board').classList.toggle('hidden', !p);
  $('#board-header').classList.toggle('hidden', !p);
  if (!p) return;
  $('#project-name').textContent = p.name;
  $('#project-path').textContent = p.path;
  await loadTasks();
}
export async function loadTasks() {
  const id = S.projectId;
  const tasks = await api('GET', `/api/projects/${id}/tasks`);
  if (id !== S.projectId) return; // another project was opened meanwhile
  S.tasks = new Map(tasks.map((t) => [t.id, t]));
  renderBoard();
}

/** The same form adds a project (no argument) or changes one */
export function openProject(project) {
  const p = project || { name: '', path: '', prompt: '', steps: Object.fromEntries(STEPS.map((s) => [s, { brain_id: S.brains[0]?.id, skill_ids: defaultSkillIds(s) }])) };
  const folder = el('input', { id: 'project-dir', class: 'input', value: p.path, placeholder: 'Full path of the folder' });
  const choose = el('button', { class: 'button', type: 'button', onclick: async () => {
    const dir = await chooseFolder(folder.value.trim());
    if (dir) folder.value = dir;
    choose.focus();
  } }, 'Choose');
  const name = el('input', { value: p.name, placeholder: 'Defaults to folder name' });
  const brains = Object.fromEntries(STEPS.map((step) => [step, el('select', {},
    S.brains.length ? [] : el('option', { value: '' }, 'Add a brain in AI Brains first'),
    S.brains.map((b) => el('option', { value: b.id, selected: b.id === p.steps[step].brain_id }, b.name)))]));
  const prompt = el('textarea', { rows: 5, placeholder: 'Rules every step must follow in this project…' }, p.prompt);
  const skillsOf = (steps) => Object.fromEntries(STEPS.map((step) => [step, steps[step].skill_ids]));
  const skills = skillPicker(skillsOf(p.steps), { help: 'Choose the steps that receive each skill. The fixed rules of a step win over its skills.' });
  // Copying only fills in the form. Nothing changes until it is saved.
  const others = S.projects.filter((x) => x.id !== p.id);
  const copy = el('select', { onchange: () => {
    const from = byId(S.projects, Number(copy.value));
    if (!from) return;
    for (const step of STEPS) brains[step].value = from.steps[step].brain_id;
    skills.set(skillsOf(from.steps));
  } }, el('option', { value: '' }, 'Choose a project…'), others.map((x) => el('option', { value: x.id }, x.name)));
  const body = () => ({
    path: folder.value.trim(), name: name.value.trim(), prompt: prompt.value.trim(),
    steps: Object.fromEntries(STEPS.map((step) => [step, { brain_id: Number(brains[step].value) || null, skill_ids: skills.ids(step) }])),
  });
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'project-form' }, project ? 'Save' : 'Add project');
  const form = el('form', { id: 'project-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (save.disabled) return;
    withLoading(save, async () => {
      const saved = project ? await api('PUT', `/api/projects/${project.id}`, body()) : await api('POST', '/api/projects', body());
      await reload('projects');
      if (form.isConnected) closeModal();
      toast(project ? 'Project saved' : 'Project added', 'is-success');
      await selectProject(saved.id);
      syncTask(); // an open task shows the brain of its project
    }).catch(() => {}); // api() already showed the reason
  } },
    el('div', { class: 'field' }, el('label', { class: 'label', for: 'project-dir' }, 'Project folder'), el('div', { class: 'path-row' }, folder, choose)),
    field('Project name', name),
    others.length ? field('Copy brains and skills from', copy) : null,
    el('fieldset', { class: 'step-brains' }, el('legend', { class: 'label' }, 'Brain of each step'),
      el('div', { class: 'form-grid' }, STEPS.map((s) => field(STEP_NAMES[s], brains[s]))),
      el('p', { class: 'help' }, 'A task can use another brain for one of its steps.')),
    skills.node,
    field('Project prompt', prompt, { extra: el('p', { class: 'help' }, 'Sent to every step in this project. Leave empty to send nothing.') }));
  const initial = JSON.stringify(body());
  const remove = project ? [el('button', { class: 'button is-quiet is-del', type: 'button', onclick: () => removeProject(project) }, icon('trash'), el('span', {}, 'Remove project')), el('span', { class: 'spacer' })] : [];
  openModal(project ? 'Project settings' : 'Add project', [form], [...remove, cancelButton(), save],
    { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  (project ? name : folder).focus();
}
async function removeProject(project) {
  if (!await askConfirm(`Remove "${project.name}" and all its tasks from the board? The folder on disk is not deleted.`, 'Remove')) return;
  await api('DELETE', `/api/projects/${project.id}`);
  closeModal();
  await reload('projects');
  await selectProject(null);
}
