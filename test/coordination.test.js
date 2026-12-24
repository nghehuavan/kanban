import { writeDocument } from '../test-support/setup.js';
import { ask, assistedProject, calls, fakeAgent, lastCall, until } from '../test-support/assistant.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as assistant from '../server/assistant.js';
import { db } from '../server/db.js';
import { saveAgent } from '../server/settings.js';
import { createTask, deleteTask, getTask, nextStep, replyStep, runStep, setAgent, stopStep, updateTask } from '../server/tasks.js';

const CHANGED = { ok: false, error: 'Changed since this was proposed' };
/** Propose one run. Returns { chatId, id, change }, or { refused } */
async function proposeRun(project, ...changes) {
  const chat = await ask(project.id, `CALL propose_changes ${JSON.stringify({ summary: 'Next', changes: changes.map((c) => ({ type: 'run_step', ...c })) })}`);
  const m = chat.messages.find((x) => x.role === 'proposal');
  return m ? { chatId: chat.id, id: m.id, change: m.changes[0] } : { refused: chat.messages.at(-1).content };
}
const approve = ({ id }) => assistant.applyProposal(id, { indexes: [0] }).changes[0].result;
const messages = (chatId) => assistant.getChat(chatId).messages;
const outcome = ({ chatId, id }) => messages(chatId).find((m) => m.id === id).changes[0].result.outcome;
const lastCallTo = (text) => calls().findLast((c) => c.prompt.includes(text));
const row = (id, step) => getTask(id).steps.find((s) => s.step === step);
/** Wait until the result is in the chat and the assistant has reported it */
const reported = ({ chatId }) => until(() => !assistant.getChat(chatId).running && messages(chatId).findLast((m) => m.role === 'system') && messages(chatId).at(-1).role === 'assistant', 'the report');
const task = (p, description = '') => createTask({ project_id: p.id, title: 'Login', description });
const inReview = (p, description) => { const t = task(p, description); nextStep(t.id, { step: 'plan', to: 'review' }); return t; };

test('nothing runs before the user approves, and one approval starts one run', async () => {
  const p = assistedProject('Approve');
  const t = task(p);
  const run = await proposeRun(p, { task_id: t.id, message: 'Keep it small' });
  assert.equal(run.change.label, 'Run Plan of "Login"');
  assert.match(run.change.after.agent, /^claude_default/);
  assert.equal(run.change.after.message, 'Keep it small');
  assert.equal(row(t.id, 'plan').run_count, 0);
  assert.deepEqual(approve(run), { ok: true, task_id: t.id, step: 'plan' });
  assert.equal(getTask(t.id).state, 'running');
  assert.throws(() => approve(run), { status: 409 });
  await reported(run);
  assert.equal(row(t.id, 'plan').run_count, 1);
  assert.equal(getTask(t.id).messages.find((m) => m.role === 'user').content, 'Keep it small');
});
test('a proposal has only one run', async () => {
  const p = assistedProject('Single');
  const [a, b] = [task(p), task(p)];
  assert.match((await proposeRun(p, { task_id: a.id }, { task_id: b.id })).refused, /only change/);
  assert.match((await proposeRun(p, { task_id: a.id }, { type: 'update_task', task_id: b.id, title: 'x' })).refused, /only change/);
});
test('runs that cannot start are refused', async () => {
  const p = assistedProject('Cannot');
  const t = task(p);
  assert.match((await proposeRun(p, { task_id: t.id, step: 'done' })).refused, /step/i);
  assert.match((await proposeRun(p, { task_id: t.id, mode: 'reply', message: 'x' })).refused, /has not run/);
  writeDocument(t.id, 'plan', 'x');
  assert.match((await proposeRun(p, { task_id: t.id, mode: 'reply' })).refused, /needs a message/);
  assert.match((await proposeRun(p, { task_id: t.id, step: 'coding', mode: 'reply', message: 'x' })).refused, /column/);
});
test('an approved run moves the task first', async () => {
  const p = assistedProject('Moves');
  const t = task(p);
  writeDocument(t.id, 'plan', 'x');
  nextStep(t.id, { step: 'plan' });
  writeDocument(t.id, 'coding', 'x');
  const there = await proposeRun(p, { task_id: t.id, step: 'review' });
  assert.equal(there.change.label, 'Move "Login" to Review and run it');
  assert.deepEqual(approve(there), { ok: true, task_id: t.id, step: 'review' });
  assert.deepEqual([getTask(t.id).step, getTask(t.id).state], ['review', 'running']);
  await reported(there);
  const back = await proposeRun(p, { task_id: t.id, step: 'coding', message: 'Fix it' });
  assert.equal(back.change.label, 'Return "Login" to Coding and run it');
  approve(back);
  assert.deepEqual([getTask(t.id).step, getTask(t.id).state], ['coding', 'running']);
  assert.deepEqual(getTask(t.id).messages.filter((m) => m.role === 'user').map((m) => m.content), ['Fix it']);
  await reported(back);
});
test('a task that moved or ran meanwhile is not run', async () => {
  const p = assistedProject('Meanwhile');
  const moved = task(p), ran = task(p);
  const [a, b] = [await proposeRun(p, { task_id: moved.id }), await proposeRun(p, { task_id: ran.id })];
  nextStep(moved.id, { step: 'plan', to: 'coding' });
  runStep(ran.id, { step: 'plan' });
  await until(() => getTask(ran.id).state === 'done');
  assert.deepEqual([approve(a), approve(b)], [CHANGED, CHANGED]);
  assert.deepEqual([row(moved.id, 'coding').run_count, row(ran.id, 'plan').run_count], [0, 1]);
});
test('the result comes back to the chat that started it, and nothing else runs', async () => {
  const p = assistedProject('Result');
  const t = inReview(p, 'STEP_FAILS');
  const run = await proposeRun(p, { task_id: t.id });
  approve(run);
  await ask(p.id, 'another chat').catch(() => {});
  await reported(run);
  assert.deepEqual(outcome(run), { state: 'done', verdict: 'fail', answered: false });
  assert.equal(messages(run.chatId).findLast((m) => m.role === 'system').content, 'Review of "Login" finished: Failed');
  const report = calls().findLast((c) => c.prompt.includes('<run_result>'));
  assert.match(report.prompt, /<run_result>\nReview of "Login" finished: Failed \(task:\d+\)\nIt wrote review\.md/);
  assert.match(report.prompt, /- Run Review of "Login": finished: Failed/);
  assert.ok(!report.prompt.includes('Open task'));
  assert.equal(getTask(t.id).step, 'review');
  assert.equal(row(t.id, 'coding').run_count, 0);
});
test('a question and an answer are told apart from a finished step', async () => {
  const p = assistedProject('Question');
  const t = task(p, 'STEP_ASKS');
  const run = await proposeRun(p, { task_id: t.id });
  approve(run);
  await reported(run);
  assert.equal(outcome(run).state, 'waiting');
  assert.match(messages(run.chatId).findLast((m) => m.role === 'system').content, /has a question$/);
  const known = task(p);
  writeDocument(known.id, 'plan', 'x');
  const question = await proposeRun(p, { task_id: known.id, mode: 'reply', message: 'How does it round?' });
  assert.equal(question.change.label, 'Send a message to the Plan agent of "Login"');
  approve(question);
  await reported(question);
  assert.deepEqual(outcome(question), { state: 'done', verdict: null, answered: true });
  assert.equal(getTask(known.id).documents.length, 1);
});
test('a result waits while the assistant is busy', async () => {
  const p = assistedProject('Queue');
  const t = task(p);
  const run = await proposeRun(p, { task_id: t.id });
  approve(run);
  const other = assistant.send(p.id, { content: 'WAIT' });
  await until(() => outcome(run), 'the result');
  assert.equal(assistant.listChats(p.id).running.chat_id, other.id);
  assert.equal(messages(run.chatId).at(-1).role, 'system');
  assistant.stop(p.id);
  await reported(run);
  assert.match(lastCall().prompt, /<run_result>/);
});
test('the assistant knows that a run is still going on', async () => {
  const p = assistedProject('Going on');
  const t = task(p, 'STEP_WAITS');
  const run = await proposeRun(p, { task_id: t.id });
  approve(run);
  await ask(p.id, 'how is it going?', { chat_id: run.chatId });
  assert.match(lastCallTo('how is it going?').prompt, /- Run Plan of "Login": running/);
  stopStep(t.id);
  await until(() => outcome(run), 'the stop');
});
test('a run started on the board does not call the assistant', async () => {
  const p = assistedProject('Outside');
  const t = task(p);
  const run = await proposeRun(p, { task_id: task(p).id });
  const before = messages(run.chatId).length;
  runStep(t.id, { step: 'plan' });
  await until(() => getTask(t.id).state === 'done');
  assert.equal(messages(run.chatId).length, before);
  assert.equal(assistant.listChats(p.id).running, null);
});
test('a stopped run and a deleted task are only noted', async () => {
  const p = assistedProject('Noted');
  const [stopped, deleted] = [task(p, 'STEP_WAITS'), task(p, 'STEP_WAITS')];
  const a = await proposeRun(p, { task_id: stopped.id });
  approve(a);
  stopStep(stopped.id);
  await until(() => outcome(a), 'the stop');
  const b = await proposeRun(p, { task_id: deleted.id });
  approve(b);
  deleteTask(deleted.id);
  assert.deepEqual([outcome(a).state, outcome(b).state], ['stopped', 'deleted']);
  assert.deepEqual([a, b].map((r) => messages(r.chatId).at(-1).role), ['system', 'system']);
  assert.equal(assistant.listChats(p.id).running, null);
});
test('a restart marks an unfinished run and starts nothing', async () => {
  const p = assistedProject('Restart');
  const t = task(p);
  const run = await proposeRun(p, { task_id: t.id });
  // As the server left it when it was switched off during the run
  const { changes } = messages(run.chatId).find((m) => m.id === run.id);
  changes[0].result = { ok: true, task_id: t.id, step: 'plan' };
  db.prepare("UPDATE assistant_messages SET state='applied', changes=? WHERE id=?").run(JSON.stringify(changes), run.id);
  const before = calls().length;
  assistant.markInterrupted();
  assistant.markInterrupted();
  assert.equal(outcome(run).state, 'error');
  assert.deepEqual(messages(run.chatId).filter((m) => m.role === 'system').map((m) => m.content), ['The server stopped while this was running: Run Plan of "Login"']);
  assert.equal(calls().length, before);
});

test('an old card does not answer another question or run another agent', async () => {
  const p = assistedProject('Old card');
  const asked = task(p, 'STEP_ASKS'), other = task(p), described = task(p);
  runStep(asked.id, { step: 'plan' });
  await until(() => getTask(asked.id).state === 'waiting');
  const reply = await proposeRun(p, { task_id: asked.id, mode: 'reply', message: 'Yes, use JSON' });
  replyStep(asked.id, { step: 'plan', content: 'Use CSV' });
  await until(() => getTask(asked.id).state === 'waiting');
  assert.deepEqual(approve(reply), CHANGED);
  const run = await proposeRun(p, { task_id: other.id });
  setAgent(other.id, { step: 'plan', agent_id: fakeAgent('claude', { model: 'opus' }).id });
  assert.deepEqual(approve(run), CHANGED);
  const third = await proposeRun(p, { task_id: described.id });
  updateTask(described.id, { description: 'Something else' });
  assert.deepEqual(approve(third), CHANGED);
  assert.deepEqual([row(other.id, 'plan').run_count, row(described.id, 'plan').run_count], [0, 0]);
});
test('changed rights of the agent need a new approval', async () => {
  const p = assistedProject('Rights');
  const t = task(p);
  const run = await proposeRun(p, { task_id: t.id });
  saveAgent(p.steps.plan.agent_id, { extra_args: '--more-rights' });
  assert.deepEqual(approve(run), CHANGED);
  assert.ok(!JSON.stringify(messages(run.chatId)).includes('more-rights'));
});
test('a run that broke is not reported with the verdict of an earlier one', async () => {
  const p = assistedProject('Verdict');
  const t = inReview(p, 'BREAK');
  writeDocument(t.id, 'review', 'fine', 'pass');
  const run = await proposeRun(p, { task_id: t.id });
  approve(run);
  await reported(run);
  assert.deepEqual(outcome(run), { state: 'error', verdict: null, answered: false });
  assert.equal(messages(run.chatId).findLast((m) => m.role === 'system').content, 'Review of "Login" finished: Error');
  assert.ok(!lastCall().prompt.includes('Passed'));
});
test('a task id sent as text works like a number', async () => {
  const p = assistedProject('Text id');
  const t = task(p);
  const run = await proposeRun(p, { task_id: String(t.id) });
  assert.equal(run.change.task_id, t.id);
  assert.deepEqual(approve(run), { ok: true, task_id: t.id, step: 'plan' });
  await reported(run);
  assert.equal(outcome(run).state, 'done');
});
test('a run that cannot start does not move the task', async () => {
  const p = assistedProject('Folder gone');
  const t = inReview(p);
  const run = await proposeRun(p, { task_id: t.id, step: 'coding' });
  fs.rmSync(p.path, { recursive: true });
  assert.match(approve(run).error, /folder does not exist/);
  assert.equal(getTask(t.id).step, 'review');
});
