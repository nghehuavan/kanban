import { spawn } from 'node:child_process';
import { UPLOAD_DIR } from './db.js';

/**
 * Split a simple shell-like argument string; supports "..." and '...'.
 */
export function splitArgs(str = '') {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(str))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/**
 * Build the command + arguments for each agent type.
 * Returns { cmd, args, stdin }, where stdin is the prompt to write to stdin (if any).
 */
export function buildCommand(agent, { prompt, sessionId, cwd, files = [] }) {
  const extra = splitArgs(agent.extra_args);
  // An --effort typed in the extra arguments wins over the brain's setting
  const effort = agent.effort && !extra.some((a) => /^--?effort(=|$)/.test(a)) ? ['--effort', agent.effort] : [];
  const safePrompt = prompt.startsWith('-') ? ' ' + prompt : prompt;
  switch (agent.type) {
    case 'claude': {
      const args = ['-p', '--output-format', 'stream-json', '--verbose', '--add-dir', UPLOAD_DIR];
      if (sessionId) args.push('--resume', sessionId);
      if (agent.model) args.push('--model', agent.model);
      args.push(...effort);
      if (agent.auto_approve) args.push('--dangerously-skip-permissions');
      args.push(...extra);
      return { cmd: agent.command, args, stdin: prompt };
    }
    case 'antigravity': {
      const args = ['--output-format', 'stream-json', '--add-dir', UPLOAD_DIR];
      if (sessionId) args.push('--conversation', sessionId);
      if (agent.model) args.push('--model', agent.model);
      args.push(...effort);
      if (agent.auto_approve) args.push('--dangerously-skip-permissions');
      args.push(...extra, '-p', safePrompt);
      return { cmd: agent.command, args };
    }
    case 'opencode': {
      const args = ['run', '--format', 'json', '--dir', cwd];
      if (sessionId) args.push('--session', sessionId);
      if (agent.model) args.push('--model', agent.model);
      if (agent.auto_approve) args.push('--dangerously-skip-permissions');
      for (const f of files) args.push('--file', f);
      args.push(...extra, safePrompt);
      return { cmd: agent.command, args };
    }
    default:
      throw new Error(`Unsupported agent type: ${agent.type}`);
  }
}

/** Kill the agent's whole process group */
export function killTree(child, signal = 'SIGTERM') {
  try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already exited */ } }
}

/** A final reply ending in a question means the agent needs input */
export function looksLikeQuestion(text = '') {
  const tail = text.trim().split('\n').filter(Boolean).slice(-3).join('\n');
  return /\?\s*(\*\*|`|\))?\s*$/m.test(tail);
}

function summarizeTool(name, input) {
  if (!input || typeof input !== 'object') return `🔧 ${name}`;
  const hint = input.command || input.file_path || input.path || input.pattern || input.url || input.description || input.title;
  return `🔧 ${name}${hint ? ': ' + String(hint).slice(0, 200) : ''}`;
}

/**
 * Parser per agent type. Each takes one parsed JSON line and calls:
 *  ev.session(id), ev.text(delta, key), ev.textEnd(key), ev.tool(desc), ev.result({text,isError,waiting,note})
 */
function makeParser(type, ev) {
  let n = 0;
  if (type === 'claude') {
    return (o) => {
      if (o.session_id) ev.session(o.session_id);
      if (o.type === 'assistant' && o.message?.content) {
        for (const c of o.message.content) {
          if (c.type === 'text' && c.text) { const k = 'c' + n++; ev.text(c.text, k); ev.textEnd(k); }
          else if (c.type === 'tool_use') {
            ev.tool(summarizeTool(c.name, c.input));
            if (c.name === 'AskUserQuestion') ev.flagWaiting();
          }
        }
      } else if (o.type === 'result' || (!o.type && typeof o.result === 'string' && o.session_id)) {
        const denials = o.permission_denials || [];
        ev.result({
          text: o.result || '',
          isError: !!o.is_error && !denials.length,
          waiting: denials.length > 0,
          note: denials.length
            ? `Agent needs permission: ${denials.map((d) => summarizeTool(d.tool_name, d.tool_input).replace('🔧 ', '')).join('; ')}.\nReply to continue, or enable "Auto-approve permissions" for this brain.`
            : '',
        });
      }
    };
  }
  if (type === 'antigravity') {
    const seenSteps = new Set();
    return (o) => {
      if (o.conversation_id) ev.session(o.conversation_id);
      if (o.event === 'step_update') {
        const s = o.step_update || {};
        if (s.conversation_id) ev.session(s.conversation_id);
        const key = 'step' + s.step_index;
        if (s.step_type === 'agent_response') {
          if (s.text_delta) ev.text(s.text_delta, key);
          if (s.state === 'DONE') ev.textEnd(key);
        } else if (s.step_type && s.step_type !== 'user_input' && !seenSteps.has(key)) {
          seenSteps.add(key);
          ev.tool(`🔧 ${s.step_type}${s.title ? ': ' + s.title : ''}`);
          if (/ask_(question|permission|custom_permission)/.test(s.step_type)) ev.flagWaiting();
        }
      } else if (o.event === 'result') {
        const r = o.result || {};
        if (r.conversation_id) ev.session(r.conversation_id);
        const status = String(r.status || '');
        const waiting = /WAIT|INPUT|PERMISSION|QUESTION|REVIEW/i.test(status);
        ev.result({ text: r.response || '', isError: !waiting && status !== 'SUCCESS', waiting, note: status !== 'SUCCESS' ? `Status: ${status}` : '' });
      } else if (o.event === 'error' || o.error) {
        ev.result({ text: '', isError: true, note: JSON.stringify(o.error || o) });
      }
    };
  }
  // opencode (JSON event format: {type, sessionID, part})
  return (o) => {
    const sid = o.sessionID || o.session_id || o.part?.sessionID;
    if (sid) ev.session(sid);
    const part = o.part || {};
    if (o.type === 'text' || part.type === 'text') {
      if (part.text) { const k = part.id || 'oc' + n++; ev.text(part.text, k); ev.textEnd(k); }
    } else if (o.type === 'tool_use' || o.type === 'tool' || part.type === 'tool') {
      const st = part.state || {};
      ev.tool(summarizeTool(part.tool || o.tool || 'tool', st.input || { title: st.title }));
    } else if (o.type === 'permission' || /permission/.test(o.type || '')) {
      ev.flagWaiting();
    } else if (o.type === 'error') {
      ev.result({ text: '', isError: true, note: o.error?.data?.message || o.error?.message || JSON.stringify(o.error || o) });
    }
  };
}

/**
 * Run the agent. Returns { child, done: Promise }.
 * hooks: onSession(id), onMessage(role, content), onDelta(key, text)
 */
export function runAgent(agent, opts, hooks) {
  const { cmd, args, stdin } = buildCommand(agent, opts);
  const env = { ...process.env };
  delete env.CLAUDECODE; // keeps Claude CLI from refusing to run nested
  // detached: own process group so Stop can also kill child processes (e.g. opencode wrapper -> .opencode)
  const child = spawn(cmd, args, { cwd: opts.cwd, env, detached: true, stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  if (stdin) { child.stdin.write(stdin); child.stdin.end(); }

  let sessionId = null;
  let result = null;
  let waitingFlag = false;
  let lastText = '';
  const buffers = new Map();
  const raw = [];
  let stderr = '';

  const ev = {
    session: (id) => { if (id && id !== sessionId) { sessionId = id; hooks.onSession?.(id); } },
    text: (delta, key) => {
      buffers.set(key, (buffers.get(key) || '') + delta);
      hooks.onDelta?.(String(key), buffers.get(key));
    },
    textEnd: (key) => {
      const t = buffers.get(key);
      if (t && t.trim()) { lastText = t; hooks.onMessage?.('assistant', t.trim(), String(key)); }
      buffers.delete(key);
    },
    tool: (desc) => hooks.onMessage?.('tool', desc),
    flagWaiting: () => { waitingFlag = true; },
    result: (r) => { result = r; },
  };
  const parse = makeParser(agent.type, ev);

  let pending = '';
  child.stdout.on('data', (chunk) => {
    pending += chunk.toString();
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) handleLine(line);
  });
  child.stderr.on('data', (c) => { stderr += c.toString(); if (stderr.length > 20000) stderr = stderr.slice(-20000); });

  function handleLine(line) {
    const l = line.trim();
    if (!l) return;
    try { parse(JSON.parse(l)); } catch { raw.push(l); }
  }

  const done = new Promise((resolve) => {
    child.on('error', (err) => {
      resolve({ state: 'error', sessionId, note: err.code === 'ENOENT' ? `Command "${cmd}" not found. Check the command path in AI Brains.` : err.message });
    });
    child.on('close', (code, signal) => {
      if (pending) handleLine(pending);
      for (const key of [...buffers.keys()]) ev.textEnd(key); // flush unfinished text
      if (signal) return resolve({ state: 'idle', sessionId, note: 'Agent stopped.' });
      if (!lastText && result?.text) { lastText = result.text; hooks.onMessage?.('assistant', result.text.trim()); }
      if (!lastText && raw.length) { lastText = raw.join('\n'); hooks.onMessage?.('assistant', lastText); }

      let state;
      let note = result?.note || '';
      if (result?.isError || (code !== 0 && !result)) {
        state = 'error';
        if (!note) note = (stderr.trim() || `Agent exited with code ${code}`).slice(-2000);
      } else if (result?.waiting || waitingFlag || looksLikeQuestion(lastText)) {
        state = 'waiting';
      } else {
        state = 'done';
      }
      resolve({ state, sessionId, note });
    });
  });

  return { child, done };
}
