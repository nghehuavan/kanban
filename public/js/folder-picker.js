import { S } from './state.js';
import { $, el, icon, api } from './ui.js';

// ---- Folder picker: resolves to the chosen path, or null when cancelled ----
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
export function chooseFolder(start) {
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
