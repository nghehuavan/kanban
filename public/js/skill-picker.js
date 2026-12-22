// Choose many skills: search, filter by group, and create a custom skill on the spot.
// Used by agents and projects.
import { S, reload } from './state.js';
import { el, icon, api, field, requiredField, withLoading, toast } from './ui.js';

export const groupOptions = (selected) => S.groups.map((g) => el('option', { value: g.id, selected: g.id === selected }, g.name));

/** note(skill) returns an optional remark, e.g. "Already in Coding Agent" */
export function skillPicker(selectedIds, { help, note = () => '' }) {
  const chosen = new Set(selectedIds);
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
    count.textContent = `${chosen.size} selected`;
    const q = search.value.trim().toLowerCase();
    const shown = S.skills.filter((s) => s.name.toLowerCase().includes(q)
      && (!filter.value || (filter.value === 'chosen' ? chosen.has(s.id) : s.group_id === Number(filter.value))));
    list.replaceChildren(...(shown.length ? shown.map(row) : [el('p', { class: 'muted' }, 'No matching skills')]));
  }
  function row(s) {
    const box = el('input', { type: 'checkbox', checked: chosen.has(s.id), onchange: () => {
      box.checked ? chosen.add(s.id) : chosen.delete(s.id);
      count.textContent = `${chosen.size} selected`;
    } });
    const remark = note(s);
    return el('label', { class: 'skill-row', title: s.content.slice(0, 400) }, box, el('span', { class: 'skill-name' }, s.name),
      remark ? el('span', { class: 'muted' }, remark) : null,
      s.is_default ? null : el('span', { class: 'tag is-custom' }, 'Custom'),
      el('span', { class: 'tag' }, s.group_name));
  }
  function openCreator() {
    const name = el('input', { placeholder: 'e.g. Company API rules' });
    const group = el('select', {}, groupOptions(Number(filter.value) || S.groups[0].id));
    const content = el('textarea', { rows: 6, placeholder: 'Rules the agent should follow…' });
    const nameField = requiredField('Skill name', name, 'Name is required');
    const save = el('button', { class: 'button is-small is-link', type: 'button', onclick: () => {
      if (!nameField.validate()) return;
      withLoading(save, async () => {
        const skill = await api('POST', '/api/skills', { name: name.value, group_id: Number(group.value), content: content.value });
        await reload('skills');
        chosen.add(skill.id);
        closeCreator();
        search.value = ''; filter.value = '';
        render(); changed();
        toast('Skill created and selected', 'is-success');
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
  return { node, ids: () => [...chosen].sort((a, b) => a - b), refresh: render };
}
