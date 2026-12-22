// Finds out which agent CLIs work on this computer by saying hi to each one
import os from 'node:os';
import { db, httpError } from './db.js';
import { killTree, runCli } from './runner.js';

const TYPES = { claude: 'claude_default', antigravity: 'agy_default' }; // in order of preference
const TIMEOUT = 60 * 1000;
const PROMPT = 'hi';
// A greeting needs no MCP servers, tools or stored session, and Claude starts faster without them
const QUICK = { claude: ' --strict-mcp-config --tools "" --no-session-persistence', antigravity: '' };
const NO_HOOKS = { onSession() {}, onText() {}, onTool() {}, onDelta() {} };

/** The agent created at first start or, when it is gone, the oldest one of that type */
const agentOf = (type) => db.prepare('SELECT * FROM agents WHERE type=? ORDER BY name=? DESC, id LIMIT 1').get(type, TYPES[type]);

// By settings, so agents with the same settings share a result and saving tested settings keeps it
const keyOf = ({ type, command, model, effort, extra_args: extra }) => JSON.stringify([type, command, model, effort, extra]);
const results = new Map(); // key -> 1 or 0, the last result since the server started
const checking = new Map(); // key -> the check that is going on
/** 1, 0, or null when these settings were not checked */
export const lastResult = (agent) => results.get(keyOf(agent)) ?? null;

export async function check(agent, { run = runCli, timeout = TIMEOUT } = {}) {
  const key = keyOf(agent);
  if (!checking.has(key)) checking.set(key, ask(agent, run, timeout).finally(() => checking.delete(key)));
  const { cliError, texts, missing, ms } = await checking.get(key);
  const error = cliError || (texts.length ? '' : 'The CLI did not answer');
  const works = error ? 0 : 1;
  results.set(key, works);
  db.prepare('UPDATE agents SET works=@works WHERE type=@type AND command=@command AND model=@model AND effort=@effort AND extra_args=@extra_args')
    .run({ type: agent.type, command: agent.command, model: agent.model, effort: agent.effort, extra_args: agent.extra_args, works });
  return { id: agent.id, type: agent.type, command: agent.command, ok: !error, missing: !!missing, error, ms };
}
async function ask(agent, run, timeout) {
  const start = Date.now();
  const { child, done } = run({ ...agent, auto_approve: 0, extra_args: agent.extra_args + QUICK[agent.type] }, { prompt: PROMPT, sessionId: null, cwd: os.tmpdir() }, NO_HOOKS);
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (child) killTree(child, 'SIGKILL');
      resolve({ cliError: `No answer after ${timeout / 1000} seconds`, texts: [] });
    }, timeout);
  });
  try { return { ...await Promise.race([done, late]), ms: Date.now() - start }; } finally { clearTimeout(timer); }
}

/** Check the main agent of one CLI, then make the most preferred working one the default. When none works, the earlier choice stays. */
export async function checkType(type, options) {
  if (!Object.hasOwn(TYPES, type)) throw httpError(400, 'Invalid CLI type');
  const agent = agentOf(type);
  if (!agent) return { type, command: type, ok: false, missing: false, error: 'There is no such agent. Add one in AI Agents.' };
  const result = await check(agent, options);
  const best = Object.keys(TYPES).map(agentOf).find((a) => a?.works);
  if (best) db.prepare('UPDATE agents SET is_preferred = (id = ?)').run(best.id);
  return result;
}

/** Check one saved agent. It becomes the default only when there is none yet. */
export async function checkAgent(id, options) {
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(id);
  if (!agent) throw httpError(404, 'AI agent not found');
  const result = await check(agent, options);
  if (result.ok) db.prepare('UPDATE agents SET is_preferred=1 WHERE id=? AND NOT EXISTS (SELECT 1 FROM agents WHERE is_preferred=1)').run(id);
  return result;
}
