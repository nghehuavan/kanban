// Form of an AI brain: CLI, model, effort and permissions
import { el, field, api, requiredField, submitOnEnter } from './ui.js';

const CLI_NAMES = { claude: 'Claude CLI', antigravity: 'Antigravity CLI' };
const DEFAULT_COMMANDS = { claude: 'claude', antigravity: 'agy' };
const BRAIN_PREFIX = { claude: 'claude', antigravity: 'agy' };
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
export function brainForm(b) {
  const type = el('select', {}, Object.entries(CLI_NAMES).map(([k, v]) => el('option', { value: k, selected: k === b.type }, v)));
  const model = el('select');
  const effort = el('select');
  let groups = [];
  const custom = el('input', { class: 'input custom-model hidden', placeholder: 'Model name', 'aria-label': 'Custom model name' });
  const command = el('input', { value: b.command, placeholder: 'Command name or absolute path' });
  const extra = el('input', { value: b.extra_args || '', placeholder: 'Optional CLI flags' });
  const auto = el('input', { type: 'checkbox', class: 'switch', checked: !!b.auto_approve });
  const autoName = el('div', { class: 'auto-name' });
  const commandField = requiredField('Command', command, 'Command is required');
  const effortField = field('Effort', effort);

  const current = () => (model.value === CUSTOM_MODEL
    ? groupModels(type.value, [{ id: custom.value.trim(), label: '' }])[0]
    : groups.find((g) => g.id === model.value)) || { id: '', variants: null };
  const modelValue = () => { const m = current(); return m.variants ? m.variants.get(effort.value) : m.id; };
  const effortValue = () => (current().variants ? '' : effort.value);
  // Keep the saved name (it may carry a numeric suffix) until CLI, model or effort changes
  const label = () => (b.id && type.value === b.type && modelValue() === (b.model || '') && effortValue() === (b.effort || '')
    ? b.name : [BRAIN_PREFIX[type.value], modelValue() || 'default', effortValue()].filter(Boolean).join('_'));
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
    const same = type.value === b.type;
    updateModels(same ? b.model || '' : '', same ? b.effort : '');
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
  fillModels([], b.model || '', b.effort); showName();
  let loaded = false;

  return {
    form: el('form', { class: 'form-stack', novalidate: true },
      el('div', { class: 'form-grid is-three' }, field('CLI', type), field('Model', model, { extra: custom }), effortField),
      el('div', { class: 'field' }, el('div', { class: 'label' }, 'Name (automatic)'), autoName),
      el('div', { class: 'form-grid' }, commandField.node, field('Extra arguments', extra)),
      el('label', { class: 'switch-row' },
        el('span', {}, el('span', { class: 'switch-title' }, 'Auto-approve permissions'),
          el('span', { class: 'help' }, 'Every agent using this brain edits files and runs commands without any permission check. Enable only for projects you trust.')),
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
