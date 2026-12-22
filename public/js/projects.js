// Project list, and the dialog to add or change a project
import { S, STEPS, STEP_NAMES, reload, currentProject, byId } from './state.js';
import { $, el, icon, api, field, withLoading, toast, openModal, closeModal, askConfirm, cancelButton } from './ui.js';
import { chooseFolder } from './folder-picker.js';
import { skillPicker } from './skill-picker.js';
import { renderBoard } from './board.js';
import { closeTask } from './task-panel.js';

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
  const p = project || { name: '', path: '', prompt: '', skill_ids: [], agents: Object.fromEntries(STEPS.map((s) => [s, S.agents.find((a) => a.step === s)?.id])) };
  const folder = el('input', { id: 'project-dir', class: 'input', value: p.path, placeholder: 'Full path of the folder' });
  const choose = el('button', { class: 'button', type: 'button', onclick: async () => {
    const dir = await chooseFolder(folder.value.trim());
    if (dir) folder.value = dir;
    choose.focus();
  } }, 'Choose');
  const name = el('input', { value: p.name, placeholder: 'Defaults to folder name' });
  const agents = Object.fromEntries(STEPS.map((step) => {
    const options = S.agents.filter((a) => a.step === step);
    const known = options.some((a) => a.id === p.agents[step]);
    return [step, el('select', {}, known ? [] : el('option', { value: '' }, 'Choose an agent…'),
      options.map((a) => el('option', { value: a.id, selected: a.id === p.agents[step] }, a.name)))];
  }));
  const prompt = el('textarea', { rows: 5, placeholder: 'Rules every agent must follow in this project…' }, p.prompt);
  const chosenAgents = () => STEPS.map((s) => byId(S.agents, Number(agents[s].value))).filter(Boolean);
  const skills = skillPicker(p.skill_ids, {
    help: 'Sent to all four agents, so choose only what this project uses. A skill an agent already has is sent once.',
    note: (skill) => {
      const names = chosenAgents().filter((a) => a.skill_ids.includes(skill.id)).map((a) => a.name);
      return names.length ? `Already in ${names.join(', ')}` : '';
    },
  });
  for (const select of Object.values(agents)) select.addEventListener('input', skills.refresh);
  const body = () => ({
    path: folder.value.trim(), name: name.value.trim(), prompt: prompt.value.trim(), skill_ids: skills.ids(),
    agents: Object.fromEntries(STEPS.map((s) => [s, Number(agents[s].value) || null])),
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
    }).catch(() => {}); // api() already showed the reason
  } },
    el('div', { class: 'field' }, el('label', { class: 'label', for: 'project-dir' }, 'Project folder'), el('div', { class: 'path-row' }, folder, choose)),
    field('Project name', name),
    el('fieldset', { class: 'step-agents' }, el('legend', { class: 'label' }, 'One AI agent for each step'),
      el('div', { class: 'form-grid' }, STEPS.map((s) => field(STEP_NAMES[s], agents[s])))),
    skills.node,
    field('Project prompt', prompt, { extra: el('p', { class: 'help' }, 'Sent to every agent in this project. Leave empty to send nothing.') }));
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
