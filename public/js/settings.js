// Editors for AI agents, skills and AI brains: item list on the left, form on the right
import { S, STEPS, STEP_NAMES, reload, reloadAll } from './state.js';
import { $, el, icon, api, field, autoGrow, withLoading, toast, openModal, askConfirm, requiredField, submitOnEnter, fold } from './ui.js';
import { skillPicker, groupOptions, groupIcon } from './skill-picker.js';
import { brainForm } from './brain-form.js';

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

// ---- AI agents ----
export const openAgents = () => openEditor({
  title: 'AI Agents', noun: 'Agent', key: 'agents', url: '/api/agents',
  blank: () => ({ name: '', step: 'plan', brain_id: S.brains[0]?.id, prompt: '', skill_ids: [] }),
  sections: () => STEPS.map((step) => ({ name: STEP_NAMES[step], has: (a) => a.step === step })),
  form: agentForm,
});
function agentForm(a) {
  const name = el('input', { value: a.name, placeholder: 'e.g. Laravel Coder' });
  const step = el('select', {}, STEPS.map((s) => el('option', { value: s, selected: s === a.step }, STEP_NAMES[s])));
  const brain = el('select', {}, S.brains.map((b) => el('option', { value: b.id, selected: b.id === a.brain_id }, b.auto_approve ? `${b.name} (auto-approve)` : b.name)));
  const prompt = el('textarea', { rows: 6, placeholder: 'Who the agent is and how it should work…' }, a.prompt);
  prompt.addEventListener('input', () => autoGrow(prompt));
  const skills = skillPicker(a.skill_ids, { help: 'Sent together with the skills of the project. A skill chosen in both is sent once.' });
  const nameField = requiredField('Name', name, 'Name is required');
  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      nameField.node,
      el('div', { class: 'form-grid' }, field('Step', step), field('Brain', brain)),
      field('Prompt', prompt, { extra: el('p', { class: 'help' }, 'The duty of the step is added automatically. Changes apply from the next run.') }),
      skills.node,
      submitOnEnter()),
    focus: name,
    label: () => name.value.trim(),
    sub: () => brain.selectedOptions[0]?.textContent,
    body: () => ({ name: name.value, step: step.value, brain_id: Number(brain.value), prompt: prompt.value, skill_ids: skills.ids() }),
    validate: nameField.validate,
    shown: () => { autoGrow(prompt); skills.refresh(); },
  };
}

// ---- Skills ----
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
    const names = [...S.agents, ...S.projects].filter((x) => x.skill_ids.includes(skill.id)).map((x) => x.name);
    return names.length ? `It will be removed from ${names.length}: ${names.join(', ')}.` : '';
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

// ---- AI brains ----
export const openBrains = () => openEditor({
  title: 'AI Brains', noun: 'Brain', key: 'brains', url: '/api/brains',
  blank: () => ({ name: '', type: 'claude', command: 'claude', model: 'opus', effort: '', extra_args: '', auto_approve: 0 }),
  form: brainForm,
});
