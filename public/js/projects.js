// Projects: the list, the form, the settings of one step, and the skill and folder pickers they use
import { S, STEPS, STEP_NAMES, reload, currentProject, byId } from './store.js';
import { $, el, icon, api, field, requiredField, withLoading, toast, fold, tabs, openModal, closeModal, askConfirm, cancelButton } from './ui.js';
import { groupOptions, groupIcon } from './settings.js';
import { renderBoard } from './board.js';
import { closeTask, syncTask } from './task.js';

function renderProjects() {
  $('#project-list').replaceChildren(...S.projects.map((p) => el('li', {},
    el('button', { class: p.id === S.projectId ? 'is-active' : '', title: p.path, onclick: () => selectProject(p.id) }, icon('folder'), el('span', {}, p.name)))));
}
export async function selectProject(id) {
  if (id !== S.projectId && !await closeTask()) return; // the user keeps editing the plan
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
  const p = project || { name: '', path: '', prompt: '', rules: '', steps: Object.fromEntries(STEPS.map((s) => [s, { agent_id: (S.agents.find((a) => a.is_preferred) || S.agents[0])?.id, skill_ids: defaultSkillIds(s) }])) };
  const folder = el('input', { id: 'project-dir', class: 'input', value: p.path, placeholder: 'Full path of the folder' });
  const choose = el('button', { class: 'button', type: 'button', onclick: async () => {
    const dir = await chooseFolder(folder.value.trim());
    if (dir) folder.value = dir;
    choose.focus();
  } }, 'Choose');
  const name = el('input', { value: p.name, placeholder: 'Defaults to folder name' });
  const agents = Object.fromEntries(STEPS.map((step) => [step, el('select', {},
    S.agents.length ? [] : el('option', { value: '' }, 'Add one in AI Agents first'),
    S.agents.map((a) => el('option', { value: a.id, selected: a.id === p.steps[step].agent_id }, a.name)))]));
  const prompt = el('textarea', { rows: 5, placeholder: 'What every step should know about this project…' }, p.prompt);
  const rules = el('textarea', { rows: 5, placeholder: 'Rules every step must follow in this project…' }, p.rules);
  const skillsOf = (steps) => Object.fromEntries(STEPS.map((step) => [step, steps[step].skill_ids]));
  const skills = skillPicker(skillsOf(p.steps), { help: 'Choose the steps that receive each skill. The fixed rules of a step win over its skills.' });
  // Copying only fills in the form. Nothing changes until it is saved.
  const others = S.projects.filter((x) => x.id !== p.id);
  const copy = el('select', { onchange: () => {
    const from = byId(S.projects, Number(copy.value));
    if (!from) return;
    for (const step of STEPS) agents[step].value = from.steps[step].agent_id;
    skills.set(skillsOf(from.steps));
  } }, el('option', { value: '' }, 'Choose a project…'), others.map((x) => el('option', { value: x.id }, x.name)));
  const body = () => ({
    path: folder.value.trim(), name: name.value.trim(), prompt: prompt.value.trim(), rules: rules.value.trim(),
    steps: Object.fromEntries(STEPS.map((step) => [step, { agent_id: Number(agents[step].value) || null, skill_ids: skills.ids(step) }])),
  });
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'project-form' }, project ? 'Save' : 'Add project');
  const general = el('div', { class: 'form-stack' },
    el('div', { class: 'field' }, el('label', { class: 'label', for: 'project-dir' }, 'Project folder'), el('div', { class: 'path-row' }, folder, choose)),
    field('Project name', name),
    others.length ? field('Copy agents and skills from', copy) : null,
    el('fieldset', { class: 'step-agents' }, el('legend', { class: 'label' }, 'AI agent of each step'),
      el('div', { class: 'form-grid' }, STEPS.map((s) => field(STEP_NAMES[s], agents[s]))),
      el('p', { class: 'help' }, 'A task can use another agent for one of its steps.')),
    field('Project prompt', prompt, { extra: el('p', { class: 'help' }, 'Sent to every step in this project. It wins over the rules and prompt of a step. Leave empty to send nothing.') }),
    field('Project rules', rules, { extra: el('p', { class: 'help' }, 'Sent to every step in this project. They win over the project prompt and everything set for a step, including its built-in rules. Leave empty to send nothing.') }));
  const form = el('form', { id: 'project-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (save.disabled) return;
    withLoading(save, async () => {
      const saved = project ? await api('PUT', `/api/projects/${project.id}`, body()) : await api('POST', '/api/projects', body());
      await reload('projects');
      if (form.isConnected) closeModal();
      toast(project ? 'Project saved' : 'Project added', 'is-success');
      await selectProject(saved.id);
      syncTask(); // an open task shows the agent of its project
    }).catch(() => {}); // api() already showed the reason
  } }, tabs('Project settings', [{ name: 'General', node: general }, { name: 'Skills', node: skills.node }]), general, skills.node);
  const initial = JSON.stringify(body());
  const remove = project ? [el('button', { class: 'button is-quiet is-del', type: 'button', onclick: () => deleteProject(project) }, icon('trash'), el('span', {}, 'Delete project')), el('span', { class: 'spacer' })] : [];
  openModal(project ? 'Project settings' : 'Add project', [form], [...remove, cancelButton(), save],
    { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  (project ? name : folder).focus();
}
/** The prompt, rules and skills of one step. The skills are the same ones as in the project form. */
export function openStep(project, step) {
  const own = project.steps[step];
  const name = STEP_NAMES[step];
  const prompt = el('textarea', { rows: 5, placeholder: `How the agent should do the ${name} step…` }, own.prompt);
  const rules = el('textarea', { rows: 5, placeholder: `Rules the ${name} step must follow…` }, own.rules);
  const builtIn = fold({ name: 'Built-in rules', iconName: 'info', count: 'Always sent', open: false }, [el('p', { class: 'built-in-rules' }, S.stepRules[step])]);
  const skills = skillPicker({ [step]: own.skill_ids }, { steps: [step], help: `Skills sent to the ${name} step.` });
  const body = () => ({ steps: { [step]: { prompt: prompt.value.trim(), rules: rules.value.trim(), skill_ids: skills.ids(step) } } });
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'step-form' }, 'Save');
  const form = el('form', { id: 'step-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (save.disabled) return;
    withLoading(save, async () => {
      await api('PUT', `/api/projects/${project.id}`, body());
      await reload('projects');
      if (form.isConnected) closeModal();
      toast(`${name} settings saved`, 'is-success');
      renderBoard();
    }).catch(() => {}); // api() already showed the reason
  } },
    field('Prompt', prompt, { extra: el('p', { class: 'help' }, 'Sent only to this step in this project. Leave empty to send nothing.') }),
    field('Rules', rules, { extra: el('p', { class: 'help' }, 'Added to the built-in rules, which win when they disagree. Leave empty to add nothing.') }),
    builtIn.node, skills.node);
  const initial = JSON.stringify(body());
  openModal(`${name} settings`, [form], [cancelButton(), save], { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  prompt.focus();
}
async function deleteProject(project) {
  if (!await askConfirm(`Delete "${project.name}" with all its tasks, results, messages and attachments? This cannot be undone. The folder on disk is not deleted. Type the project name to confirm.`, 'Delete project', project.name)) return;
  await api('DELETE', `/api/projects/${project.id}`);
  closeModal();
  closeTask(true);
  await reload('projects');
  await selectProject(null);
}

// ---------- Skill picker: one row per skill, one checkbox per given step ----------
/** The group with the name of a step holds the skills every project normally wants there */
const stepOfGroup = (groupId) => STEPS.find((step) => S.groups.some((g) => g.id === groupId && g.is_default && g.name.toLowerCase() === step));
const defaultSkillIds = (step) => S.skills.filter((s) => stepOfGroup(s.group_id) === step).map((s) => s.id);

/** selected: { plan: [skill ids], coding: … }, with a list for each of the given steps */
function skillPicker(selected, { help, steps = STEPS }) {
  const single = steps.length === 1;
  let chosen; // step -> Set of skill ids
  let opened; // groups shown open; those with a selected skill start open
  function load(ids) {
    chosen = Object.fromEntries(steps.map((step) => [step, new Set(ids[step])]));
    opened = new Set(S.skills.filter((s) => isChosen(s.id)).map((s) => s.group_id));
  }
  const isChosen = (id) => steps.some((step) => chosen[step].has(id));
  load(selected);
  const search = el('input', { class: 'input is-small', type: 'search', placeholder: 'Search skills', 'aria-label': 'Search skills' });
  const filter = el('select', { 'aria-label': 'Filter by group' });
  const list = el('div', { class: `skill-list ${single ? 'is-single' : ''}` });
  const creator = el('div', { class: 'skill-new hidden' });
  const node = el('div', { class: 'skill-picker' });
  const changed = () => node.dispatchEvent(new Event('input', { bubbles: true }));

  function renderFilter() {
    const value = filter.value;
    filter.replaceChildren(el('option', { value: '' }, 'All groups'), el('option', { value: 'chosen' }, 'Selected'), ...groupOptions());
    filter.value = value;
  }
  function render() {
    const q = search.value.trim().toLowerCase();
    const shown = S.skills.filter((s) => s.name.toLowerCase().includes(q)
      && (!filter.value || (filter.value === 'chosen' ? isChosen(s.id) : s.group_id === Number(filter.value))));
    const filtering = !!(q || filter.value);
    const groups = S.groups.filter((g) => shown.some((s) => s.group_id === g.id));
    list.replaceChildren(...(groups.length && !single ? [header()] : []), ...(groups.length
      ? groups.map((g) => groupNode(g, shown.filter((s) => s.group_id === g.id), filtering))
      : [el('p', { class: 'muted' }, 'No matching skills')]));
  }
  function groupNode(g, skills, filtering) {
    const all = S.skills.filter((s) => s.group_id === g.id);
    const countText = () => `${all.filter((s) => isChosen(s.id)).length}/${all.length}`;
    const group = fold({
      name: g.name, iconName: groupIcon(g), count: countText(), open: filtering || opened.has(g.id),
      // Groups are forced open while filtering, so only remember toggles of the full list
      onToggle: (open) => { if (!filtering) open ? opened.add(g.id) : opened.delete(g.id); },
    }, skills.map((s) => row(s, () => group.setCount(countText()))));
    return group.node;
  }
  const header = () => el('div', { class: 'skill-row skill-head', 'aria-hidden': 'true' }, el('span'), steps.map((step) => el('span', {}, STEP_NAMES[step])));
  function row(s, onChange) {
    const boxes = steps.map((step) => {
      const box = el('input', { type: 'checkbox', 'aria-label': `${s.name}: ${STEP_NAMES[step]}`, checked: chosen[step].has(s.id), onchange: () => {
        box.checked ? chosen[step].add(s.id) : chosen[step].delete(s.id);
        onChange();
      } });
      return box;
    });
    return el('div', { class: 'skill-row' },
      el('span', { class: 'skill-name', title: s.content.slice(0, 400) }, s.name, s.is_default ? null : el('span', { class: 'tag is-custom' }, 'Custom')),
      boxes.map((b) => el('label', {}, b)));
  }
  function openCreator() {
    const name = el('input', { placeholder: 'e.g. Company API rules' });
    const group = el('select', {}, groupOptions(Number(filter.value) || S.groups[0].id));
    const content = el('textarea', { rows: 6, placeholder: 'Rules to follow…' });
    const nameField = requiredField('Skill name', name, 'Name is required');
    const save = el('button', { class: 'button is-small is-link', type: 'button', onclick: () => {
      if (!nameField.validate()) return;
      withLoading(save, async () => {
        const skill = await api('POST', '/api/skills', { name: name.value, group_id: Number(group.value), content: content.value });
        await reload('skills');
        // A skill of a step group goes to that step, any other to all steps shown
        const only = stepOfGroup(skill.group_id);
        const targets = steps.includes(only) ? [only] : steps;
        for (const step of targets) chosen[step].add(skill.id);
        opened.add(skill.group_id);
        closeCreator();
        search.value = ''; filter.value = '';
        render(); changed();
        toast(`Skill created and selected for ${targets.length === 1 ? STEP_NAMES[targets[0]] : 'all steps'}`, 'is-success');
      });
    } }, 'Create and select');
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
    creator.replaceChildren(el('div', { class: 'form-grid' }, nameField.node, field('Group', group)), field('Content', content),
      el('div', { class: 'buttons is-right' }, el('button', { class: 'button is-small', type: 'button', onclick: closeCreator }, 'Cancel'), save));
    creator.classList.remove('hidden');
    name.focus();
  }
  function closeCreator() { creator.classList.add('hidden'); creator.replaceChildren(); }

  const bar = el('div', { class: 'skill-bar' }, search, el('div', { class: 'select is-small' }, filter),
    el('button', { class: 'button is-small', type: 'button', onclick: openCreator }, icon('plus'), el('span', {}, 'Custom skill')));
  // Searching and writing a new skill are not edits of the surrounding form
  for (const part of [bar, creator]) part.addEventListener('input', (e) => e.stopPropagation());
  search.addEventListener('input', render);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  filter.addEventListener('input', render);
  renderFilter(); render();
  node.append(el('span', { class: 'label skill-title' }, 'Skills'),
    help ? el('p', { class: 'help' }, help) : '', bar, creator, list);
  return {
    node,
    ids: (step) => [...chosen[step]].sort((a, b) => a - b),
    set: (ids) => { load(ids); render(); },
  };
}

// ---------- Folder picker: resolves to the chosen path, or null when cancelled ----------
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
export function closePicker(result) {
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
export const isPickerOpen = () => !!P.done;
