// Choose the skills of every step of a project: one row per skill, one checkbox per step.
// Search, filter by group, and create a custom skill on the spot.
import { S, STEPS, STEP_NAMES, reload } from './state.js';
import { el, icon, api, field, requiredField, withLoading, toast, fold } from './ui.js';

export const groupOptions = (selected) => S.groups.map((g) => el('option', { value: g.id, selected: g.id === selected }, g.name));

const GROUP_ICONS = {
  Plan: 'list', Coding: 'code', Review: 'eye', Test: 'flask',
  Frontend: 'monitor', Backend: 'server', Database: 'database', Mobile: 'phone',
};
export const groupIcon = (group) => (group.is_default && GROUP_ICONS[group.name]) || 'folder';

/** The group with the name of a step holds the skills every project normally wants there */
const stepOfGroup = (groupId) => STEPS.find((step) => S.groups.some((g) => g.id === groupId && g.is_default && g.name.toLowerCase() === step));
export const defaultSkillIds = (step) => S.skills.filter((s) => stepOfGroup(s.group_id) === step).map((s) => s.id);

/** selected: { plan: [skill ids], coding: … } */
export function skillPicker(selected, { help }) {
  let chosen; // step -> Set of skill ids
  let opened; // groups shown open; those with a selected skill start open
  function load(ids) {
    chosen = Object.fromEntries(STEPS.map((step) => [step, new Set(ids[step])]));
    opened = new Set(S.skills.filter((s) => isChosen(s.id)).map((s) => s.group_id));
  }
  const isChosen = (id) => STEPS.some((step) => chosen[step].has(id));
  const total = () => S.skills.filter((s) => isChosen(s.id)).length;
  load(selected);
  const search = el('input', { class: 'input is-small', type: 'search', placeholder: 'Search skills', 'aria-label': 'Search skills' });
  const filter = el('select', { 'aria-label': 'Filter by group' });
  const count = el('span', { class: 'muted' });
  const list = el('div', { class: 'skill-list' });
  const creator = el('div', { class: 'skill-new hidden' });
  const node = el('div', { class: 'skill-picker' });
  const changed = () => node.dispatchEvent(new Event('input', { bubbles: true }));

  function renderFilter() {
    const value = filter.value;
    filter.replaceChildren(el('option', { value: '' }, 'All groups'), el('option', { value: 'chosen' }, 'Selected'), ...groupOptions());
    filter.value = value;
  }
  function render() {
    count.textContent = `${total()} selected`;
    const q = search.value.trim().toLowerCase();
    const shown = S.skills.filter((s) => s.name.toLowerCase().includes(q)
      && (!filter.value || (filter.value === 'chosen' ? isChosen(s.id) : s.group_id === Number(filter.value))));
    const filtering = !!(q || filter.value);
    const groups = S.groups.filter((g) => shown.some((s) => s.group_id === g.id));
    list.replaceChildren(...(groups.length ? [header()] : []), ...(groups.length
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
  const header = () => el('div', { class: 'skill-row skill-head', 'aria-hidden': 'true' }, el('span'), ['All', ...STEPS.map((step) => STEP_NAMES[step])].map((name) => el('span', {}, name)));
  function row(s, onChange) {
    const box = (label, onchange) => el('input', { type: 'checkbox', 'aria-label': `${s.name}: ${label}`, onchange });
    const all = box('all steps', () => update(STEPS, all.checked));
    const boxes = STEPS.map((step, i) => box(STEP_NAMES[step], () => update([step], boxes[i].checked)));
    function update(steps, on) {
      for (const step of steps) on ? chosen[step].add(s.id) : chosen[step].delete(s.id);
      show();
      count.textContent = `${total()} selected`;
      onChange();
    }
    function show() {
      STEPS.forEach((step, i) => { boxes[i].checked = chosen[step].has(s.id); });
      all.checked = boxes.every((b) => b.checked);
      all.indeterminate = !all.checked && boxes.some((b) => b.checked);
    }
    show();
    return el('div', { class: 'skill-row' },
      el('span', { class: 'skill-name', title: s.content.slice(0, 400) }, s.name, s.is_default ? null : el('span', { class: 'tag is-custom' }, 'Custom')),
      [all, ...boxes].map((b) => el('label', {}, b)));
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
        // A skill of a step group goes to that step, any other to all steps
        const only = stepOfGroup(skill.group_id);
        for (const step of only ? [only] : STEPS) chosen[step].add(skill.id);
        opened.add(skill.group_id);
        closeCreator();
        search.value = ''; filter.value = '';
        render(); changed();
        toast(`Skill created and selected for ${only ? STEP_NAMES[only] : 'all steps'}`, 'is-success');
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
  node.append(el('div', { class: 'skill-title' }, el('span', { class: 'label' }, 'Skills'), count),
    help ? el('p', { class: 'help' }, help) : '', bar, creator, list);
  return {
    node,
    ids: (step) => [...chosen[step]].sort((a, b) => a - b),
    set: (ids) => { load(ids); render(); },
  };
}
