import { tempProject, writeDocument } from '../test-support/setup.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { db } from '../server/db.js';
import { saveAgent, saveProject } from '../server/settings.js';
import { createTask, nextStep } from '../server/tasks.js';
import { TOOLS, callTool, handleRpc } from '../server/assistant-tools.js';

const context = (project) => ({ projectId: project.id, propose: () => ({}) });
const ids = (result) => result.tasks.map((t) => t.id);

test('search ignores case, accents and Unicode form', () => {
  const p = tempProject('A');
  const t = createTask({ project_id: p.id, title: 'Đăng nhập'.normalize('NFD') });
  createTask({ project_id: p.id, title: 'Export' });
  for (const query of ['dang nhap', 'ĐĂNG NHẬP', 'đăng nhập']) {
    assert.deepEqual(ids(callTool('find_tasks', { query }, context(p))), [t.id], query);
  }
});
test('search says where it found the text', () => {
  const p = tempProject('Where');
  const t = createTask({ project_id: p.id, title: 'One', description: 'about invoices' });
  writeDocument(t.id, 'plan', 'Round the invoices');
  const [found] = callTool('find_tasks', { query: 'INVOICES' }, context(p)).tasks;
  assert.deepEqual(found.found_in, ['description', 'plan.md']);
});
test('tasks of other projects appear only when asked for', () => {
  const [a, b] = [tempProject('Own'), tempProject('Other')];
  const own = createTask({ project_id: a.id, title: 'zebra one' });
  const other = createTask({ project_id: b.id, title: 'zebra two' });
  assert.deepEqual(ids(callTool('find_tasks', { query: 'zebra' }, context(a))), [own.id]);
  assert.deepEqual(ids(callTool('find_tasks', { query: 'zebra', all_projects: true }, context(a))), [own.id, other.id]);
  assert.deepEqual(ids(callTool('find_tasks', { project_id: b.id }, context(a))), [other.id]);
});
test('tasks can be filtered by step and verdict', () => {
  const p = tempProject('Filter');
  const failed = createTask({ project_id: p.id, title: 'failed' });
  createTask({ project_id: p.id, title: 'new' });
  nextStep(failed.id, { step: 'plan', to: 'review' });
  writeDocument(failed.id, 'review', 'Problems', 'fail');
  assert.deepEqual(ids(callTool('find_tasks', { verdict: 'fail' }, context(p))), [failed.id]);
  assert.deepEqual(ids(callTool('find_tasks', { step: 'review', state: 'done' }, context(p))), [failed.id]);
});
test('a long list says how many tasks there are', () => {
  const p = tempProject('Many');
  for (let i = 0; i < 55; i++) createTask({ project_id: p.id, title: `t${i}` });
  const { total, tasks } = callTool('find_tasks', {}, context(p));
  assert.equal(total, 55);
  assert.equal(tasks.length, 50);
});
test('a long document comes in parts', () => {
  const p = tempProject('Long');
  const t = createTask({ project_id: p.id, title: 'long' });
  const original = 'a'.repeat(40000) + 'b'.repeat(40000) + 'c'.repeat(10000);
  writeDocument(t.id, 'plan', original);
  const part = (offset) => callTool('get_document', { task_id: t.id, step: 'plan', offset }, context(p));
  const first = part(), second = part(40000), last = part(80000);
  assert.equal(first.content.length, 40000);
  assert.equal(first.next_offset, 40000);
  assert.equal(second.next_offset, 80000);
  assert.equal(last.next_offset, null);
  assert.equal(first.content + second.content + last.content, original);
});
test('a task is described without the text of its documents', () => {
  const p = tempProject('Task');
  const t = createTask({ project_id: p.id, title: 'T', description: 'D' });
  writeDocument(t.id, 'plan', 'THE-PLAN-TEXT');
  const task = callTool('get_task', { task_id: t.id }, context(p));
  assert.equal(task.description, 'D');
  assert.equal(task.steps[0].state, 'done');
  assert.deepEqual(task.documents.map((d) => [d.step, d.version]), [['plan', 1]]);
  assert.ok(!JSON.stringify(task).includes('THE-PLAN-TEXT'));
});
test('messages leave out the log and name the documents', () => {
  const p = tempProject('Messages');
  const t = createTask({ project_id: p.id, title: 'T' });
  const add = db.prepare("INSERT INTO messages (task_id, step, role, content, final) VALUES (?, 'plan', ?, ?, ?)");
  add.run(t.id, 'user', 'Please hurry', 0);
  add.run(t.id, 'tool', 'Read: secret-log', 0);
  add.run(t.id, 'assistant', 'thinking aloud', 0);
  add.run(t.id, 'assistant', 'Which format?', 1);
  writeDocument(t.id, 'plan', 'x');
  const { content, next_offset: next } = callTool('get_messages', { task_id: t.id }, context(p));
  assert.match(content, /Please hurry/);
  assert.match(content, /Which format\?/);
  assert.match(content, /plan\.md v1/);
  assert.ok(!content.includes('secret-log') && !content.includes('thinking aloud'));
  assert.equal(next, null);
});
test('settings and knowledge of a project can be read', () => {
  const p = tempProject('Settings');
  saveProject(p.id, { rules: 'RULE', steps: { coding: { skills: 'SKILL' } }, knowledge: [{ kind: 'business', content: 'It sells tea', steps: ['plan'] }] });
  const project = callTool('get_project', {}, context(p));
  assert.equal(project.rules, 'RULE');
  assert.equal(project.steps.coding.skills, 'SKILL');
  assert.equal(project.steps.coding.agent, 'claude_default');
  assert.deepEqual(project.knowledge.map((k) => [k.kind, k.length]), [['business', 12]]);
  assert.equal(callTool('get_knowledge', { kind: 'business' }, context(p)).content, 'It sells tea');
  assert.throws(() => callTool('get_knowledge', { kind: 'architecture' }, context(p)), /no such knowledge/i);
});
test('projects are listed with their number of tasks', () => {
  const p = tempProject('Counted');
  createTask({ project_id: p.id, title: 'T' });
  const row = callTool('list_projects', {}, context(p)).find((x) => x.id === p.id);
  assert.deepEqual(row.tasks, { plan: 1, coding: 0, review: 0, test: 0, done: 0 });
});
test('agents never expose their command or arguments', () => {
  const p = tempProject('Agents');
  const a = saveAgent(null, { type: 'claude', command: '/opt/SECRET-CMD', extra_args: '--key SECRET-ARG' });
  saveProject(p.id, { steps: { plan: { agent_id: a.id } } });
  const text = JSON.stringify([callTool('list_agents', {}, context(p)), callTool('get_project', {}, context(p))]);
  assert.ok(text.includes(a.name));
  assert.ok(!text.includes('SECRET') && !text.includes('extra_args') && !text.includes('"command"'));
});

test('rpc: the handshake and the list of tools', () => {
  const ctx = context(tempProject('Rpc'));
  const start = handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }, ctx);
  assert.equal(start.result.protocolVersion, '2025-11-25');
  assert.deepEqual(start.result.capabilities, { tools: {} });
  assert.equal(handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
  const { tools } = handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx).result;
  assert.deepEqual(tools, TOOLS);
  assert.ok(tools.every((t) => t.name && t.description && t.inputSchema.type === 'object'));
  assert.equal(handleRpc({ jsonrpc: '2.0', id: 3, method: 'nope' }, ctx).error.code, -32601);
});
test('rpc: calling a tool, and one that fails', () => {
  const p = tempProject('Call');
  const t = createTask({ project_id: p.id, title: 'Hello' });
  const call = (name, args) => handleRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name, arguments: args } }, context(p)).result;
  assert.equal(JSON.parse(call('get_task', { task_id: t.id }).content[0].text).title, 'Hello');
  const missing = call('get_task', { task_id: 99999 });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /Task not found/);
  assert.match(call('drop_everything', {}).content[0].text, /Unknown tool/);
  assert.equal(call('toString', {}).isError, true);
});
test('an error of a CLI does not show the command of the agent', () => {
  const p = tempProject('Errors');
  saveAgent(null, { type: 'claude', command: '/nope/secret-wrapper', extra_args: '--key hidden-value' });
  const t = createTask({ project_id: p.id, title: 'T' });
  db.prepare("INSERT INTO messages (task_id, step, role, content) VALUES (?, 'plan', 'error', ?)").run(t.id, 'Command "/nope/secret-wrapper" not found, tried hidden-value');
  const { content } = callTool('get_messages', { task_id: t.id }, context(p));
  assert.match(content, /Command ".*" not found/);
  assert.ok(!content.includes('secret-wrapper') && !content.includes('hidden-value'));
});
test('a long draft comes in parts too', () => {
  const p = tempProject('Draft');
  db.prepare("INSERT INTO project_knowledge (project_id, kind, name, draft) VALUES (?, 'business', 'Business', ?)").run(p.id, 'd'.repeat(60000));
  const read = (offset) => callTool('get_knowledge', { kind: 'business', offset }, context(p));
  assert.deepEqual([read().draft.content?.length, read().draft.next_offset], [40000, 40000]);
  assert.deepEqual([read(40000).draft.content?.length, read(40000).draft.next_offset], [20000, null]);
});
