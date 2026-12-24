// Projects: the list, the form, the settings of one step, and the folder picker they use
import { S, STEPS, STEP_NAMES, reload, currentProject } from './store.js';
import { $, el, icon, api, field, requiredField, withLoading, toast, fold, tabs, openModal, closeModal, askConfirm, cancelButton } from './ui.js';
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
  document.dispatchEvent(new Event('project-changed'));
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

/** The choice of an AI agent */
const agentSelect = (selected) => el('select', {},
  S.agents.length ? [] : el('option', { value: '' }, 'Add one in AI Agents first'),
  S.agents.map((a) => el('option', { value: a.id, selected: a.id === selected }, a.name)));

/** The same form adds a project (no argument) or changes one */
export function openProject(project) {
  const usual = { agent_id: (S.agents.find((a) => a.is_preferred) || S.agents[0])?.id };
  const p = project || { name: '', path: '', prompt: '', rules: '', knowledge: [], assistant: usual, steps: Object.fromEntries(STEPS.map((s) => [s, usual])) };
  const folder = el('input', { id: 'project-dir', class: 'input', value: p.path, placeholder: 'Full path of the folder' });
  const choose = el('button', { class: 'button', type: 'button', onclick: async () => {
    const dir = await chooseFolder(folder.value.trim());
    if (dir) folder.value = dir;
    choose.focus();
  } }, 'Choose');
  const name = el('input', { value: p.name, placeholder: 'Defaults to folder name' });
  const agents = Object.fromEntries(STEPS.map((step) => [step, agentSelect(p.steps[step].agent_id)]));
  const assistant = agentSelect(p.assistant.agent_id);
  const prompt = el('textarea', { rows: 5, placeholder: 'What every step should know about this project…' }, p.prompt);
  const rules = el('textarea', { rows: 5, placeholder: 'Rules every step must follow in this project…' }, p.rules);
  const knowledge = knowledgePane(p.knowledge);
  const body = () => ({
    path: folder.value.trim(), name: name.value.trim(), prompt: prompt.value.trim(), rules: rules.value.trim(), knowledge: knowledge.changes(),
    steps: Object.fromEntries(STEPS.map((step) => [step, { agent_id: Number(agents[step].value) || null }])),
    assistant: { agent_id: Number(assistant.value) || null },
  });
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'project-form' }, project ? 'Save' : 'Add project');
  const general = el('div', { class: 'form-stack' },
    el('div', { class: 'field' }, el('label', { class: 'label', for: 'project-dir' }, 'Project folder'), el('div', { class: 'path-row' }, folder, choose)),
    field('Project name', name),
    el('fieldset', { class: 'step-agents' }, el('legend', { class: 'label' }, 'AI agents'),
      el('div', { class: 'form-grid' }, STEPS.map((s) => field(STEP_NAMES[s], agents[s])), field('Assistant', assistant)),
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
      if (project) toast('Project saved', 'is-success');
      await selectProject(saved.id);
      syncTask(); // an open task shows the agent of its project
    }).catch(() => {}); // api() already showed the reason
  } }, tabs('Project settings', [{ name: 'General', node: general }, { name: 'Knowledge', node: knowledge.node }]), general, knowledge.node);
  const initial = JSON.stringify(body());
  const remove = project ? [el('button', { class: 'button is-quiet is-del', type: 'button', onclick: () => deleteProject(project) }, icon('trash'), el('span', {}, 'Delete project')), el('span', { class: 'spacer' })] : [];
  openModal(project ? 'Project settings' : 'Add project', [form], [...remove, cancelButton(), save],
    { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  (project ? name : folder).focus();
}
/** The prompt, rules and skills of one step */
export function openStep(project, step) {
  const own = project.steps[step];
  const name = STEP_NAMES[step];
  const prompt = el('textarea', { rows: 5, placeholder: `How the agent should do the ${name} step…` }, own.prompt);
  const rules = el('textarea', { rows: 5, placeholder: `Rules the ${name} step must follow…` }, own.rules);
  const builtIn = fold({ name: 'Built-in rules', iconName: 'info', count: '', open: false }, [el('p', { class: 'built-in-rules' }, S.stepRules[step])]);
  const skills = skillsField(own.skills, { rows: 10, help: `Sent only to the ${name} step in this project. They win over the built-in skills.` });
  const useBuiltIn = el('input', { type: 'checkbox', class: 'switch is-safe', checked: !!own.built_in_skills });
  const useBuiltInRow = el('label', { class: 'switch-row' },
    el('span', {}, el('span', { class: 'switch-title' }, 'Use built-in skills'),
      el('span', { class: 'help' }, `General practices for the ${name} step, about ${countTokens(S.builtInSkills[step]).toLocaleString('en')} tokens in every run. Everything you write wins over them.`)),
    useBuiltIn);
  const builtInSkills = fold({ name: 'Built-in skills', iconName: 'spark', count: '', open: false }, [el('p', { class: 'built-in-rules' }, S.builtInSkills[step])]);
  const body = () => ({ steps: { [step]: { prompt: prompt.value.trim(), rules: rules.value.trim(), skills: skills.value(), built_in_skills: useBuiltIn.checked } } });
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
    builtIn.node, skills.node, useBuiltInRow, builtInSkills.node);
  const initial = JSON.stringify(body());
  openModal(`${name} settings`, [form], [cancelButton(), save], { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  prompt.focus();
}
/** The agent, prompt, rules and skills of the assistant */
export function openAssistantSettings(project) {
  const own = project.assistant;
  const agent = agentSelect(own.agent_id);
  const prompt = el('textarea', { rows: 5, placeholder: 'How the assistant should help in this project…' }, own.prompt);
  const rules = el('textarea', { rows: 5, placeholder: 'Rules the assistant must follow…' }, own.rules);
  const skills = skillsField(own.skills, { rows: 10, help: 'Sent only to the assistant of this project.' });
  const builtIn = fold({ name: 'Built-in rules', iconName: 'info', count: '', open: false }, [el('p', { class: 'built-in-rules' }, S.assistantRules)]);
  const body = () => ({ assistant: { agent_id: Number(agent.value) || null, prompt: prompt.value.trim(), rules: rules.value.trim(), skills: skills.value() } });
  const save = el('button', { class: 'button is-link', type: 'submit', form: 'assistant-form' }, 'Save');
  const form = el('form', { id: 'assistant-form', class: 'form-stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (save.disabled) return;
    withLoading(save, async () => {
      await api('PUT', `/api/projects/${project.id}`, body());
      await reload('projects');
      if (form.isConnected) closeModal();
      toast('Assistant settings saved', 'is-success');
      document.dispatchEvent(new Event('settings-changed'));
    }).catch(() => {}); // api() already showed the reason
  } },
    field('AI agent', agent, { extra: el('p', { class: 'help' }, 'It only gets the tools of the board, whatever the permissions and extra arguments of the agent say. It cannot read files or run commands.') }),
    el('p', { class: 'help' }, 'Prompt, rules and skills apply from the next new chat.'),
    field('Prompt', prompt), field('Rules', rules, { extra: el('p', { class: 'help' }, 'Added to the built-in rules, which win when they disagree.') }),
    builtIn.node, skills.node);
  const initial = JSON.stringify(body());
  openModal('Assistant settings', [form], [cancelButton(), save], { cls: 'is-wide', guard: () => JSON.stringify(body()) !== initial });
  agent.focus();
}
async function deleteProject(project) {
  if (!await askConfirm(`Delete "${project.name}" with all its tasks, results, messages and attachments? This cannot be undone. The folder on disk is not deleted. Type the project name to confirm.`, 'Delete project', project.name)) return;
  await api('DELETE', `/api/projects/${project.id}`);
  closeModal();
  closeTask(true);
  await reload('projects');
  await selectProject(null);
}

// ---------- Knowledge of a project and skills of a step ----------
/** A rough count: about 4 plain characters per token, and fewer for accented letters and other scripts */
const countTokens = (text) => Math.ceil([...text].reduce((sum, c) => sum + (c.charCodeAt(0) < 128 ? 0.25 : 0.7), 0));
/** A large text with its token count. more: what stands below it */
function longField(label, value, { rows, placeholder, help, more }) {
  const input = el('textarea', { rows, placeholder }, value);
  const count = el('p', { class: 'help', 'aria-live': 'polite' });
  const show = () => {
    const tokens = countTokens(input.value.trim());
    count.textContent = tokens ? `About ${tokens.toLocaleString('en')} tokens in every run that receives it.` : 'Empty: nothing is sent.';
  };
  input.addEventListener('input', show);
  show();
  return { node: field(label, input, { extra: el('div', {}, el('p', { class: 'help' }, help), count, more) }), value: () => input.value.trim() };
}
const skillsField = (value, { rows, help }) => longField('Skills', value, { rows, help, placeholder: 'Paste or write the skills here, in Markdown…' });

const DOCUMENTS = {
  business: { name: 'Business', help: 'What the system does for its users, its terms, flows and rules.' },
  architecture: { name: 'Architecture', help: 'How the system is built and where new code belongs.' },
  coding_style: { name: 'Coding Style', help: 'The conventions the code follows, with good examples and commands.' },
};
/** The documents the steps receive. changes() has only what the user changed, so a document applied meanwhile is not overwritten. */
function knowledgePane(documents) {
  const editors = Object.entries(DOCUMENTS).map(([kind, { name, help }]) => documentEditor(
    documents.find((d) => d.kind === kind) || { kind, name, content: '', steps: S.researchPrompt.kinds.project[kind].steps }, { rows: 8, help }));
  const guides = documents.filter((d) => d.kind === 'skill').map((d) => {
    const editor = documentEditor(d, { rows: 10, help: 'Clear the text to delete this guide.' });
    return { ...editor, node: fold({ name: d.name, iconName: 'spark', count: d.steps.map((s) => STEP_NAMES[s]).join(', ') || 'Not sent', open: false }, [editor.node]).node };
  });
  const node = el('div', { class: 'form-stack' },
    el('p', { class: 'help' }, 'What the agents should know about this project. Write it here, or let an agent propose it with Research at the top of the board. Where it disagrees with the code, the agents trust the code.'),
    editors.map((e) => e.node),
    guides.length ? el('div', {}, el('div', { class: 'label' }, 'Skill guides'), el('p', { class: 'help' }, 'Guides from Research for work that comes back often.'), guides.map((e) => e.node)) : null);
  return { node, changes: () => [...editors, ...guides].map((e) => e.change()).filter(Boolean) };
}
function documentEditor(d, { rows, help }) {
  const boxes = STEPS.map((step) => el('input', { type: 'checkbox', value: step, checked: d.steps.includes(step) }));
  const text = longField(d.name, d.content, { rows, help, placeholder: 'Paste or write it here, in Markdown…',
    more: el('div', { class: 'knowledge-steps', role: 'group', 'aria-label': `Steps that receive ${d.name}` }, el('span', { class: 'muted' }, 'Sent to'), boxes.map((box) => el('label', {}, box, STEP_NAMES[box.value]))) });
  const saved = text.value();
  const change = () => {
    const content = text.value(), steps = boxes.filter((b) => b.checked).map((b) => b.value);
    const isSame = content === saved && (!content || steps.join() === d.steps.join()); // the steps of an empty text do not matter
    return isSame ? null : { kind: d.kind, name: d.name, content, steps };
  };
  return { node: text.node, change };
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
