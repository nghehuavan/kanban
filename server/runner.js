// Runs one agent CLI and turns its stream-json output into events
import { spawn, spawnSync } from 'node:child_process';
import { UPLOAD_DIR } from './db.js';

/** Split a simple shell-like argument string; supports "..." and '...'. */
function splitArgs(str = '') {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(str))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** Build the command line of an AI agent. more: arguments to pass on as they are. stdin is the prompt to write to stdin, if any. */
export function buildCommand(agent, { prompt, sessionId, args: more = [] }) {
  const extra = splitArgs(agent.extra_args);
  const args = ['--output-format', 'stream-json', '--add-dir', UPLOAD_DIR];
  if (agent.model) args.push('--model', agent.model);
  // An --effort typed in the extra arguments wins over the agent's setting
  if (agent.effort && !extra.some((a) => /^--?effort(=|$)/.test(a))) args.push('--effort', agent.effort);
  if (agent.auto_approve) args.push('--dangerously-skip-permissions');
  if (agent.type === 'claude') {
    // An organization can forbid skipping the permission checks. The CLI then uses this mode, which still allows editing files in the project.
    if (agent.auto_approve && !extra.some((a) => /^--permission-mode(=|$)/.test(a))) args.push('--permission-mode', 'acceptEdits');
    // MCP servers and skills of the user's own setup cost thousands of tokens in every session.
    // Settings, hooks and permission rules still load, because they may protect files.
    if (agent.lean) args.push('--strict-mcp-config', '--disable-slash-commands');
    if (sessionId) args.push('--resume', sessionId);
    return { cmd: agent.command, args: ['-p', '--verbose', ...args, ...extra, ...more], stdin: prompt };
  }
  if (sessionId) args.push('--conversation', sessionId);
  return { cmd: agent.command, args: [...args, ...extra, ...more, '-p', prompt.startsWith('-') ? ` ${prompt}` : prompt] };
}

const IS_WINDOWS = process.platform === 'win32';

/** Kill the CLI and everything it started */
export function killTree(child, signal = 'SIGTERM') {
  // Windows has no process groups to signal. Synchronous, because the server may exit right after this.
  if (IS_WINDOWS && child.pid && !spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).status) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try { child.kill(signal); } catch { /* already exited */ }
  }
}

/** Stop a run { child, stopped }. A CLI that ignores the request is killed after 5 seconds. */
export function killRun(run) {
  run.stopped = true;
  const { child } = run;
  if (!child) return;
  killTree(child);
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL');
  }, 5000).unref();
}

function describeTool(name, input) {
  const hint = input && typeof input === 'object' && (input.command || input.file_path || input.path || input.pattern || input.url || input.description || input.title);
  return `${name}${hint ? `: ${String(hint).slice(0, 200)}` : ''}`;
}

/**
 * One parser per CLI. Each takes one parsed JSON line and calls:
 * ev.session(id), ev.text(delta, key), ev.textEnd(key), ev.tool(description), ev.ask(), ev.result({ error, text, denials, lost })
 */
const PARSERS = {
  claude(ev) {
    let n = 0;
    return (o) => {
      if (o.session_id) ev.session(o.session_id);
      if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
        for (const c of o.message.content) {
          if (c.type === 'text' && c.text) {
            const key = `c${n++}`;
            ev.text(c.text, key);
            ev.textEnd(key);
          } else if (c.type === 'tool_use') {
            ev.tool(describeTool(c.name, c.input));
            if (c.name === 'AskUserQuestion') ev.ask();
          }
        }
      } else if (o.type === 'result') {
        const denials = (o.permission_denials || []).map((d) => describeTool(d.tool_name, d.tool_input));
        const failed = o.is_error || String(o.subtype).startsWith('error');
        const errors = Array.isArray(o.errors) ? o.errors.join('\n') : '';
        ev.result({ error: failed ? o.result || errors || o.subtype || 'The CLI reported an error' : '', text: o.result, denials, lost: o.startup_failure_reason === 'resume_target_not_found' });
      }
    };
  },
  antigravity(ev) {
    const seen = new Set();
    return (o) => {
      if (o.conversation_id) ev.session(o.conversation_id);
      if (o.event === 'step_update') {
        const s = o.step_update || {};
        if (s.conversation_id) ev.session(s.conversation_id);
        const key = `step${s.step_index}`;
        if (s.step_type === 'agent_response') {
          if (s.text_delta) ev.text(s.text_delta, key);
          if (s.state === 'DONE') ev.textEnd(key);
        } else if (s.step_type && !['user_input', 'system_message'].includes(s.step_type) && !seen.has(key)) {
          seen.add(key);
          const name = s.tool_name || s.step_type;
          const { CommandLine, Path, ...others } = s.tool_info?.parameters ?? {};
          const hint = s.title || CommandLine || Path || Object.values(others).find((v) => v && typeof v === 'string');
          ev.tool(describeTool(name, { title: hint }));
          if (/ask_(question|permission|custom_permission)/.test(name)) ev.ask();
        }
      } else if (o.event === 'result') {
        const r = o.result || {};
        if (r.conversation_id) ev.session(r.conversation_id);
        const status = String(r.status || '');
        const waiting = /WAIT|INPUT|PERMISSION|QUESTION|REVIEW/i.test(status);
        if (waiting) ev.ask();
        ev.result({ text: r.response, error: waiting || status === 'SUCCESS' ? '' : (typeof r.error === 'string' && r.error) || `Status: ${status || 'unknown'}`, denials: [] });
      } else if (o.event === 'error' || o.error) {
        ev.result({ error: JSON.stringify(o.error || o), denials: [] });
      }
    };
  },
};

/**
 * Run the CLI. Returns { child, done }; child is null when it could not start.
 * done resolves to { cliError, texts, denials, asked }, plus missing: true when the command was not found,
 * and sessionLost: true when the session to continue does not exist any more.
 * hooks: onSession(id), onText(content), onTool(description), onDelta(key, text)
 */
export function runCli(agent, { prompt, sessionId, cwd, args: more }, hooks) {
  const { cmd, args, stdin } = buildCommand(agent, { prompt, sessionId, args: more });
  const failed = (err) => ({
    texts: [], denials: [], asked: false, missing: err.code === 'ENOENT',
    cliError: { ENOENT: `Command "${cmd}" not found. Check the command in AI Agents.`, E2BIG: 'The prompt is too long for this CLI. Shorten the skills, or a Claude agent.' }[err.code] || err.message,
  });
  const env = { ...process.env };
  delete env.CLAUDECODE; // keeps Claude CLI from refusing to run nested
  let child;
  try {
    // detached: its own process group, so Stop also ends the processes it started.
    // Not on Windows: there it leaves the CLI without a console, and every command the CLI runs opens a window.
    child = spawn(cmd, args, { cwd, env, detached: !IS_WINDOWS, windowsHide: true, stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  } catch (err) {
    return { child: null, done: Promise.resolve(failed(err)) };
  }
  if (stdin) {
    child.stdin.on('error', () => {}); // the CLI may exit before reading everything; its exit code tells why
    child.stdin.end(stdin);
  }

  const texts = [];
  const raw = [];
  const buffers = new Map();
  let session = null;
  let result = null;
  let asked = false;
  let stderr = '';
  const say = (content) => {
    texts.push(content);
    hooks.onText(content);
  };
  const ev = {
    session: (id) => { if (id !== session) { session = id; hooks.onSession(id); } },
    text: (delta, key) => {
      buffers.set(key, (buffers.get(key) || '') + delta);
      hooks.onDelta(key, buffers.get(key));
    },
    textEnd: (key) => {
      const content = buffers.get(key)?.replaceAll('\r\n', '\n').trim();
      buffers.delete(key);
      if (content) say(content);
    },
    tool: (description) => hooks.onTool(description),
    ask: () => { asked = true; },
    result: ({ error, text, denials, lost }) => { result = { error: String(error), text: typeof text === 'string' ? text.trim() : '', denials, lost }; },
  };
  const parse = PARSERS[agent.type](ev);
  const handleLine = (line) => {
    const l = line.trim();
    if (!l) return;
    try {
      parse(JSON.parse(l));
    } catch (e) { // not JSON, or not in the expected form
      if (e.code) console.error(e); // a hook failed, e.g. the database cannot be written
      raw.push(l);
    }
  };

  // setEncoding keeps multi-byte characters whole when they are split across chunks
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  let pending = '';
  child.stdout.on('data', (chunk) => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    lines.forEach(handleLine);
  });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-20000); });

  const done = new Promise((resolve) => {
    child.on('error', (err) => resolve(failed(err)));
    // A process the CLI left behind may keep the output open. Do not wait for it.
    child.on('exit', () => setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); }, 2000).unref());
    child.on('close', (code, signal) => {
      handleLine(pending);
      for (const key of [...buffers.keys()]) ev.textEnd(key); // text that was never closed
      if (!texts.length && result?.text && !result.error) say(result.text);
      let cliError = result?.error || '';
      if (signal) cliError ||= `The CLI was terminated (${signal})`;
      else if (code !== 0) cliError ||= stderr.trim() || raw.join('\n') || `The CLI exited with code ${code}`;
      else if (!result) cliError = raw.join('\n') || stderr.trim() || 'The CLI ended without a final result';
      const sessionLost = !!result?.lost || /No conversation found with session ID/.test(cliError + stderr);
      resolve({ cliError: cliError.slice(-2000), texts, denials: result?.denials || [], asked, sessionLost });
    });
  });
  return { child, done };
}
