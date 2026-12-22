// Editor for AI agents: item list on the left, form on the right
import { S, reload, reloadAll } from './store.js';
import { $, el, icon, api, field, withLoading, toast, openModal, askConfirm, requiredField, submitOnEnter, isModalOpen, requestCloseModal } from './ui.js';
import { fixSteps, openAgentCheck } from './agent-check.js';

/**
 * cfg: { title, noun, key (list in S), url, blank(), form(item) -> { form, focus, label(), sub(), body(), validate(), shown? },
 *        deleteNote?(item), tool? (extra button above the list),
 *        test?(item, body) (request that tests the settings in the form) }
 * With test, the form also has testKey() (changes with the settings that matter) and showTest(live, retry) -> { icon, cls, label } or null.
 * A test runs after such a setting changes, and after saving settings that have no result yet.
 */
function openEditor(cfg) {
  const noun = cfg.noun.toLowerCase();
  const search = el('input', { class: 'input is-small', type: 'search', placeholder: 'Search', 'aria-label': `Search ${noun}s` });
  const items = el('div', { class: 'role-items' });
  const pane = el('div', { class: 'role-pane' });
  let active = null;
  const add = el('button', { class: 'button is-quiet', onclick: () => {
    const entry = createEntry(cfg.blank());
    entries.unshift(entry);
    search.value = '';
    select(entry); renderList();
    entry.view.focus.focus();
  } }, icon('plus'), el('span', {}, `Add ${noun}`));

  function createEntry(item) {
    const entry = { item, dirty: false, view: null, live: null, seq: 0 };
    const name = el('span', { class: 'role-name' }), sub = el('span', { class: 'role-sub' });
    const status = el('span', { class: 'role-status' });
    entry.node = el('button', { class: 'role-item', onclick: () => select(entry) }, name, sub, cfg.test ? status : null);
    entry.refresh = () => {
      name.textContent = entry.view.label() || `New ${noun}`;
      sub.textContent = [entry.view.sub(), entry.dirty && 'Unsaved'].filter(Boolean).join(' · ');
      entry.node.classList.toggle('is-dirty', entry.dirty);
      const state = entry.view.showTest?.(entry.live, () => testEntry(entry));
      status.replaceChildren(...(state ? [icon(state.icon, state.cls)] : []));
      status.title = state?.label || '';
    };
    entry.save = el('button', { class: 'button is-link', onclick: () => saveEntry(entry) }, 'Save');
    entry.del = el('button', { class: 'button is-danger is-outlined foot-left', onclick: () => removeEntry(entry) });
    setItem(entry, item);
    return entry;
  }
  function setItem(entry, item) {
    entry.item = item; entry.dirty = false; entry.live = null; entry.seq++;
    entry.view = cfg.form(item);
    entry.view.form.addEventListener('input', () => { entry.dirty = true; entry.refresh(); });
    if (cfg.test) watchSettings(entry);
    entry.view.form.addEventListener('submit', (e) => { e.preventDefault(); if (!entry.save.disabled) saveEntry(entry); });
    entry.del.textContent = item.id ? `Delete ${noun}` : 'Discard';
    entry.refresh();
  }
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const shown = entries.filter((x) => !q || x.view.label().toLowerCase().includes(q));
    const fresh = shown.filter((x) => !x.item.id);
    const saved = shown.filter((x) => x.item.id);
    items.replaceChildren(...fresh.map((x) => x.node), ...saved.map((x) => x.node));
  }
  function select(entry) {
    active = entry;
    entries.forEach((x) => x.node.classList.toggle('is-active', x === entry));
    pane.replaceChildren(entry ? entry.view.form : el('p', { class: 'empty' }, `No ${noun}s yet.`));
    pane.scrollTop = 0;
    const close = el('button', { class: 'button', 'data-close': 'modal' }, 'Close');
    $('#modal-foot').replaceChildren(...(entry ? [entry.del, close, entry.save] : [close]));
    entry?.view.shown?.();
  }
  /** live: { testing } during a test, then its result. null: only the saved result counts. */
  async function testEntry(entry) {
    const seq = ++entry.seq;
    entry.live = { testing: true };
    entry.refresh();
    let result = null;
    try {
      result = await cfg.test(entry.item, entry.view.body());
      await reload(cfg.key);
      // Every row, because the first agent that works also becomes the default. Edits in the forms are kept.
      for (const x of entries) Object.assign(x.item, S[cfg.key].find((s) => s.id === x.item.id));
    } catch { /* api() already showed the reason */ }
    if (seq === entry.seq) entry.live = result; // else the settings changed during the test
    entries.forEach((x) => x.refresh());
  }
  /** The settings changed: drop the old result, and test once the user stops choosing */
  function watchSettings(entry) {
    const { view } = entry;
    let key = view.testKey(), tested = key;
    view.form.addEventListener('input', () => {
      if (view.testKey() === key) return;
      key = view.testKey(); entry.live = null; entry.seq++;
      entry.refresh();
    });
    view.form.addEventListener('change', () => {
      if (key === tested) return;
      tested = key;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => { if (view === entry.view && view.needsTest()) testEntry(entry); }, 500);
    });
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
    await settingsChanged();
    setItem(entry, saved);
    entries.sort((a, b) => !!a.item.id - !!b.item.id || position(a) - position(b));
    renderList();
    if (active === entry) select(entry);
    toast(message, 'is-success');
    if (cfg.test && entry.view.needsTest()) testEntry(entry);
  }
  async function removeEntry(entry) {
    const { item } = entry;
    if (item.id) {
      if (!await askConfirm([`Delete ${noun} "${item.name}"?`, cfg.deleteNote?.(item)].filter(Boolean).join(' '))) return;
      await api('DELETE', `${cfg.url}/${item.id}`);
      await settingsChanged();
    }
    entries = entries.filter((x) => x !== entry);
    renderList();
    select(entries[0]);
  }
  const position = (entry) => S[cfg.key].findIndex((x) => x.id === entry.item.id);

  search.oninput = renderList;
  let entries = S[cfg.key].map(createEntry);
  openModal(cfg.title, [el('div', { class: 'role-list' }, el('div', { class: 'role-tools' }, search, add, cfg.tool), items), pane], [],
    { cls: 'is-roles', guard: () => entries.some((x) => x.dirty) });
  renderList();
  select(entries[0]);
}
/** Reload the lists and let the board refresh its names */
async function settingsChanged() {
  await reloadAll();
  document.dispatchEvent(new Event('settings-changed'));
}

// ---- AI agents: Claude or Antigravity with a model, effort and permissions ----
export const openAgents = () => openEditor({
  title: 'AI Agents', noun: 'Agent', key: 'agents', url: '/api/agents',
  blank: () => ({ name: '', type: 'claude', command: 'claude', model: 'opus', effort: '', extra_args: '', auto_approve: 1, lean: 1 }),
  form: agentForm,
  // Saved settings are tested by id, which also allows a command that was just typed and saved
  test: (a, body) => (a.id && Object.keys(body).every((k) => typeof body[k] === 'boolean' || body[k].trim() === a[k])
    ? api('POST', `/api/agents/${a.id}/check`) : api('POST', '/api/agents/test', body)),
  tool: el('button', { class: 'button is-quiet', onclick: async () => {
    await requestCloseModal();
    if (!isModalOpen()) openAgentCheck(); // still open: the user keeps editing
  } }, icon('check'), el('span', {}, 'Check agents')),
  deleteNote: () => 'Tasks that chose it will use the agent of their project.',
});
// The default command is also the first part of the automatic name
const CLI_NAMES = { claude: 'Claude', antigravity: 'Antigravity' };
const DEFAULT_COMMANDS = { claude: 'claude', antigravity: 'agy' };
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
function agentForm(a) {
  const type = el('select', {}, Object.entries(CLI_NAMES).map(([k, v]) => el('option', { value: k, selected: k === a.type }, v)));
  const model = el('select');
  const effort = el('select');
  let groups = [];
  const custom = el('input', { class: 'input custom-model hidden', placeholder: 'Model name', 'aria-label': 'Custom model name' });
  const command = el('input', { value: a.command, placeholder: 'Command name or absolute path' });
  const extra = el('input', { value: a.extra_args || '', placeholder: 'Optional CLI flags' });
  const auto = el('input', { type: 'checkbox', class: 'switch', checked: !!a.auto_approve });
  const lean = el('input', { type: 'checkbox', class: 'switch is-safe', checked: !!a.lean });
  const testResult = el('div', { class: 'agent-test', 'aria-live': 'polite' });
  const autoName = el('div', { class: 'auto-name' });
  const commandField = requiredField('Command', command, 'Command is required');
  const effortField = field('Effort', effort);

  const current = () => (model.value === CUSTOM_MODEL
    ? groupModels(type.value, [{ id: custom.value.trim(), label: '' }])[0]
    : groups.find((g) => g.id === model.value)) || { id: '', variants: null };
  const modelValue = () => { const m = current(); return m.variants ? m.variants.get(effort.value) : m.id; };
  const effortValue = () => (current().variants ? '' : effort.value);
  // Keep the saved name (it may carry a numeric suffix) until CLI, model or effort changes
  const label = () => (a.id && type.value === a.type && modelValue() === (a.model || '') && effortValue() === (a.effort || '')
    ? a.name : [DEFAULT_COMMANDS[type.value], modelValue() || 'default', effortValue()].filter(Boolean).join('_'));
  const showName = () => { autoName.textContent = label(); };
  function fillEfforts(wanted) {
    const { variants } = current();
    const levels = ['', ...Object.keys(EFFORTS)].filter((k) => !variants || variants.has(k));
    effort.replaceChildren(...levels.map((k) => el('option', { value: k }, EFFORTS[k] || 'CLI default')));
    effort.value = [wanted, '', 'medium'].find((k) => levels.includes(k)) ?? levels[0];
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
  const leanRow = el('label', { class: 'switch-row' },
    el('span', {}, el('span', { class: 'switch-title' }, 'Save tokens'),
      el('span', { class: 'help' }, 'Claude starts without the MCP servers (Figma, Laravel Boost…) and skills installed on this computer. Turn it off if a step needs them.')),
    lean);
  const showLean = () => leanRow.classList.toggle('hidden', type.value !== 'claude'); // Antigravity has no such option
  showLean();
  type.addEventListener('input', () => {
    showLean();
    if (!command.value || Object.values(DEFAULT_COMMANDS).includes(command.value)) command.value = DEFAULT_COMMANDS[type.value];
    custom.classList.add('hidden'); custom.value = '';
    const same = type.value === a.type;
    updateModels(same ? a.model || '' : '', same ? a.effort : '');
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
  fillModels([], a.model || '', a.effort); showName();
  const testKey = () => JSON.stringify([type.value, command.value.trim(), modelValue(), effortValue(), extra.value.trim()]);
  const savedKey = testKey();
  const isSaved = () => !!a.id && testKey() === savedKey;
  let loaded = false;

  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      el('div', { class: 'form-grid is-three' }, field('Agent', type), field('Model', model, { extra: custom }), effortField),
      el('div', { class: 'field' }, el('div', { class: 'label' }, 'Name (automatic)'), autoName),
      el('div', { class: 'form-grid' }, commandField.node, field('Extra arguments', extra)),
      el('label', { class: 'switch-row' },
        el('span', {}, el('span', { class: 'switch-title' }, 'Auto-approve permissions'),
          el('span', { class: 'help' }, 'Every step using this agent edits files and runs commands without any permission check. Turn it off for projects you do not trust.')),
        auto),
      leanRow,
      testResult,
      submitOnEnter()),
    focus: type,
    label,
    sub: () => [CLI_NAMES[type.value], a.is_preferred && 'Default', auto.checked && 'Auto-approve'].filter(Boolean).join(' · '),
    body: () => ({ type: type.value, model: modelValue(), effort: effortValue(), command: command.value, extra_args: extra.value, auto_approve: auto.checked, lean: lean.checked }),
    validate: () => {
      if (model.value === CUSTOM_MODEL && !custom.value.trim()) { custom.classList.add('is-danger'); custom.focus(); return false; }
      return commandField.validate();
    },
    testKey,
    needsTest: () => !(model.value === CUSTOM_MODEL && !custom.value.trim()) && !(isSaved() && a.works !== null),
    showTest: (live, retry) => {
      const works = live ? live.ok : isSaved() && a.works !== null ? !!a.works : null;
      const again = (text) => el('button', { class: 'button is-small', type: 'button', onclick: retry }, text);
      if (live?.testing) {
        testResult.replaceChildren(el('p', { class: 'help' }, 'Testing…'));
        return { icon: 'loading', cls: 'is-checking', label: 'Testing' };
      }
      if (works) {
        testResult.replaceChildren(el('p', { class: 'help is-success' }, 'This agent works.'));
        return { icon: 'check', cls: 'is-ok', label: 'Working' };
      }
      if (works === false) {
        testResult.replaceChildren(el('p', { class: 'help is-danger' }, live ? fixSteps(live) : 'This agent did not work in its last test.'),
          live ? el('pre', {}, live.error) : '', again('Try again'));
        return { icon: 'warning', cls: 'is-failed', label: 'Not working' };
      }
      testResult.replaceChildren(...(live?.skipped ? [el('p', { class: 'help' }, 'Save to test this command.')]
        : isSaved() ? [el('p', { class: 'help' }, 'Not tested yet.'), again('Test now')] : []));
      return null;
    },
    shown: () => { if (!loaded) { loaded = true; updateModels(model.value === CUSTOM_MODEL ? '' : modelValue(), effort.value); } },
  };
}
