import { writeDocument } from '../test-support/setup.js';
import { ask, assistedProject } from '../test-support/assistant.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as assistant from '../server/assistant.js';
import { db } from '../server/db.js';
import { getProject, saveProject } from '../server/settings.js';
import { createTask, deleteTask, getTask, listTasks, nextStep, savePlan, updateTask } from '../server/tasks.js';

/** Let the assistant propose something, the way its CLI does it. Returns the message with the proposal. */
async function propose(project, changes) {
  const chat = await ask(project.id, `CALL propose_changes ${JSON.stringify({ summary: 'Summary', changes })}`);
  return chat.messages.find((m) => m.role === 'proposal') ?? { refused: chat.messages.at(-1).content };
}
const reload = (m) => assistant.getChat(m.chat_id).messages.find((x) => x.id === m.id);
const CHANGED = { ok: false, error: 'Changed since this was proposed' };

test('proposing changes nothing on the board', async () => {
  const p = assistedProject('Propose');
  const t = createTask({ project_id: p.id, title: 'A' });
  const m = await propose(p, [{ type: 'update_task', task_id: t.id, title: 'B' }, { type: 'create_task', title: 'C' }]);
  assert.equal(m.state, 'pending');
  assert.equal(m.content, 'Summary');
  assert.deepEqual(m.changes.map((c) => c.label), ['Change "A"', 'Create "C"']);
  assert.deepEqual([m.changes[0].before, m.changes[0].after], [{ title: 'A' }, { title: 'B' }]);
  assert.deepEqual(listTasks(p.id).map((x) => x.title), ['A']);
});
test('apply changes only the selected lines', async () => {
  const p = assistedProject('Select');
  const m = await propose(p, [{ type: 'create_task', title: 'one' }, { type: 'create_task', title: 'two', description: 'D' }]);
  const { state, changes } = assistant.applyProposal(m.id, { indexes: [1] });
  const [created] = listTasks(p.id);
  assert.deepEqual([created.title, created.description, listTasks(p.id).length], ['two', 'D', 1]);
  assert.equal(state, 'applied');
  assert.equal(changes[0].result, undefined);
  assert.deepEqual(changes[1].result, { ok: true, task_id: created.id });
  assert.deepEqual(reload(m).changes, changes);
});
test('a value that changed meanwhile is not overwritten', async () => {
  const p = assistedProject('Stale');
  const t = createTask({ project_id: p.id, title: 'A' });
  const m = await propose(p, [{ type: 'update_task', task_id: t.id, title: 'B' }]);
  updateTask(t.id, { title: 'C' });
  assert.deepEqual(assistant.applyProposal(m.id, { indexes: [0] }).changes[0].result, CHANGED);
  assert.equal(getTask(t.id).title, 'C');
});
test('a newer plan is not overwritten', async () => {
  const p = assistedProject('Plan');
  const t = createTask({ project_id: p.id, title: 'A' });
  writeDocument(t.id, 'plan', 'old plan');
  const [first, second] = [await propose(p, [{ type: 'edit_plan', task_id: t.id, content: 'first' }]), await propose(p, [{ type: 'edit_plan', task_id: t.id, content: 'second' }])];
  assert.deepEqual([first.changes[0].before, first.changes[0].after], [{ 'plan.md': 'old plan' }, { 'plan.md': 'first' }]);
  assert.equal(assistant.applyProposal(first.id, { indexes: [0] }).changes[0].result.ok, true);
  assert.deepEqual(assistant.applyProposal(second.id, { indexes: [0] }).changes[0].result, CHANGED);
  assert.equal(getTask(t.id).documents.at(-1).content, 'first');
});
test('a task moves forward and back, with a note when it goes back', async () => {
  const p = assistedProject('Move');
  const t = createTask({ project_id: p.id, title: 'A' });
  const there = await propose(p, [{ type: 'move_task', task_id: t.id, to: 'review' }]);
  assert.equal(there.changes[0].label, 'Move "A" from Plan to Review');
  assistant.applyProposal(there.id, { indexes: [0] });
  assert.equal(getTask(t.id).step, 'review');
  const back = await propose(p, [{ type: 'move_task', task_id: t.id, to: 'coding', message: 'Handle empty input' }]);
  assistant.applyProposal(back.id, { indexes: [0] });
  assert.equal(getTask(t.id).step, 'coding');
  assert.deepEqual(getTask(t.id).messages.map((x) => [x.step, x.role, x.content]), [['coding', 'user', 'Handle empty input']]);
});
test('one failing line does not stop the others', async () => {
  const p = assistedProject('Partly');
  const gone = createTask({ project_id: p.id, title: 'gone' }), moved = createTask({ project_id: p.id, title: 'moved' });
  const m = await propose(p, [{ type: 'update_task', task_id: gone.id, title: 'x' }, { type: 'move_task', task_id: moved.id, to: 'done' }, { type: 'create_task', title: 'new' }]);
  deleteTask(gone.id);
  nextStep(moved.id, { step: 'plan', to: 'coding' });
  const results = assistant.applyProposal(m.id, { indexes: [0, 1, 2] }).changes.map((c) => c.result);
  assert.deepEqual(results[0], { ok: false, error: 'Task not found' });
  assert.deepEqual(results[1], CHANGED);
  assert.equal(results[2].ok, true);
});
test('a proposal is applied or dismissed once', async () => {
  const p = assistedProject('Once');
  const m = await propose(p, [{ type: 'create_task', title: 'one' }]);
  assistant.applyProposal(m.id, { indexes: [0] });
  assert.throws(() => assistant.applyProposal(m.id, { indexes: [0] }), { status: 409 });
  assert.throws(() => assistant.dismissProposal(m.id), { status: 409 });
  assert.equal(listTasks(p.id).length, 1);
  const other = await propose(p, [{ type: 'create_task', title: 'two' }]);
  assert.equal(assistant.dismissProposal(other.id).state, 'dismissed');
  assert.throws(() => assistant.applyProposal(other.id, { indexes: [0] }), { status: 409 });
  assert.equal(listTasks(p.id).length, 1);
});
test('an empty or wrong selection leaves the proposal open', async () => {
  const p = assistedProject('Selection');
  const m = await propose(p, [{ type: 'create_task', title: 'one' }]);
  for (const indexes of [[], [1], ['0'], undefined]) assert.throws(() => assistant.applyProposal(m.id, { indexes }), { status: 400 });
  assert.equal(reload(m).state, 'pending');
});
test('what cannot work is refused at once, with the reason', async () => {
  const p = assistedProject('Refuse');
  const t = createTask({ project_id: p.id, title: 'A' });
  const refuse = async (change, reason) => assert.match((await propose(p, [change].flat())).refused ?? 'was accepted', reason, JSON.stringify(change));
  await refuse([], /at least one/i);
  await refuse({ type: 'explode' }, /Unknown change/);
  await refuse({ type: 'create_task', title: ' ' }, /title/i);
  await refuse({ type: 'update_task', task_id: t.id }, /nothing to change/i);
  await refuse({ type: 'update_task', task_id: t.id, title: 'A' }, /nothing to change/i);
  await refuse({ type: 'update_task', task_id: t.id, position: 3 }, /position/);
  await refuse({ type: 'update_task', task_id: 9999, title: 'x' }, /Task not found/);
  await refuse({ type: 'edit_plan', task_id: t.id, content: 'x' }, /no plan\.md/);
  await refuse({ type: 'move_task', task_id: t.id, to: 'plan' }, /cannot move/i);
  await refuse({ type: 'move_task', task_id: t.id, to: 'coding', message: 'x' }, /goes back/);
  await refuse([{ type: 'create_task', title: 'fine' }, { type: 'explode' }], /^Change 2:/);
  db.prepare("UPDATE task_steps SET state='running' WHERE task_id=? AND step='plan'").run(t.id);
  await refuse({ type: 'move_task', task_id: t.id, to: 'coding' }, /cannot move/i);
});
test('the assistant cannot apply its own proposal', async () => {
  const p = assistedProject('Trick');
  for (const tool of ['apply_proposal', 'apply', 'create_task']) {
    const chat = await ask(p.id, `CALL ${tool} {"title":"x"}`);
    assert.match(chat.messages.at(-1).content, /Unknown tool/);
  }
  assert.equal(listTasks(p.id).length, 0);
});
test('the assistant hears what became of its proposals', async () => {
  const p = assistedProject('Hear');
  const t = createTask({ project_id: p.id, title: 'A' });
  const m = await propose(p, [{ type: 'update_task', task_id: t.id, title: 'B' }]);
  assistant.applyProposal(m.id, { indexes: [0] });
  const { calls } = await import('../test-support/assistant.js');
  await ask(p.id, 'and now?', { chat_id: m.chat_id });
  assert.match(calls().at(-1).prompt, /<proposal_results>[\s\S]*"Summary": applied[\s\S]*Change "A": done/);
});

const refusal = async (p, ...changes) => (await propose(p, changes)).refused ?? 'was accepted';
test('settings of a project and a step are applied', async () => {
  const p = assistedProject('Before');
  const m = await propose(p, [{ type: 'update_project', name: 'After', rules: 'R' }, { type: 'update_step', step: 'review', skills: 'S', prompt: 'P' }]);
  assert.deepEqual(m.changes.map((c) => c.label), ['Change the settings of "Before": name, rules', 'Change the Review settings of "Before": prompt, skills']);
  assert.deepEqual([m.changes[0].before, m.changes[0].after], [{ name: 'Before', rules: '' }, { name: 'After', rules: 'R' }]);
  assistant.applyProposal(m.id, { indexes: [0, 1] });
  const now = getProject(p.id);
  assert.deepEqual([now.name, now.rules, now.prompt, now.steps.review.skills, now.steps.review.prompt, now.steps.review.rules], ['After', 'R', '', 'S', 'P', '']);
  assert.equal(now.steps.review.agent_id, p.steps.review.agent_id);
  assert.deepEqual(now.assistant, p.assistant);
});
test('knowledge is applied and keeps its steps', async () => {
  const p = assistedProject('Knowledge');
  assert.match(await refusal(p, { type: 'update_knowledge', kind: 'business', content: 'Tea' }), /needs its steps/);
  const created = await propose(p, [{ type: 'update_knowledge', kind: 'business', content: 'Tea', steps: ['test', 'plan'] }]);
  assistant.applyProposal(created.id, { indexes: [0] });
  assert.deepEqual(getProject(p.id).knowledge, [{ kind: 'business', name: 'Business', content: 'Tea', steps: ['plan', 'test'] }]);
  const changed = await propose(p, [{ type: 'update_knowledge', kind: 'business', content: 'Coffee' }]);
  assert.deepEqual([changed.changes[0].before, changed.changes[0].after], [{ content: 'Tea' }, { content: 'Coffee' }]);
  assistant.applyProposal(changed.id, { indexes: [0] });
  assert.deepEqual(getProject(p.id).knowledge[0], { kind: 'business', name: 'Business', content: 'Coffee', steps: ['plan', 'test'] });
});
test('knowledge that changed meanwhile is not overwritten', async () => {
  const p = assistedProject('Knowledge 2');
  const m = await propose(p, [{ type: 'update_knowledge', kind: 'architecture', content: 'Mine', steps: ['plan'] }]);
  saveProject(p.id, { knowledge: [{ kind: 'architecture', content: 'Yours', steps: ['plan'] }] });
  assert.deepEqual(assistant.applyProposal(m.id, { indexes: [0] }).changes[0].result, CHANGED);
  assert.equal(getProject(p.id).knowledge[0].content, 'Yours');
});
test('the folder, the agents and the assistant itself cannot be changed', async () => {
  const p = assistedProject('Fixed');
  for (const field of [{ path: '/tmp' }, { agent_id: 2 }, { assistant: { rules: 'x' } }, { steps: {} }]) assert.match(await refusal(p, { type: 'update_project', name: 'x', ...field }), /has no field/);
  assert.match(await refusal(p, { type: 'update_step', step: 'plan', agent_id: 2 }), /has no field/);
  assert.match(await refusal(p, { type: 'update_step', step: 'assistant', rules: 'x' }), /step/i);
  assert.match(await refusal(p, { type: 'update_project', name: ' ' }), /name/i);
  assert.match(await refusal(p, { type: 'update_knowledge', kind: 'business', content: ' ', steps: ['plan'] }), /empty/);
  assert.match(await refusal(p, { type: 'update_knowledge', kind: 'skill', name: 'Unknown', content: 'x', steps: ['plan'] }), /no skill/i);
  assert.match(await refusal(p, { type: 'update_knowledge', kind: 'business', content: 'x', steps: ['done'] }), /step/i);
});
test('deletions are proposed on their own', async () => {
  const p = assistedProject('Delete');
  const [a, b, c] = ['a', 'b', 'c'].map((title) => createTask({ project_id: p.id, title }));
  assert.match(await refusal(p, { type: 'delete_task', task_id: a.id }, { type: 'create_task', title: 'x' }), /own proposal/);
  const m = await propose(p, [a, b, c].map((t) => ({ type: 'delete_task', task_id: t.id })));
  assert.equal(m.changes[0].label, 'Delete "a"');
  updateTask(b.id, { title: 'b, still needed' });
  const { changes } = assistant.applyProposal(m.id, { indexes: [0, 1] });
  assert.deepEqual(changes.map((x) => x.result), [{ ok: true }, CHANGED, undefined]);
  assert.deepEqual(listTasks(p.id).map((t) => t.title), ['b, still needed', 'c']);
});
test('a newer result stops an old move or deletion', async () => {
  const p = assistedProject('Newer');
  const [a, b] = ['a', 'b'].map((title) => createTask({ project_id: p.id, title }));
  for (const t of [a, b]) { nextStep(t.id, { step: 'plan', to: 'test' }); writeDocument(t.id, 'test', 'fine', 'pass'); }
  const move = await propose(p, [{ type: 'move_task', task_id: a.id, to: 'done' }]);
  const remove = await propose(p, [{ type: 'delete_task', task_id: b.id }]);
  for (const t of [a, b]) writeDocument(t.id, 'test', 'broken', 'fail');
  assert.deepEqual([move, remove].map((m) => assistant.applyProposal(m.id, { indexes: [0] }).changes[0].result), [CHANGED, CHANGED]);
  assert.equal(getTask(a.id).step, 'test');
});
test('changes of one proposal to the same task do not block each other', async () => {
  const p = assistedProject('Together');
  const t = createTask({ project_id: p.id, title: 'A' });
  writeDocument(t.id, 'plan', 'old');
  const m = await propose(p, [{ type: 'edit_plan', task_id: t.id, content: 'new' }, { type: 'move_task', task_id: t.id, to: 'coding' }, { type: 'update_task', task_id: t.id, title: 'B' }]);
  assert.deepEqual(assistant.applyProposal(m.id, { indexes: [0, 1, 2] }).changes.map((c) => c.result), [{ ok: true }, { ok: true }, { ok: true }]);
  assert.deepEqual([getTask(t.id).step, getTask(t.id).title], ['coding', 'B']);
});
test('a change to another project says so', async () => {
  const [here, there] = [assistedProject('Here'), assistedProject('There')];
  const t = createTask({ project_id: there.id, title: 'Login' });
  const m = await propose(here, [{ type: 'create_task', project_id: there.id, title: 'x' }, { type: 'update_task', task_id: t.id, title: 'y' }, { type: 'create_task', title: 'z' }]);
  assert.deepEqual(m.changes.map((c) => c.label), ['Create "x" in the project "There"', 'Change "Login" in the project "There"', 'Create "z"']);
});
