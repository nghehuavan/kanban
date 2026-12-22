// Dialog that checks which agent CLIs work on this computer. Opens by itself while there is no working default agent.
import { S, reload } from './store.js';
import { el, icon, api, openModal, closeModal } from './ui.js';

const CLIS = { claude: { name: 'Claude', icon: 'spark' }, antigravity: { name: 'Antigravity', icon: 'orbit' } };

/** What to do about an agent that failed its check */
export function fixSteps(r) {
  if (/quota|(usage|rate|session|weekly) limit|hit your limit/i.test(r.error)) return ['Usage limit reached. Wait until it resets, or use another agent.'];
  return [r.missing ? `Install ${CLIS[r.type].name} first. Then run ` : 'Run ', el('code', {}, r.command), ' in a terminal, sign in and check again.'];
}

export function openAgentCheck() {
  let results = {}; // type -> result, missing while its check is running
  const cards = el('div', { class: 'agent-cards', 'aria-live': 'polite' });
  const summary = el('p', { class: 'agent-summary' });
  const retry = el('button', { class: 'button', type: 'button', onclick: check }, icon('restart'), el('span', {}, 'Check again'));
  const close = el('button', { class: 'button', type: 'button', onclick: closeModal });

  function card(type) {
    const r = results[type];
    const state = !r ? 'checking' : r.ok ? 'ok' : 'failed';
    const isDefault = r?.ok && S.agents.some((a) => a.id === r.id && a.is_preferred);
    const detail = { checking: ['Saying hi…'], ok: [`Answered in ${(r?.ms / 1000).toFixed(1)} s`], failed: r && fixSteps(r) }[state];
    return el('div', { class: `agent-card is-${state} is-${type}` },
      el('span', { class: 'agent-logo' }, icon(CLIS[type].icon)),
      el('div', { class: 'agent-info' },
        el('div', { class: 'agent-title' }, CLIS[type].name, isDefault ? el('span', { class: 'tag is-default' }, 'Default') : null),
        el('p', { title: r?.error || null }, detail)),
      el('span', { class: 'agent-state' }, icon({ checking: 'loading', ok: 'check', failed: 'warning' }[state]),
        el('span', {}, { checking: 'Checking', ok: 'Ready', failed: 'Not ready' }[state])));
  }
  function render() {
    const types = Object.keys(CLIS);
    const works = types.some((t) => results[t]?.ok), pending = types.some((t) => !results[t]);
    cards.replaceChildren(...types.map(card));
    summary.textContent = works ? 'You are ready. New projects use the default agent.'
      : pending ? 'Looking for an agent that is installed, signed in and answering.'
        : 'No agent works yet. Set up at least one to run tasks.';
    summary.classList.toggle('is-failed', !works && !pending);
    retry.disabled = pending;
    close.textContent = works ? 'Start' : 'Later';
    close.classList.toggle('is-link', works);
  }
  /** Each agent is shown as soon as it answers */
  async function check() {
    results = {};
    render();
    await Promise.all(Object.keys(CLIS).map(async (type) => {
      let result;
      try {
        result = await api('POST', '/api/agents/check', { type });
        await reload('agents'); // new projects start with the default agent
      } catch (e) { // api() already showed the reason
        result = { type, ok: false, command: type, error: e.message };
      }
      results[type] = result;
      render();
    }));
  }
  openModal('Set up AI agents', [summary, cards], [retry, close], { cls: 'is-agent-check' });
  check();
}
