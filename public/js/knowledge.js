// The Knowledge dialog of a project: lets an agent study the folder, and reviews the documents it wrote
import { S, STEPS, STEP_NAMES, byId, reload } from './store.js';
import { $, el, icon, api, field, withLoading, toast, fold, askConfirm, openModal } from './ui.js';

const KINDS = {
  business: { name: 'Business', icon: 'book', help: 'What the system does, its terms and rules' },
  architecture: { name: 'Architecture', icon: 'server', help: 'How it is built and where code belongs' },
  coding_style: { name: 'Coding Style', icon: 'code', help: 'The conventions the code really follows' },
  rules: { name: 'Rules', icon: 'list', help: 'What the step must always or never do' },
  skill: { name: 'Skills', icon: 'spark', help: 'Guides for work that comes back often' },
};
const PROJECT_KINDS = ['business', 'architecture', 'coding_style'];
const STEP_KINDS = ['rules', 'skill'];
const STEP_ICONS = { plan: 'list', coding: 'code', review: 'eye', test: 'flask' };
/** A part is the project or one step */
const PARTS = ['project', ...STEPS];
const PROMPT_EXAMPLES = {
  project: 'What the code does not show, e.g. an approved order can no longer be changed…',
  plan: 'e.g. every plan must name the screens it affects…',
  coding: 'e.g. do not add packages without asking…',
  review: 'e.g. always check permissions on new endpoints…',
  test: 'e.g. use the in-memory database for tests…',
};
const partName = (key) => (key === 'project' ? 'Project' : STEP_NAMES[key]);
const partIcon = (key) => (key === 'project' ? 'folder' : STEP_ICONS[key]);
const isOfProject = (d) => PROJECT_KINDS.includes(d.kind);
const STATES = {
  running: { icon: 'loading', cls: 'is-running', label: 'is researching' },
  done: { icon: 'check', cls: 'is-done', label: 'finished researching' },
  error: { icon: 'warning', cls: 'is-error', label: 'did not finish researching' },
  stopped: { icon: 'stop', cls: '', label: 'was stopped researching' },
};
let open = null; // the dialog on screen: { projectId, node, onRun(run), load() }

export function openKnowledge(project) {
  const node = el('div', { class: 'form-stack knowledge' });
  const url = `/api/projects/${project.id}/knowledge`;
  const edits = new Map(); // document id -> { content, steps } that is not applied yet
  const opened = new Set(); // documents shown open
  let data = { run: null, documents: [] };
  let logOpen = false;
  let tab = 'project'; // the part on screen
  const isRunning = () => data.run?.state === 'running';

  // ---- One form per part. They all stay in memory, so what was chosen and typed is kept ----
  const forms = Object.fromEntries(PARTS.map((key) => [key, createForm(key)]));
  function createForm(key) {
    const choices = (key === 'project' ? PROJECT_KINDS : STEP_KINDS).map((kind) => ({ kind, box: el('input', { type: 'checkbox', checked: true, onchange: showBuiltIn }) }));
    const creates = (kind) => ({ rules: `Creates the Rules of the ${STEP_NAMES[key]} step`, skill: `Creates up to 8 guides for ${STEP_NAMES[key]}` })[kind]
      || `Creates 1 document for ${S.researchPrompt.kinds[key][kind].steps.map((s) => STEP_NAMES[s]).join(', ')}`;
    const builtIn = el('p', { class: 'built-in-rules' });
    /** The fixed prompt of what is chosen now */
    function showBuiltIn() {
      const { opening, kinds, closing } = S.researchPrompt;
      builtIn.textContent = [opening, ...choices.filter((c) => c.box.checked).map((c) => kinds[key][c.kind].text), closing].join('\n\n');
    }
    showBuiltIn();
    const agentId = project.steps[key === 'project' ? 'plan' : key].agent_id;
    const agent = el('select', {}, S.agents.map((a) => el('option', { value: a.id, selected: a.id === agentId }, a.name)));
    const prompt = el('textarea', { rows: 3, placeholder: PROMPT_EXAMPLES[key] });
    const research = el('button', { class: 'button is-link is-small', type: 'button', onclick: () => withLoading(research, () => generate(key)).catch(() => { }).finally(renderRun) }, icon('sparkles'), el('span', {}, 'Research'));
    const node = el('div', { class: 'form-stack' },
      el('div', { class: 'knowledge-kinds', role: 'group', 'aria-label': 'What to research' }, choices.map(({ kind, box }) => el('label', { class: 'knowledge-kind' }, box, el('span', {}, el('b', {}, KINDS[kind].name), el('span', { class: 'muted' }, KINDS[kind].help), el('span', { class: 'muted' }, creates(kind)))))),
      field('AI agent', agent),
      field('Prompt', prompt),
      fold({ name: 'Built-in prompt', iconName: 'info', count: 'For what is chosen', open: false }, [builtIn]).node);
    return { choices, agent, prompt, research, node };
  }
  const stop = el('button', { class: 'button is-danger is-outlined is-small', type: 'button', onclick: () => withLoading(stop, () => api('POST', `${url}/stop`)).catch(() => { }) }, icon('stop'), el('span', {}, 'Stop'));
  const status = el('div', { class: 'knowledge-run' });
  const tabBar = el('div', { class: 'form-tabs', role: 'tablist', 'aria-label': 'Parts' });
  const list = el('div', { class: 'knowledge-list' });
  const panel = el('div', { class: 'form-stack', role: 'tabpanel' });

  async function generate(part) {
    const { choices, agent, prompt } = forms[part];
    const kinds = choices.filter((c) => c.box.checked).map((c) => c.kind);
    if (!kinds.length) return toast('Choose what to research');
    const affected = data.documents.filter((d) => kinds.includes(d.kind) && (part === 'project' || d.steps.includes(part)));
    const names = (list) => list.map((d) => d.name).join(', ');
    const edited = affected.filter((d) => edits.has(d.id));
    if (edited.length) return toast(`Apply or undo your changes first: ${names(edited)}`);
    const waiting = affected.filter((d) => d.draft !== null);
    if (waiting.length && !await askConfirm(`These drafts are not applied yet: ${names(waiting)}. The agent updates them and may replace them. Continue?`, 'Research')) return undefined;
    show(await api('POST', `${url}/generate`, {
      kinds, agent_id: Number(agent.value), prompt: prompt.value, ...(part === 'project' ? {} : { rule_steps: [part], skill_steps: [part] }),
    }));
  }

  // ---- Apply or delete the drafts of the part whose tab is shown ----
  const footerButton = (attrs, action, ...children) => {
    const button = el('button', { type: 'button', ...attrs, onclick: () => withLoading(button, action).catch(() => { }).finally(renderFooter) }, ...children);
    return button;
  };
  const apply = footerButton({ class: 'button is-link' }, applyDocuments);
  const cleanLabel = el('span');
  const clean = footerButton({ class: 'button is-quiet is-del' }, cleanDrafts, icon('trash'), cleanLabel);
  const drafts = () => documentsOf(tab).filter((d) => d.draft !== null);
  const pending = () => documentsOf(tab).filter((d) => d.draft !== null || edits.has(d.id));
  function renderFooter() {
    const count = pending().length;
    apply.textContent = `Apply ${partName(tab)} (${count})`;
    apply.disabled = isRunning() || !count;
    cleanLabel.textContent = `Clean ${partName(tab)} drafts`;
    clean.disabled = isRunning();
    clean.classList.toggle('hidden', !drafts().length);
  }
  async function cleanDrafts() {
    const documents = drafts();
    const kept = documents.some((d) => d.content !== null) ? ' The versions in use stay.' : '';
    if (!await askConfirm(`Delete all ${documents.length} drafts: ${documents.map((d) => d.name).join(', ')}?${kept}`, 'Delete drafts')) return;
    let result = data;
    try {
      for (const d of documents) {
        result = await api('DELETE', `${url}/${d.id}/draft`);
        edits.delete(d.id);
      }
      toast('Drafts deleted', 'is-success');
    } finally {
      show(result);
    }
  }
  async function applyDocuments() {
    const documents = pending();
    const label = `Apply ${partName(tab)}`;
    const replaced = documents.filter((d) => d.content !== null).map((d) => d.name);
    if (!await askConfirm(`Apply ${documents.map((d) => d.name).join(', ')}?${replaced.length ? ` This replaces the version in use of: ${replaced.join(', ')}.` : ''}`, label)) return;
    let result = data;
    try {
      for (const d of documents) {
        const { content, steps } = edits.get(d.id) || { content: d.draft, steps: d.steps };
        result = await api('PUT', `${url}/${d.id}`, { content, steps });
        edits.delete(d.id);
      }
      toast(`${documents.length} applied`, 'is-success');
    } finally {
      show(result); // after an error, the ones before it are applied
      if (documents.some((d) => d.kind === 'rules')) await reload('projects');
    }
  }

  // ---- Run ----
  const partsOf = (run) => PARTS.filter((key) => (key === 'project' ? PROJECT_KINDS.some((k) => run.kinds.includes(k)) : STEP_KINDS.some((k) => run.kinds.includes(k) && run.targets[k].includes(key))));
  function renderRun() {
    const { run } = data;
    const isHere = !!run && partsOf(run).includes(tab);
    for (const key of PARTS) forms[key].research.disabled = isRunning();
    stop.classList.toggle('hidden', !isRunning() || !isHere);
    if (!isHere) return status.replaceChildren(isRunning() ? el('p', { class: 'muted' }, `The agent is researching ${partsOf(run).map(partName).join(', ')}. This part can start when it finishes.`) : '');
    const s = STATES[run.state];
    const log = el('div', { class: 'knowledge-log' }, run.log.map((l) => el('div', { class: `msg ${l.role}` }, l.content)));
    status.replaceChildren(
      el('div', { class: `knowledge-state ${s.cls}` }, icon(s.icon), el('span', {}, `${run.agent_name} ${s.label} ${partName(tab)}`)),
      run.error ? el('div', { class: 'msg error' }, run.error) : '',
      run.note ? el('p', { class: 'muted' }, run.note) : '',
      run.log.length ? fold({ name: 'Run log', iconName: 'list', count: run.log.length, open: logOpen, onToggle: (o) => { logOpen = o; log.scrollTop = log.scrollHeight; } }, [log]).node : '');
    log.scrollTop = log.scrollHeight;
  }

  // ---- Documents ----
  /** A skill of several steps is shown in each of them. Only one tab is in the page, so there is one editor for it. */
  const isOf = (d, key) => (isOfProject(d) || !d.steps.length ? key === 'project' : d.steps.includes(key)); // a skill sent to no step stays reachable
  const documentsOf = (key) => data.documents.filter((d) => isOf(d, key));
  /** Everything below the tabs belongs to one part */
  function renderPart() {
    const { node: form, research } = forms[tab];
    panel.replaceChildren(form, el('div', { class: 'knowledge-actions' }, research, stop), status, el('h3', { class: 'label' }, `${partName(tab)} documents`), list);
    renderRun(); renderDocuments();
  }
  function renderTabs() {
    const busy = isRunning() ? partsOf(data.run) : [];
    tabBar.replaceChildren(...PARTS.map((key) => {
      const documents = documentsOf(key);
      const drafts = documents.filter((d) => d.draft !== null).length;
      return el('button', { class: `step-tab ${key === tab ? 'is-active' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(key === tab), onclick: () => { tab = key; renderPart(); } },
        icon(busy.includes(key) ? 'loading' : partIcon(key), busy.includes(key) ? 'is-busy' : ''), partName(key),
        documents.length ? el('span', { class: `fold-count ${drafts ? 'has-drafts' : ''}`, title: drafts ? `${drafts} to review` : 'All applied' }, String(documents.length)) : null);
    }));
  }
  function renderDocuments() {
    renderTabs(); renderFooter();
    const documents = documentsOf(tab);
    const name = STEP_NAMES[tab];
    const received = tab === 'project' ? [] : data.documents.filter((d) => isOfProject(d) && d.content !== null && d.steps.includes(tab)).map((d) => d.name);
    const isAsked = isRunning() && partsOf(data.run).includes(tab);
    list.replaceChildren(
      ...documents.map(documentNode),
      documents.length ? '' : el('p', { class: 'muted' }, isAsked ? 'The agent is working on this. The drafts appear here when it finishes.' : tab === 'project' ? 'No business, architecture or coding style yet.' : `No rules or skills for ${name} yet.`),
      received.length ? el('p', { class: 'help' }, `${name} also receives from the project: ${received.join(', ')}.`) : '');
  }
  function documentNode(d) {
    const saved = { content: d.draft ?? d.content, steps: d.steps };
    const shown = edits.get(d.id) || saved;
    const isDraft = d.draft !== null;
    const locked = isRunning();
    const text = el('textarea', { class: 'textarea doc-editor', rows: 14, 'aria-label': d.name, spellcheck: 'false', disabled: locked, oninput: edited });
    text.value = shown.content;
    const steps = STEPS.map((step) => el('input', { type: 'checkbox', value: step, checked: shown.steps.includes(step), disabled: locked, onchange: edited }));
    const act = (button, path) => withLoading(button, async () => {
      const result = await api('DELETE', `${url}/${d.id}${path}`);
      edits.delete(d.id);
      if (d.kind === 'rules') await reload('projects'); // they are also shown in the settings of the step
      show(result);
    }).catch(() => { }); // api() already showed the reason
    const current = () => ({ content: text.value, steps: steps.filter((b) => b.checked).map((b) => b.value) });
    const undo = el('button', { class: 'button is-small', type: 'button', onclick: () => { edits.delete(d.id); renderDocuments(); } }, 'Undo changes');
    const discard = el('button', {
      class: 'button is-small is-quiet is-del', type: 'button', title: 'Delete this draft', 'aria-label': `Delete the draft of ${d.name}`, onclick: async () => {
        if (await askConfirm(`Delete the draft of "${d.name}"?${d.content === null ? '' : ' The version in use stays.'}`)) act(discard, '/draft');
      }
    }, icon('trash'));
    const remove = el('button', {
      class: 'button is-small is-quiet is-del', type: 'button', onclick: async () => {
        if (await askConfirm(`Delete "${d.name}"? The steps will no longer receive it.`)) act(remove, '');
      }
    }, icon('trash'), el('span', {}, 'Delete document'));
    function edited() {
      const now = current();
      if (now.content === saved.content && now.steps.join() === saved.steps.join()) edits.delete(d.id);
      else edits.set(d.id, now);
      renderButtons(); renderFooter();
    }
    function renderButtons() {
      undo.classList.toggle('hidden', !edits.has(d.id));
      discard.disabled = remove.disabled = locked;
    }
    renderButtons();
    return fold({
      name: d.name, iconName: KINDS[d.kind].icon, open: opened.has(d.id),
      count: !isDraft ? 'Applied' : d.content === null ? 'Draft' : 'Applied, new draft',
      onToggle: (o) => { o ? opened.add(d.id) : opened.delete(d.id); },
      action: isDraft ? discard : null,
    }, [
      text,
      isDraft && d.content !== null ? fold({ name: 'Version in use', iconName: 'eye', count: '', open: false }, [el('p', { class: 'built-in-rules' }, d.content)]).node : null,
      d.kind === 'rules' ? el('p', { class: 'help' }, `Applied rules are the Rules in the settings of the ${STEP_NAMES[d.steps[0]]} column.`)
        : el('div', { class: 'knowledge-steps' }, el('span', { class: 'muted' }, 'Sent to'), steps.map((box) => el('label', {}, box, STEP_NAMES[box.value]))),
      el('div', { class: 'knowledge-actions' }, d.content === null ? null : remove, el('span', { class: 'spacer' }), undo),
    ]).node;
  }

  function show(next) {
    data = next;
    renderRun(); renderDocuments();
  }
  const load = async () => {
    show(await api('GET', url));
    for (const key of data.run ? partsOf(data.run) : []) forms[key].prompt.value ||= data.run.prompt;
  };
  open = {
    projectId: project.id, node, load,
    onRun: (run) => {
      const ended = run.state !== 'running';
      data = { ...data, run };
      if (ended) load().catch(() => { });
      else renderRun();
    },
  };
  node.append(tabBar, panel);
  renderPart();
  load().then(() => { // come back to the part that is being researched
    if (isRunning()) { [tab] = partsOf(data.run); renderPart(); }
  }).catch(() => { });
  openModal(`Knowledge of ${project.name}`, [node], [clean, el('span', { class: 'spacer' }), el('button', { class: 'button', type: 'button', 'data-close': 'modal' }, 'Close'), apply], { cls: 'is-wide', guard: () => edits.size > 0 });
}

const onScreen = () => open?.node.isConnected && $('#modal').classList.contains('is-active');
export function onKnowledge({ project_id: projectId, run }) {
  if (onScreen() && open.projectId === projectId) return open.onRun(run);
  const project = byId(S.projects, projectId);
  if (!project || run.state === 'running' || run.state === 'stopped') return undefined;
  return run.state === 'done' ? toast(`The knowledge of "${project.name}" is ready to review`, 'is-success') : toast(`The knowledge of "${project.name}" is incomplete. Open Knowledge to see why`);
}
/** Catch up after the connection was lost */
export const syncKnowledge = () => { if (onScreen()) open.load().catch(() => { }); };
