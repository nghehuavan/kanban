// Shared building blocks: icons, DOM helpers, API calls, dialogs
// Thin-stroke SVG icons (24x24 grid)
const ICONS = {
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  settings: '<path d="M10.3 5.2L10.5 2.3L13.5 2.3L13.7 5.2L15.6 6L17.8 4.1L19.9 6.2L18 8.4L18.8 10.3L21.7 10.5L21.7 13.5L18.8 13.7L18 15.6L19.9 17.8L17.8 19.9L15.6 18L13.7 18.8L13.5 21.7L10.5 21.7L10.3 18.8L8.4 18L6.2 19.9L4.1 17.8L6 15.6L5.2 13.7L2.3 13.5L2.3 10.5L5.2 10.3L6 8.4L4.1 6.2L6.2 4.1L8.4 6z"/><circle cx="12" cy="12" r="3"/>',
  agent: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M9 4h6M9 12.5v2M15 12.5v2M1.5 12v3M22.5 12v3"/>',
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M4 20h16"/>',
  folder: '<path d="M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  file: '<path d="M14 3H6v18h12V7zM14 3v4h4"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  clip: '<path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14.5 7"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  loading: '<path d="M21 12a9 9 0 1 1-6-8.5"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 17h.01"/>',
  warning: '<path d="M12 4L2.5 20h19zM12 10v4M12 17h.01"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  spark: '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/>',
  sparkles: '<path d="M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8zM18.5 3v4M16.5 5h4M18.5 16v5M16 18.5h5"/>',
  orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-35 12 12)"/>',
  headset: '<path d="M5 13v-1a7 7 0 0 1 14 0v1M19 18v1a2 2 0 0 1-2 2h-4"/><rect x="3" y="13" width="4" height="5.5" rx="1.5"/><rect x="17" y="13" width="4" height="5.5" rx="1.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};

export const $ = (sel, root = document) => root.querySelector(sel);
export const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c);
  return e;
};
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export const icon = (name, cls = '') => el('span', { class: `icon ${cls}`, html: svg(name) });

// Form field using Bulma's field/label/control structure
let fieldSeq = 0;
export function field(label, control, { required, extra } = {}) {
  control.id ||= `f-${++fieldSeq}`;
  const isSelect = control.tagName === 'SELECT';
  if (!isSelect) control.classList.add(control.tagName === 'TEXTAREA' ? 'textarea' : 'input');
  return el('div', { class: 'field' },
    el('label', { class: 'label', for: control.id }, label, required ? el('span', { class: 'required' }, ' *') : null),
    isSelect ? el('div', { class: 'select is-fullwidth' }, control) : control,
    extra);
}
export function autoGrow(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + t.offsetHeight - t.clientHeight}px`; }
/** Text to search in: "ĐĂNG NHẬP", "đăng nhập" and "dang nhap" are the same, as in the search of the assistant */
export const searchText = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
const AXES = {
  y: { client: 'clientHeight', full: 'scrollHeight', offset: 'scrollTop', length: 'height', move: 'translateY', pointer: 'clientY' },
  x: { client: 'clientWidth', full: 'scrollWidth', offset: 'scrollLeft', length: 'width', move: 'translateX', pointer: 'clientX' },
};
/** A scrollbar that lies over the content of box, so it takes no space. The box still scrolls by itself: wheel, touch and keys work as usual. */
export function overlayScroll(box, axis = 'y') {
  const { client, full, offset, length, move, pointer } = AXES[axis];
  const thumb = el('div', { class: `scroll-thumb is-${axis} hidden`, 'aria-hidden': 'true' });
  const measure = () => {
    const seen = box[client], hidden = box[full] - seen;
    return { hidden, seen, size: Math.max(28, (seen * seen) / box[full]) };
  };
  const place = () => {
    const { hidden, seen, size } = measure();
    thumb.classList.toggle('hidden', hidden <= 1);
    if (hidden <= 1) return;
    thumb.style[length] = `${size}px`;
    thumb.style.transform = `${move}(${(box[offset] / hidden) * (seen - size)}px)`;
  };
  box.classList.add('scroll-box');
  box.addEventListener('scroll', place, { passive: true });
  new ResizeObserver(place).observe(box);
  new MutationObserver(place).observe(box, { childList: true });
  thumb.onpointerdown = (e) => {
    e.preventDefault(); // no text selection
    const from = e[pointer], start = box[offset];
    thumb.setPointerCapture(e.pointerId);
    thumb.onpointermove = (m) => { const { hidden, seen, size } = measure(); box[offset] = start + ((m[pointer] - from) * hidden) / (seen - size); };
    thumb.onlostpointercapture = () => { thumb.onpointermove = null; };
  };
  return el('div', { class: 'scroll-area' }, box, thumb);
}
// Lock the button during API calls to prevent double submits
export async function withLoading(btn, fn) {
  btn.classList.add('is-loading'); btn.disabled = true;
  try { return await fn(); } finally { btn.classList.remove('is-loading'); btn.disabled = false; }
}

export async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || res.statusText, 'is-danger'); throw new Error(data.error); }
  return data;
}
let toastTimer;
export function toast(msg, cls = 'is-warning') {
  const t = $('#toast'); t.textContent = msg; t.className = `notification ${cls}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
}

// Minimal Markdown: headings, lists, tables, quotes, code. Everything is escaped first, so the text cannot add HTML of its own.
const inline = (s) => s
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  .replace(/(^|\s)@([\w./\-]+)/g, '$1<span class="mention">@$2</span>');
const LIST_ITEM = /^(\s*)([-*+]|(\d+)[.)]) +(.*)$/;
/** The list that starts at line i, with the lists inside it. Returns [html, next line] */
function mdList(lines, i) {
  const [, indent, , number] = lines[i].match(LIST_ITEM);
  const items = [];
  while (i < lines.length) {
    const m = lines[i].match(LIST_ITEM);
    if (m && m[1].length > indent.length + 1) {
      const [html, end] = mdList(lines, i);
      items[items.length - 1] += html;
      i = end;
    } else if (m) {
      if (m[1].length < indent.length || !m[3] !== !number) break;
      items.push(inline(m[4]));
      i++;
    } else if (/^\s+\S/.test(lines[i])) { // a long item goes on
      items[items.length - 1] += `<br>${inline(lines[i].trim())}`;
      i++;
    } else if (!lines[i].trim() && LIST_ITEM.test(lines[i + 1] ?? '')) i++;
    else break;
  }
  const body = items.map((item) => `<li>${item}</li>`).join('');
  return [number ? `<ol start="${number}">${body}</ol>` : `<ul>${body}</ul>`, i];
}
const cells = (line, tag) => `<tr>${line.trim().replace(/^\||\|$/g, '').split('|').map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`;
function mdBlocks(text) {
  const lines = text.split('\n');
  const out = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
    paragraph = [];
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const heading = line.match(/^#{1,6} +(.+)$/);
    const isTable = line.includes('|') && /^[\s|:-]*-[\s|:-]*$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('|');
    if (!line.trim() || heading || isTable || LIST_ITEM.test(line) || line.startsWith('&gt;')) flush();
    if (heading) { out.push(`<p class="md-h">${inline(heading[1])}</p>`); i++; }
    else if (isTable) {
      const head = cells(line, 'th');
      let body = '';
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) body += cells(lines[i], 'td');
      out.push(`<div class="md-table"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`);
    } else if (LIST_ITEM.test(line)) {
      const [html, end] = mdList(lines, i);
      out.push(html);
      i = end;
    } else if (line.startsWith('&gt;')) { out.push(`<blockquote>${inline(line.replace(/^&gt; ?/, ''))}</blockquote>`); i++; }
    else { if (line.trim()) paragraph.push(line); i++; }
  }
  flush();
  return out.join('');
}
export function md(text) {
  return String(text).split(/```/).map((b, i) => {
    if (i % 2) { const nl = b.indexOf('\n'); return `<pre><code>${esc(nl >= 0 ? b.slice(nl + 1) : b)}</code></pre>`; }
    return mdBlocks(esc(b));
  }).join('');
}

/** In HTML from md(): [text](task:12) opens a task, [text](task:12/plan) one of its steps */
export const taskLinks = (html) => html.replace(/\[((?:[^[\]\n]|\[[^[\]\n]*\])+)\]\(task:(\d+)(?:\/(plan|coding|review|test))?\)/g,
  (all, text, id, step = '') => `<button class="link-button" type="button" data-task="${id}" data-step="${step}">${text}</button>`);

/** Collapsible group: chevron, icon, name and count, with indented children. action: optional button beside the header */
export function fold({ name, iconName, count, open, onToggle, action }, children) {
  const counter = el('span', { class: 'fold-count' });
  const head = el('button', { class: 'fold-toggle', type: 'button', 'aria-expanded': String(open), onclick: () => {
    const next = head.getAttribute('aria-expanded') !== 'true';
    head.setAttribute('aria-expanded', String(next));
    body.classList.toggle('hidden', !next);
    onToggle?.(next);
  } }, icon('chevron', 'fold-chevron'), icon(iconName, 'fold-icon'), el('span', { class: 'fold-name' }, name), counter);
  const body = el('div', { class: `fold-body ${open ? '' : 'hidden'}` }, children);
  const setCount = (text) => { counter.textContent = text; };
  setCount(count);
  return { node: el('div', { class: 'fold' }, el('div', { class: 'fold-head' }, head, action), body), setCount };
}

/** Tabs over panes that all stay in the page, so what was typed is kept. panes: [{ name, node }] */
export function tabs(label, panes) {
  const id = `tabs-${++fieldSeq}`;
  const buttons = panes.map(({ name, node }, i) => {
    node.id = `${id}-pane-${i}`;
    node.setAttribute('role', 'tabpanel');
    node.setAttribute('aria-labelledby', `${id}-${i}`);
    return el('button', { id: `${id}-${i}`, class: 'step-tab', type: 'button', role: 'tab', 'aria-controls': node.id, onclick: () => show(i), onkeydown: (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      const next = (i + step + panes.length) % panes.length;
      show(next); buttons[next].focus();
    } }, name);
  });
  function show(active) {
    panes.forEach(({ node }, i) => {
      node.classList.toggle('hidden', i !== active);
      buttons[i].classList.toggle('is-active', i === active);
      buttons[i].setAttribute('aria-selected', String(i === active));
      buttons[i].tabIndex = i === active ? 0 : -1;
    });
  }
  show(0);
  return el('div', { class: 'form-tabs', role: 'tablist', 'aria-label': label }, buttons);
}

// ---- Dialogs ----
// guard: returns true when there are unsaved edits, so closing needs confirmation
let modalGuard = null;
export function openModal(title, children, footer = [], { cls = '', guard = null } = {}) {
  modalGuard = guard;
  $('#modal-title').textContent = title;
  $('#modal-body').replaceChildren(...children);
  $('#modal-foot').replaceChildren(...footer);
  $('#modal').className = `modal is-active ${cls}`;
}
export function closeModal() { $('#modal').classList.remove('is-active'); modalGuard = null; }
export async function requestCloseModal() {
  if (modalGuard?.() && !await askConfirm('You have unsaved changes. Discard them?', 'Discard')) return;
  closeModal();
}

// Confirmation box replacing the browser's confirm(). typed: text the user must type before the button works
let confirmDone = null;
export function askConfirm(text, yes = 'Delete', typed = '') {
  confirmDone?.(false);
  $('#confirm-text').textContent = text; $('#confirm-yes').textContent = yes;
  const input = $('#confirm-input'), button = $('#confirm-yes');
  // The same Vietnamese letter can be typed as one or two characters, so compare the normalized text
  const matches = () => input.value.trim().normalize() === typed.trim().normalize();
  input.value = ''; input.placeholder = typed;
  input.classList.toggle('hidden', !typed);
  input.oninput = () => { button.disabled = !matches(); };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && matches()) { e.preventDefault(); answerConfirm(true); } };
  button.disabled = !!typed;
  $('#confirm').classList.add('is-active');
  (typed ? input : button).focus();
  return new Promise((resolve) => { confirmDone = resolve; });
}
export function answerConfirm(ok) { $('#confirm').classList.remove('is-active'); confirmDone?.(ok); confirmDone = null; }
export const isModalOpen = () => $('#modal').classList.contains('is-active');
export const isConfirmOpen = () => !!confirmDone;

// Required input with an inline error below it
export function requiredField(label, input, message) {
  const error = el('p', { class: 'help is-danger hidden' }, message);
  const show = (on) => { input.classList.toggle('is-danger', on); error.classList.toggle('hidden', !on); };
  input.addEventListener('input', () => show(false));
  return {
    node: field(label, input, { required: true, extra: error }),
    validate: () => { const ok = !!input.value.trim(); show(!ok); if (!ok) input.focus(); return ok; },
  };
}
export const submitOnEnter = () => el('button', { type: 'submit', hidden: true }); // lets Enter save the form

export const paintIcons = () => document.querySelectorAll('[data-icon]').forEach((n) => { n.innerHTML = svg(n.dataset.icon); });
export const cancelButton = () => el('button', { class: 'button', type: 'button', 'data-close': 'modal' }, 'Cancel');
