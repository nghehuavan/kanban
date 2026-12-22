// Editors for skills and AI agents: item list on the left, form on the right
import { S, STEP_NAMES, reload, reloadAll, stepsWith } from './store.js';
import { $, el, icon, api, field, autoGrow, withLoading, toast, openModal, askConfirm, requiredField, submitOnEnter, fold } from './ui.js';

/**
 * cfg: { title, noun, key (list in S), url, blank(), form(item) -> { form, focus, label(), sub(), body(), validate(), shown? },
 *        sections?() -> [{ name, has(item), icon?, remove? }], deleteNote?(item) }
 * Sections with an icon are shown as collapsible groups.
 * Items with is_default cannot be deleted; their button restores the original content instead.
 */
function openEditor(cfg) {
  const noun = cfg.noun.toLowerCase();
  const search = el('input', { class: 'input is-small', type: 'search', placeholder: 'Search', 'aria-label': `Search ${noun}s` });
  const items = el('div', { class: 'role-items' });
  const pane = el('div', { class: 'role-pane' });
  const collapsed = new Set(); // names of the closed sections
  let active = null;
  const add = el('button', { class: 'button is-quiet', onclick: () => {
    const entry = createEntry(cfg.blank());
    entries.unshift(entry);
    search.value = '';
    select(entry); renderList();
    entry.view.focus.focus();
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
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const shown = entries.filter((x) => !q || x.view.label().toLowerCase().includes(q));
    const fresh = shown.filter((x) => !x.item.id);
    const saved = shown.filter((x) => x.item.id);
    const sections = cfg.sections?.() || [{ has: () => true }];
    items.replaceChildren(...fresh.map((x) => x.node), ...sections.flatMap((s) => {
      const nodes = saved.filter((x) => s.has(x.item)).map((x) => x.node);
      if (!nodes.length && (q || !s.remove)) return [];
      const remove = !nodes.length && s.remove
        ? el('button', { class: 'button is-small is-quiet is-del', title: 'Delete group', 'aria-label': `Delete group ${s.name}`, onclick: async () => { await s.remove(); renderList(); } }, icon('trash')) : null;
      if (s.icon) {
        return [fold({
          name: s.name, iconName: s.icon, count: nodes.length, action: remove, open: !!q || !collapsed.has(s.name),
          onToggle: (open) => { if (!q) open ? collapsed.delete(s.name) : collapsed.add(s.name); },
        }, nodes).node];
      }
      return [...(s.name ? [el('div', { class: 'role-section' }, s.name, remove)] : []), ...nodes];
    }));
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
    collapsed.delete(cfg.sections?.().find((s) => s.has(saved))?.name); // keep the saved item visible
    renderList();
    if (active === entry) select(entry);
    toast(message, 'is-success');
  }
  async function removeEntry(entry) {
    const { item } = entry;
    if (item.is_default) {
      if (!await askConfirm(`Restore the original content of "${item.name}"? Your changes will be lost.`, 'Reset')) return;
      await applySaved(entry, await api('PUT', `${cfg.url}/${item.id}`, { reset: true }), `${cfg.noun} reset`);
      return;
    }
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
  openModal(cfg.title, [el('div', { class: 'role-list' }, el('div', { class: 'role-tools' }, search, add), items), pane], [],
    { cls: 'is-roles', guard: () => entries.some((x) => x.dirty) });
  renderList();
  select(entries[0]);
}
/** Reload the lists and let the board refresh its names */
async function settingsChanged() {
  await reloadAll();
  document.dispatchEvent(new Event('settings-changed'));
}

// ---- Skills ----
export const groupOptions = (selected) => S.groups.map((g) => el('option', { value: g.id, selected: g.id === selected }, g.name));

const GROUP_ICONS = {
  Plan: 'list', Coding: 'code', Review: 'eye', Test: 'flask',
  Frontend: 'monitor', Backend: 'server', Database: 'database', Mobile: 'phone',
};
export const groupIcon = (group) => (group.is_default && GROUP_ICONS[group.name]) || 'folder';

export const openSkills = () => openEditor({
  title: 'Skills', noun: 'Skill', key: 'skills', url: '/api/skills',
  blank: () => ({ name: '', group_id: S.groups[0].id, content: '' }),
  sections: () => S.groups.map((g) => ({
    name: g.name,
    icon: groupIcon(g),
    has: (s) => s.group_id === g.id,
    remove: g.is_default ? null : async () => { await api('DELETE', `/api/skill-groups/${g.id}`); await reload('groups'); },
  })),
  form: skillForm,
  deleteNote: (skill) => {
    const uses = S.projects.map((p) => [p.name, stepsWith(p, (s) => s.skill_ids.includes(skill.id))]).filter(([, steps]) => steps.length);
    return uses.length ? `It will be removed from ${uses.map(([name, steps]) => `${name} (${steps.map((s) => STEP_NAMES[s]).join(', ')})`).join(', ')}.` : '';
  },
});
function skillForm(k) {
  const name = el('input', { value: k.name, placeholder: 'e.g. Company API rules', readonly: !!k.is_default });
  const group = el('select', { disabled: !!k.is_default }, groupOptions(k.group_id));
  const content = el('textarea', { rows: 14, placeholder: 'Rules the agent should follow…' }, k.content);
  content.addEventListener('input', () => autoGrow(content));
  const nameField = requiredField('Name', name, 'Name is required');
  const newGroup = el('input', { class: 'input is-small', placeholder: 'New group name', 'aria-label': 'New group name' });
  const addGroup = el('button', { class: 'button is-small', type: 'button', onclick: () => withLoading(addGroup, async () => {
    const g = await api('POST', '/api/skill-groups', { name: newGroup.value });
    await reload('groups');
    group.replaceChildren(...groupOptions(g.id));
    newGroup.value = '';
    group.dispatchEvent(new Event('input', { bubbles: true }));
  }) }, 'Add group');
  newGroup.addEventListener('input', (e) => e.stopPropagation());
  newGroup.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup.click(); } });
  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      el('div', { class: 'form-grid' }, nameField.node,
        field('Group', group, { extra: k.is_default ? null : el('div', { class: 'new-group' }, newGroup, addGroup) })),
      field('Content', content, { extra: el('p', { class: 'help' }, 'Changes apply from the next run.') }),
      submitOnEnter()),
    focus: name,
    label: () => name.value.trim(),
    sub: () => (k.is_default ? (k.is_edited ? 'Edited' : '') : 'Custom'),
    body: () => ({ name: name.value, content: content.value, group_id: Number(group.value) }),
    validate: nameField.validate,
    shown: () => {
      // Groups may have been added or removed since this form was built
      if (!k.is_default) group.replaceChildren(...groupOptions(Number(group.value)));
      autoGrow(content);
    },
  };
}

// ---- AI agents: Claude or Antigravity with a model, effort and permissions ----
export const openAgents = () => openEditor({
  title: 'AI Agents', noun: 'Agent', key: 'agents', url: '/api/agents',
  blank: () => ({ name: '', type: 'claude', command: 'claude', model: 'opus', effort: '', extra_args: '', auto_approve: 0 }),
  form: agentForm,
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
  type.addEventListener('input', () => {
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
  let loaded = false;

  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      el('div', { class: 'form-grid is-three' }, field('Agent', type), field('Model', model, { extra: custom }), effortField),
      el('div', { class: 'field' }, el('div', { class: 'label' }, 'Name (automatic)'), autoName),
      el('div', { class: 'form-grid' }, commandField.node, field('Extra arguments', extra)),
      el('label', { class: 'switch-row' },
        el('span', {}, el('span', { class: 'switch-title' }, 'Auto-approve permissions'),
          el('span', { class: 'help' }, 'Every step using this agent edits files and runs commands without any permission check. Enable only for projects you trust.')),
        auto),
      submitOnEnter()),
    focus: type,
    label,
    sub: () => [CLI_NAMES[type.value], auto.checked && 'Auto-approve'].filter(Boolean).join(' · '),
    body: () => ({ type: type.value, model: modelValue(), effort: effortValue(), command: command.value, extra_args: extra.value, auto_approve: auto.checked }),
    validate: () => {
      if (model.value === CUSTOM_MODEL && !custom.value.trim()) { custom.classList.add('is-danger'); custom.focus(); return false; }
      return commandField.validate();
    },
    shown: () => { if (!loaded) { loaded = true; updateModels(model.value === CUSTOM_MODEL ? '' : modelValue(), effort.value); } },
  };
}
