// Drives the real server over HTTP and WebSocket. A small fake CLI stands in for Claude, so no tokens are used.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';

const ROOT = path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '..');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-test-')));
const DATA = path.join(TMP, 'data');
const REPO = path.join(TMP, 'repo');
const CLI = path.join(TMP, 'fake-cli.cjs');
const STEPS = ['plan', 'coding', 'review', 'test'];

// Does what agent.json in the project folder says, and records what it received in last.json
const FAKE_CLI = `#!${process.execPath}
const fs = require('fs');
const a = JSON.parse(fs.readFileSync('agent.json', 'utf8'));
const out = (o) => console.log(JSON.stringify(o));
const prompt = process.argv.includes('--verbose') ? fs.readFileSync(0, 'utf8') : process.argv.at(-1);
fs.writeFileSync('last.json', JSON.stringify({ args: process.argv.slice(2), prompt }));
out({ type: 'system', session_id: a.session || 'session-1' });
if (a.tool) out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: a.tool } }] } });
if (a.text) out({ type: 'assistant', message: { content: [{ type: 'text', text: a.text }] } });
if (a.hang) {
  const child = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  fs.writeFileSync('child.pid', String(child.pid));
  setInterval(() => {}, 1000);
} else if (a.exit) { console.error('boom'); process.exitCode = a.exit; }
else if (!a.noResult) out({ type: 'result', subtype: 'success', result: a.text, permission_denials: a.denials || [] });
`;

let server, port;
async function start() {
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: port, HOST: '127.0.0.1', KANBAN_DATA_DIR: DATA }, stdio: ['ignore', 'pipe', 'inherit'] });
  await once(server.stdout, 'data');
}
async function stop() {
  const exited = once(server, 'exit');
  server.kill();
  await exited;
}
async function call(method, url, body) {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}
async function ok(method, url, body) {
  const r = await call(method, url, body);
  assert.equal(r.status, 200, `${method} ${url}: ${JSON.stringify(r.data)}`);
  return r.data;
}
const fails = async (status, method, url, body) => {
  const r = await call(method, url, body);
  assert.equal(r.status, status, `${method} ${url}: ${JSON.stringify(r.data)}`);
  return r.data.error;
};
const get = (id) => ok('GET', `/api/tasks/${id}`);
const act = (id, action, body) => ok('POST', `/api/tasks/${id}/${action}`, body);
const step = (task, name) => task.steps.find((s) => s.step === name);
const fake = (script) => fs.writeFileSync(path.join(REPO, 'agent.json'), JSON.stringify(script));
const last = () => JSON.parse(fs.readFileSync(path.join(REPO, 'last.json'), 'utf8'));
async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out: ${what}`);
}
const settled = (id) => until(async () => { const t = await get(id); return t.state !== 'running' && t; }, 'the run to end');
async function run(id, script, body = {}, action = 'run') {
  fake(script);
  await act(id, action, body);
  return settled(id);
}
const newTask = (title = 'Add login') => ok('POST', '/api/tasks', { project_id: project.id, title, description: 'With email' });
const PLAN = '# Plan\n\n## Goal\nLogin works\n\nRESULT: DONE';
/** A task whose steps before `target` all succeeded */
async function taskAt(target) {
  const { id } = await newTask();
  for (const s of STEPS.slice(0, STEPS.indexOf(target))) {
    await run(id, { text: s === 'plan' ? PLAN : `${s} report\nRESULT: ${s === 'coding' ? 'DONE' : 'PASS'}` });
    await act(id, 'next', { step: s });
  }
  return id;
}

let project, agent, skills;
before(async () => {
  fs.mkdirSync(REPO, { recursive: true });
  fs.writeFileSync(CLI, FAKE_CLI, { mode: 0o755 });
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  port = probe.address().port;
  await new Promise((r) => probe.close(r));
  await start();
  skills = await ok('GET', '/api/skills');
  const seeded = { agents: await ok('GET', '/api/agents'), groups: await ok('GET', '/api/skill-groups'), projects: await ok('GET', '/api/projects') };
  assert.deepEqual([seeded.agents.length, seeded.groups.length, skills.length, seeded.projects.length], [2, 8, 39, 0]);
  agent = await ok('POST', '/api/agents', { type: 'claude', command: CLI });
  const byName = (name) => skills.find((s) => s.name === name).id;
  project = await ok('POST', '/api/projects', {
    path: REPO, prompt: 'Project rule', steps: Object.fromEntries(STEPS.map((s) => [s, { agent_id: agent.id, skill_ids: s === 'coding' ? [byName('Laravel')] : [] }])),
  });
});
after(async () => {
  await stop();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('agents: automatic names, validation and delete rules', async () => {
  assert.equal(agent.name, 'claude_default_2');
  const spare = await ok('POST', '/api/agents', { type: 'claude', command: 'x', model: 'opus', effort: 'high' });
  assert.equal(spare.name, 'claude_opus_high');
  await fails(400, 'POST', '/api/agents', { type: 'constructor', command: 'x' });
  await fails(400, 'POST', '/api/agents', { type: 'claude', command: '' });
  assert.match(await fails(400, 'DELETE', `/api/agents/${agent.id}`), /used by "repo"/);
  const { id } = await newTask();
  assert.equal((await ok('PUT', `/api/tasks/${id}/agent`, { step: 'plan', agent_id: spare.id })).agent_id, spare.id);
  await ok('DELETE', `/api/agents/${spare.id}`);
  assert.equal((await get(id)).agent_id, null);
});

test('skills and groups: edit, reset, custom items', async () => {
  const laravel = skills.find((s) => s.name === 'Laravel');
  const url = `/api/skills/${laravel.id}`;
  assert.equal((await ok('PUT', url, { content: 'Mine' })).is_edited, true);
  assert.deepEqual(await ok('PUT', url, { reset: true }), laravel);
  await fails(400, 'DELETE', url);
  const group = await ok('POST', '/api/skill-groups', { name: 'Ops' });
  await fails(400, 'POST', '/api/skill-groups', { name: 'ops' });
  const skill = await ok('POST', '/api/skills', { name: 'Deploy', group_id: group.id, content: 'Rule' });
  assert.match(JSON.stringify(skill), /"is_default":false/);
  await fails(400, 'DELETE', `/api/skill-groups/${group.id}`);
  await ok('DELETE', `/api/skills/${skill.id}`);
  await ok('DELETE', `/api/skill-groups/${group.id}`);
});

test('projects: invalid settings are refused as a whole', async () => {
  const steps = project.steps;
  await fails(400, 'POST', '/api/projects', { path: REPO, steps: { plan: steps.plan } });
  await fails(400, 'POST', '/api/projects', { path: path.join(TMP, 'missing'), steps });
  await fails(400, 'PUT', `/api/projects/${project.id}`, { name: 'Changed', steps: { plan: { skill_ids: [99999] } } });
  const [same] = await ok('GET', '/api/projects');
  assert.equal(same.name, 'repo');
});

test('folders and file suggestions', async () => {
  fs.mkdirSync(path.join(REPO, 'src'), { recursive: true });
  for (const f of ['src/login.js', '.env', 'secret.txt']) fs.writeFileSync(path.join(REPO, f), '');
  assert.deepEqual(await ok('GET', `/api/projects/${project.id}/files?q=login`), ['src/login.js']);
  assert.deepEqual(await ok('GET', `/api/projects/${project.id}/files?q=secret`), []);
  assert.deepEqual((await ok('GET', `/api/fs/list?path=${encodeURIComponent(REPO)}`)).dirs.map((d) => d.name), ['src']);
  await fails(400, 'GET', '/api/fs/list?path=/does/not/exist');
});

test('a task goes from Plan to Done and every step receives the earlier results', async () => {
  const { id, state, step: column } = await newTask();
  assert.deepEqual([column, state], ['plan', 'idle']);
  await fails(409, 'POST', `/api/tasks/${id}/next`, { step: 'plan' });
  let t = await run(id, { text: PLAN, tool: 'ls' }, { step: 'plan', content: 'Use sessions' });
  assert.equal(step(t, 'plan').result, '# Plan\n\n## Goal\nLogin works');
  assert.equal(t.actions.next, 'coding');
  assert.ok(t.messages.some((m) => m.role === 'tool' && m.content === 'Bash: ls'));
  assert.doesNotMatch(last().prompt, /# Laravel/);
  await act(id, 'next', { step: 'plan' });
  await fails(409, 'POST', `/api/tasks/${id}/run`, { step: 'plan' });
  await run(id, { text: 'Changed a.js\nRESULT: DONE' });
  assert.match(last().prompt, /Login works/);
  assert.match(last().prompt, /# Laravel/);
  assert.match(last().prompt, /Project rule/);
  assert.match(last().prompt, /Use sessions/);
  await act(id, 'next');
  t = await run(id, { text: 'No problems\n**RESULT: PASS**' });
  assert.match(last().prompt, /Login works[\s\S]*Changed a\.js/);
  assert.equal(t.verdict, 'pass');
  await act(id, 'next');
  await run(id, { text: 'All green\nRESULT: PASS' });
  assert.match(last().prompt, /Login works[\s\S]*Changed a\.js[\s\S]*No problems/);
  await act(id, 'next');
  t = await get(id);
  assert.deepEqual([t.step, t.actions.returnTo], ['done', STEPS]);
  await fails(409, 'PUT', `/api/tasks/${id}/documents/plan.md`, { content: 'x', run_count: 1 });
});

test('a failed review goes back to Coding with its report', async () => {
  const id = await taskAt('review');
  let t = await run(id, { text: 'Bug in a.js\nRESULT: FAIL' });
  assert.deepEqual([t.verdict, t.actions.next, t.actions.returnTo], ['fail', null, ['plan', 'coding']]);
  await act(id, 'return', { step: 'review', to: 'coding', content: 'Please fix' });
  t = await get(id);
  assert.deepEqual([t.step, t.stale, t.actions.next], ['coding', 1, null]);
  t = await run(id, { text: 'Fixed\nRESULT: DONE' });
  assert.match(last().prompt, /<returned_work>[\s\S]*Bug in a\.js/);
  assert.match(last().prompt, /Please fix/);
  assert.equal(step(t, 'review').stale, 1);
});

test('how runs end', async () => {
  const { id } = await newTask();
  const cases = [
    [{ text: 'Which one?\nRESULT: NEEDS_INPUT' }, 'waiting'],
    [{ text: 'Shall I continue?' }, 'waiting'],
    [{ text: 'Refused', denials: [{ tool_name: 'Bash', tool_input: { command: 'rm x' } }] }, 'waiting'],
    [{ text: 'x\nRESULT: MAYBE' }, 'error'],
    [{ text: 'x', exit: 3 }, 'error'],
    [{ noResult: true }, 'error'],
    [{ text: 'Plan\nRESULT: DONE' }, 'done'],
  ];
  for (const [script, state] of cases) assert.equal((await run(id, script)).state, state, JSON.stringify(script));
  // A failed run keeps the last result but locks the task
  const t = await run(id, { text: 'x', exit: 3 });
  assert.deepEqual([step(t, 'plan').result, t.actions.next, t.actions.run], ['Plan', null, true]);
  assert.match(t.messages.at(-1).content, /boom/);
  const review = await taskAt('review');
  assert.equal((await run(review, { text: 'Fine\nRESULT: PASS\nbut check a.js' })).state, 'error');
  assert.equal((await run(review, { text: 'No verdict here' })).state, 'error');
});

test('reply resumes the session, unless the agent changed', async () => {
  const { id } = await newTask();
  await run(id, { text: 'Which database?\nRESULT: NEEDS_INPUT', session: 'abc' });
  await fails(400, 'POST', `/api/tasks/${id}/reply`, { content: ' ' });
  await run(id, { text: 'Which port?\nRESULT: NEEDS_INPUT', session: 'abc' }, { content: 'MySQL' }, 'reply');
  assert.equal(last().args[last().args.indexOf('--resume') + 1], 'abc');
  assert.match(last().prompt, /^MySQL/);
  const other = await ok('POST', '/api/agents', { type: 'claude', command: CLI, model: 'haiku' });
  await ok('PUT', `/api/tasks/${id}/agent`, { step: 'plan', agent_id: other.id });
  const t = await run(id, { text: PLAN }, { content: '3306' }, 'reply');
  assert.ok(!last().args.includes('--resume'));
  assert.match(last().prompt, /<conversation>[\s\S]*Which port\?/);
  assert.equal(step(t, 'plan').agent_name, 'claude_haiku');
});

test('antigravity receives the prompt as an argument; a missing command is explained', async () => {
  const agy = await ok('POST', '/api/agents', { type: 'antigravity', command: CLI, model: 'gem', extra_args: '--flag "a b"' });
  const { id } = await newTask();
  await ok('PUT', `/api/tasks/${id}/agent`, { step: 'plan', agent_id: agy.id });
  await run(id, { text: 'x' });
  assert.equal(last().args.at(-2), '-p');
  assert.ok(last().args.includes('a b'));
  await ok('PUT', `/api/agents/${agy.id}`, { command: 'no-such-cli' });
  const t = await run(id, {});
  assert.match(t.messages.at(-1).content, /"no-such-cli" not found/);
});

test('stop ends the CLI and its child processes', async () => {
  const { id } = await newTask();
  fs.rmSync(path.join(REPO, 'child.pid'), { force: true });
  fake({ hang: true });
  await act(id, 'run');
  const pid = await until(() => fs.existsSync(path.join(REPO, 'child.pid')) && Number(fs.readFileSync(path.join(REPO, 'child.pid'), 'utf8')), 'the child');
  await fails(409, 'POST', `/api/tasks/${id}/run`);
  await act(id, 'stop');
  assert.equal((await settled(id)).state, 'stopped');
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'the child to end');
});

test('messages and attachments', async () => {
  const { id } = await newTask();
  const form = new FormData();
  form.append('files', new Blob(['<script>']), 'báo cáo.html');
  const [file] = await (await fetch(`http://127.0.0.1:${port}/api/tasks/${id}/uploads`, { method: 'POST', body: form })).json();
  assert.equal(file.name, 'báo cáo.html');
  const served = await fetch(`http://127.0.0.1:${port}${file.url}`);
  assert.equal(served.headers.get('content-security-policy'), 'sandbox');
  const t = await run(id, { text: PLAN }, { content: 'Look', attachments: [file, { path: '/etc/passwd', name: 'x' }] });
  const message = t.messages.find((m) => m.role === 'user');
  assert.deepEqual(message.attachments.map((a) => a.path), [file.path]);
  assert.ok(last().prompt.includes(file.path));
  await ok('DELETE', `/api/tasks/${id}/messages/${message.id}`);
  assert.ok(!(await get(id)).messages.some((m) => m.role === 'user'));
  await fails(404, 'GET', '/api/tasks/99999');
});

test('other origins and hosts are refused; live events reach the page', async () => {
  const status = (headers) => new Promise((resolve) => { http.get({ port, host: '127.0.0.1', path: '/api/meta', headers }, (r) => { r.resume(); resolve(r.statusCode); }); });
  assert.equal(await status({ origin: 'http://evil.test' }), 403);
  assert.equal(await status({ host: 'evil.test' }), 403);
  const evil = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'http://evil.test' });
  assert.match((await once(evil, 'error'))[0].message, /401/);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await once(ws, 'open');
  const types = new Set();
  ws.on('message', (m) => types.add(JSON.parse(m).type));
  const { id } = await newTask();
  await run(id, { text: PLAN });
  await ok('DELETE', `/api/tasks/${id}`);
  await until(() => types.has('task_deleted'), 'the events');
  assert.deepEqual([...types].sort(), ['delta', 'log_cleared', 'message', 'task', 'task_deleted']);
  ws.close();
});

test('a restart keeps the data and marks interrupted runs', async () => {
  const { id } = await newTask();
  fake({ hang: true });
  await act(id, 'run');
  const exited = once(server, 'exit');
  server.kill('SIGKILL');
  await exited;
  await start();
  const t = await get(id);
  assert.equal(t.state, 'error');
  assert.match(t.messages.at(-1).content, /Interrupted/);
  assert.equal((await ok('GET', '/api/skills')).length, 39);
  try { process.kill(Number(fs.readFileSync(path.join(REPO, 'child.pid'), 'utf8'))); } catch { /* already gone */ }
});

// ---------- Step documents ----------
test('plan.md can be downloaded and edited, and Coding works from the edited version', async () => {
  const id = await taskAt('coding');
  const res = await fetch(`http://127.0.0.1:${port}/api/tasks/${id}/documents/plan.md`);
  assert.equal(await res.text(), '# Plan\n\n## Goal\nLogin works\n');
  assert.match(res.headers.get('content-type'), /text\/markdown/);
  assert.match(res.headers.get('content-disposition'), /attachment/);
  await fails(404, 'GET', `/api/tasks/${id}/documents/coding.md`);
  await fails(404, 'GET', `/api/tasks/${id}/documents/other.md`);

  const { run_count } = step(await get(id), 'plan');
  await ok('PUT', `/api/tasks/${id}/documents/plan.md`, { content: '# Plan\nEdited by hand', run_count });
  await run(id, { text: 'Coded\nRESULT: DONE' });
  assert.match(last().prompt, /<document name="plan\.md">[\s\S]*Edited by hand/);
  assert.doesNotMatch(last().prompt, /Login works/);
  await act(id, 'next');
  await run(id, { text: 'Fine\nRESULT: PASS' });
  assert.match(last().prompt, /<document name="plan\.md">[\s\S]*Edited by hand[\s\S]*<document name="coding\.md">[\s\S]*Coded/);

  // Later results no longer match the plan
  const t = await ok('PUT', `/api/tasks/${id}/documents/plan.md`, { content: '# Plan v3', run_count });
  assert.deepEqual(t.steps.map((s) => s.stale), [0, 1, 1, 0]);
  assert.equal(t.actions.next, null);
});

test('editing the plan: refused when empty, outdated, missing or running; unlocks a returned Plan', async () => {
  const { id } = await newTask();
  const url = `/api/tasks/${id}/documents/plan.md`;
  await fails(404, 'PUT', url, { content: 'x', run_count: 0 });
  await run(id, { text: PLAN });
  await fails(400, 'PUT', url, { content: '  ', run_count: 1 });
  await fails(409, 'PUT', url, { content: 'x', run_count: 0 });
  await act(id, 'next');
  await run(id, { text: 'Which one?\nRESULT: NEEDS_INPUT' });
  await ok('PUT', url, { content: 'New plan', run_count: 1 });
  // The old session knows the old plan, so the answer starts a new one
  await run(id, { text: 'Coded\nRESULT: DONE' }, { content: 'This one' }, 'reply');
  assert.ok(!last().args.includes('--resume'));
  assert.match(last().prompt, /New plan/);
  await fails(400, 'PUT', `/api/tasks/${id}/documents/coding.md`, { content: 'x', run_count: 0 });
  await act(id, 'return', { to: 'plan' });
  assert.equal((await get(id)).actions.next, null);
  const t = await ok('PUT', url, { content: 'Newer plan', run_count: 1 });
  assert.deepEqual([t.state, t.stale, t.actions.next], ['done', 0, 'coding']);
  fake({ hang: true });
  await act(id, 'run');
  await fails(409, 'PUT', url, { content: 'x', run_count: 2 });
  await act(id, 'stop');
  await settled(id);
});
