import { TEMP, tempProject } from '../test-support/setup.js';
import { URL_OF_BOARD, ask, assistedProject, calls, fakeAgent, lastCall, until } from '../test-support/assistant.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import * as assistant from '../server/assistant.js';
import { saveProject } from '../server/settings.js';
import { createTask, deleteProject } from '../server/tasks.js';

const after = (args, flag) => args[args.indexOf(flag) + 1];
const roles = (chat) => chat.messages.map((m) => m.role);

for (const type of ['claude', 'antigravity']) {
  test(`${type}: an answer can use the tools of the board`, async () => {
    const p = assistedProject(`Tools ${type}`, { type });
    createTask({ project_id: p.id, title: 'Login page' });
    const chat = await ask(p.id, 'CALL find_tasks {}');
    assert.deepEqual(roles(chat), ['user', 'assistant']);
    assert.match(chat.messages[1].content, /Login page/);
  });
}
test('the assistant runs its own agent, not the one of a step', async () => {
  const p = assistedProject('Own agent', { model: 'opus' });
  await ask(p.id, 'hi');
  assert.equal(after(lastCall().args, '--model'), 'opus');
});
test('a new chat receives the settings of the assistant and of the project', async () => {
  const p = assistedProject('Prompt');
  saveProject(p.id, { rules: 'PROJECT-RULE', prompt: 'PROJECT-PROMPT', assistant: { prompt: 'OWN-PROMPT', rules: 'OWN-RULE', skills: 'OWN-SKILL' } });
  const t = createTask({ project_id: p.id, title: 'Open one' });
  await ask(p.id, 'hello there', { task_id: t.id });
  const { prompt } = lastCall();
  for (const text of ['<rules>', 'PROJECT-RULE', 'PROJECT-PROMPT', 'OWN-PROMPT', 'OWN-RULE', 'OWN-SKILL', 'hello there', '"Prompt"', `task:${t.id}`, 'Open one']) assert.ok(prompt.includes(text), text);
});
test('only Antigravity is told about the tools in the prompt', async () => {
  await ask(assistedProject('Told', { type: 'antigravity' }).id, 'hi');
  assert.match(lastCall().prompt, /<tools>[\s\S]*find_tasks[\s\S]*all_projects/);
  await ask(assistedProject('Knows').id, 'hi');
  assert.ok(!lastCall().prompt.includes('<tools>'));
});
test('Claude gets no tools of the computer, whatever the agent says', async () => {
  const p = assistedProject('Locked', { auto_approve: 1, extra_args: '--allowedTools "Bash(*)"' });
  await ask(p.id, 'hi');
  const { args } = lastCall();
  assert.ok(!args.includes('--dangerously-skip-permissions') && !args.join(' ').includes('Bash'));
  assert.equal(after(args, '--tools'), '');
  assert.equal(after(args, '--allowedTools'), 'mcp__board');
  assert.ok(args.includes('--strict-mcp-config'));
});
test('Antigravity is denied files, commands and the web', async () => {
  const p = assistedProject('Denied', { type: 'antigravity', auto_approve: 1, extra_args: '--sandbox' });
  await ask(p.id, 'hi');
  const { args } = lastCall();
  assert.deepEqual(JSON.parse(after(args, '--settings')).permissions, {
    allow: ['mcp(board/*)'], deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)'],
  });
  assert.ok(!args.includes('--dangerously-skip-permissions') && !args.includes('--sandbox'));
});
test('the assistant does not run in the project folder and leaves no token behind', async () => {
  const p = assistedProject('Folder', { type: 'antigravity' });
  await ask(p.id, 'hi');
  const { cwd } = lastCall();
  assert.equal(cwd, fs.realpathSync(path.join(TEMP, 'data', 'assistant', String(p.id))));
  assert.deepEqual(fs.readdirSync(p.path), []);
  assert.ok(!fs.existsSync(path.join(cwd, '.agents', 'mcp_config.json')));
});
test('a second message continues the session', async () => {
  const p = assistedProject('Resume');
  const { id } = await ask(p.id, 'first');
  await ask(p.id, 'second', { chat_id: id });
  const { args, prompt } = lastCall();
  assert.equal(after(args, '--resume'), 's1');
  assert.ok(!prompt.includes('<rules>') && !prompt.includes('first') && prompt.includes('second'));
});
test('changing the agent starts a new session with the conversation', async () => {
  const p = assistedProject('Switch');
  const { id } = await ask(p.id, 'first');
  saveProject(p.id, { assistant: { agent_id: fakeAgent('antigravity').id } });
  await ask(p.id, 'second', { chat_id: id });
  const { args, prompt } = lastCall();
  assert.ok(!args.includes('--conversation'));
  assert.match(prompt, /<conversation>[\s\S]*first[\s\S]*<\/conversation>[\s\S]*second/);
  assert.equal(prompt.split('second').length, 2);
});
test('a lost session starts a new one with the conversation', async () => {
  const p = assistedProject('Lost');
  const { id } = await ask(p.id, 'first');
  const before = calls().length;
  const chat = await ask(p.id, 'LOSE it', { chat_id: id });
  assert.equal(calls().length, before + 2);
  assert.match(lastCall().prompt, /<conversation>[\s\S]*first/);
  assert.deepEqual(roles(chat), ['user', 'assistant', 'user', 'assistant']);
});
test('a token stops working when its run ends', async () => {
  const p = assistedProject('Token');
  const post = (token, method = 'POST') => fetch(`${URL_OF_BOARD}/api/assistant/mcp`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' : undefined });
  const before = calls().length;
  assistant.send(p.id, { content: 'WAIT' });
  await until(() => calls().length > before, 'the CLI');
  const token = JSON.parse(after(lastCall().args, '--mcp-config')).mcpServers.board.headers.Authorization.slice(7);
  assert.equal((await post(token)).status, 200);
  assert.equal((await post(token, 'GET')).status, 405);
  assistant.stop(p.id);
  assert.equal((await post(token)).status, 401);
  assert.equal((await post('')).status, 401);
});
test('a second message while running is refused, and stop says so', async () => {
  const p = assistedProject('Busy');
  const { id } = assistant.send(p.id, { content: 'WAIT' });
  assert.equal(assistant.listChats(p.id).running.chat_id, id);
  assert.throws(() => assistant.send(p.id, { content: 'more', chat_id: id }), { status: 409 });
  assert.throws(() => assistant.send(p.id, { content: 'new chat' }), { status: 409 });
  assert.equal(assistant.listChats(p.id).chats.length, 1);
  assistant.stop(p.id);
  await until(() => !assistant.getChat(id).running, 'the stop');
  const last = assistant.getChat(id).messages.at(-1);
  assert.deepEqual([last.role, last.content], ['system', 'Stopped']);
  assert.throws(() => assistant.stop(p.id), { status: 409 });
});
test('a CLI that fails leaves its reason in the chat', async () => {
  const chat = await ask(assistedProject('Broken').id, 'BREAK');
  assert.deepEqual([chat.messages.at(-1).role, chat.messages.at(-1).content], ['error', 'it broke']);
});
test('deleting the project while the assistant answers', async () => {
  const p = assistedProject('Deleted');
  const { id } = assistant.send(p.id, { content: 'WAIT' });
  assistant.forget(p.id);
  deleteProject(p.id);
  assert.throws(() => assistant.getChat(id), { status: 404 });
  assert.ok(!fs.existsSync(path.join(TEMP, 'data', 'assistant', String(p.id))));
  await new Promise((resolve) => { setTimeout(resolve, 200); }); // the CLI ends without an error
});
test('chats are listed newest first, with the start of the first message', async () => {
  const p = assistedProject('List');
  await ask(p.id, `one\n${'x'.repeat(100)}`);
  await ask(p.id, 'two');
  assert.deepEqual(assistant.listChats(p.id).chats.map((c) => c.title), ['two', `one ${'x'.repeat(56)}`]);
  assert.equal(assistant.listChats(p.id).running, null);
});
test('a chat belongs to one project, and a message needs a text', async () => {
  const p = assistedProject('Mine');
  const { id } = await ask(p.id, 'hi');
  assert.throws(() => assistant.send(tempProject('Not mine').id, { content: 'hi', chat_id: id }), { status: 404 });
  assert.throws(() => assistant.send(p.id, { content: '  ' }), { status: 400 });
});
test('a run that cannot be prepared does not block the next one', async () => {
  const p = assistedProject('Blocked');
  const folder = path.join(TEMP, 'data', 'assistant', String(p.id));
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  fs.writeFileSync(folder, 'a file is in the way');
  assert.throws(() => assistant.send(p.id, { content: 'hi' }));
  fs.rmSync(folder);
  assert.deepEqual(roles(await ask(p.id, 'hi')), ['user', 'assistant']);
});
test('errors of its own CLI are not repeated to the next session', async () => {
  const p = assistedProject('Own errors');
  const { id } = await ask(p.id, 'BREAK');
  saveProject(p.id, { assistant: { agent_id: fakeAgent('antigravity').id } });
  await ask(p.id, 'again', { chat_id: id });
  assert.ok(!lastCall().prompt.includes('it broke'));
});
test('a path after @ reaches the CLI in a form it does not open', async () => {
  // Claude CLI puts the content of "@/path" and @"/path" from the prompt into the session, also without any tools
  const p = assistedProject('Name @/etc/project');
  const t = createTask({ project_id: p.id, title: 'See @/etc/task' });
  await ask(p.id, 'and @"/etc/message" too', { task_id: t.id });
  const { prompt } = lastCall();
  assert.ok(prompt.includes('/etc/project') && prompt.includes('/etc/task') && prompt.includes('/etc/message'));
  assert.ok(!/@[^\u2060]/.test(prompt));
});
test('an @ stays as it was in proposals and answers', async () => {
  const p = assistedProject('Mail');
  const chat = await ask(p.id, 'CALL propose_changes {"summary":"for a@b.com","changes":[{"type":"create_task","title":"Mail a@b.com"}]}');
  const m = chat.messages.find((x) => x.role === 'proposal');
  assert.deepEqual([m.content, m.changes[0].input.title], ['for a@b.com', 'Mail a@b.com']);
  assert.ok(!JSON.stringify(chat).includes('\u2060'));
});
