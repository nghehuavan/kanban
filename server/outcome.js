import { hasVerdict } from './workflow.js';

// Agents often wrap the marker in Markdown (**RESULT: PASS**) or copy its explanation in parentheses
const MARKER = /^[\s*_`#>-]*RESULT[\s*_`]*:[\s*_`]*(DONE|PASS|FAIL|NEEDS_INPUT)[\s*_`.]*(\([^)]*\)[\s*_`.]*)?$/i;
const UNCLEAR = /^[\s*_`#>-]*RESULT[\s*_`]*:/;

/**
 * Find the marker near the end of a message. A pass must be the very last line; any other marker may be
 * followed by a short remark, because reading it never lets unfinished work through.
 */
function splitMarker(text = '') {
  const lines = text.trimEnd().split('\n');
  const filled = lines.map((_, i) => i).filter((i) => lines[i].trim() && !/^\s*```\w*\s*$/.test(lines[i]));
  for (const i of filled.slice(-5).reverse()) {
    const marker = lines[i].match(MARKER)?.[1].toUpperCase();
    if (!marker && !UNCLEAR.test(lines[i])) continue;
    const isLast = i === filled.at(-1);
    if (!marker || (marker === 'PASS' && !isLast)) return { marker: 'UNCLEAR', body: text.trim() };
    // Also drop a code fence that only held the marker
    const fenced = /^\s*```/.test(lines[i - 1] || '') && /^\s*```/.test(lines[i + 1] || '');
    lines.splice(fenced ? i - 1 : i, fenced ? 3 : 1);
    return { marker, body: lines.join('\n').trim() };
  }
  return { marker: null, body: text.trim() };
}
export const stripMarker = (text) => splitMarker(text).body;

/** A final reply ending in a question means the agent needs input */
function looksLikeQuestion(text = '') {
  const tail = text.trim().split('\n').filter(Boolean).slice(-3).join('\n');
  return /\?\s*(\*\*|`|\))?\s*$/m.test(tail);
}

/**
 * Decide how a run ended.
 * texts: the agent's messages in order; denials: refused tool calls; asked: a tool asked the user something.
 */
export function decideOutcome({ step, stopped = false, cliError = '', texts = [], denials = [], asked = false }) {
  const end = (state, note = '', verdict = null, result = null) => ({ state, verdict, result, note });
  if (stopped) return end('stopped', 'Agent stopped.');
  const { marker, body } = splitMarker(texts.at(-1));
  const result = body || stripMarker(texts.at(-2)); // the marker may come alone in its own message
  const denied = denials.length
    ? `Permission denied: ${denials.join('; ')}.\nTo allow it, turn on "Auto-approve permissions" for the brain of this step, or allow it in the CLI's own settings.`
    : '';

  if (cliError) return end('error', [cliError, denied].filter(Boolean).join('\n'));
  if (marker === 'UNCLEAR') return end('error', 'The result line of the agent is unclear');
  if (marker === 'NEEDS_INPUT') return end('waiting', denied);
  if (hasVerdict(step)) {
    if (marker === 'PASS' || marker === 'FAIL') {
      return result ? end('done', denied, marker.toLowerCase(), result) : end('error', 'The agent gave a verdict without a report');
    }
  } else if (marker === 'FAIL') return end('error', 'The agent reported that it could not finish');
  else if (marker && result) return end('done', denied, null, result);

  if (denied || asked) return end('waiting', denied);
  if (!result) return end('error', 'The agent ended without a reply');
  if (looksLikeQuestion(result)) return end('waiting');
  return hasVerdict(step) ? end('error', 'The agent did not give a verdict') : end('done', '', null, result);
}
