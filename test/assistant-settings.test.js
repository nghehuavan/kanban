import { tempProject } from '../test-support/setup.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { db } from '../server/db.js';
import { deleteAgent, getProject, listProjects, saveAgent, saveProject } from '../server/settings.js';
import { ASSISTANT_RULES } from '../server/assistant-cli.js';

const EMPTY = { prompt: '', rules: '', skills: '' };

test('a new project gets the default agent for its assistant', () => {
  assert.deepEqual(tempProject('New').assistant, { agent_id: 1, ...EMPTY });
  db.prepare('UPDATE agents SET is_preferred = (id = 2)').run();
  assert.equal(tempProject('Preferred').assistant.agent_id, 2);
  db.prepare('UPDATE agents SET is_preferred = 0').run();
});
test('an existing project gets one when the server starts', () => {
  const p = tempProject('Old');
  db.prepare('DELETE FROM project_assistant WHERE project_id=?').run(p.id);
  const started = spawnSync(process.execPath, ['-e', "import('./server/db.js')"], { encoding: 'utf8' });
  assert.equal(started.stderr, '');
  assert.deepEqual(getProject(p.id).assistant, { agent_id: 1, ...EMPTY });
});
test('the assistant has its own agent, prompt, rules and skills', () => {
  const { id } = tempProject('Own');
  const p = saveProject(id, { assistant: { agent_id: 2, prompt: ' P ', rules: 'R', skills: 'S' } });
  assert.deepEqual(p.assistant, { agent_id: 2, prompt: 'P', rules: 'R', skills: 'S' });
  assert.equal(p.steps.plan.agent_id, 1);
  assert.deepEqual(listProjects().find((x) => x.id === id).assistant, p.assistant);
});
test('saving one field keeps the others', () => {
  const { id } = tempProject('Keep');
  saveProject(id, { assistant: { agent_id: 2, prompt: 'P' } });
  assert.deepEqual(saveProject(id, { assistant: { rules: 'R' } }).assistant, { agent_id: 2, prompt: 'P', rules: 'R', skills: '' });
  assert.deepEqual(saveProject(id, { name: 'Renamed' }).assistant, { agent_id: 2, prompt: 'P', rules: 'R', skills: '' });
});
test('an agent used only by an assistant cannot be deleted', () => {
  const agent = saveAgent(null, { type: 'claude', command: 'claude', model: 'haiku' });
  const { id } = tempProject('Uses it');
  saveProject(id, { assistant: { agent_id: agent.id } });
  assert.throws(() => deleteAgent(agent.id), /"Uses it"/);
  saveProject(id, { assistant: { agent_id: 1 } });
  deleteAgent(agent.id);
});
test('an unknown agent is refused', () => {
  const { id } = tempProject('Unknown');
  assert.throws(() => saveProject(id, { assistant: { agent_id: 999 } }), { status: 400 });
  assert.equal(getProject(id).assistant.agent_id, 1);
});
test('the built-in rules can be shown', () => assert.match(ASSISTANT_RULES, /propose_changes/));
