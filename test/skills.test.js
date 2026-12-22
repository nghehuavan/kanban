// Skills typed for a project and its steps, what the prompt contains and the token saving option of agents
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-test-'));
process.env.KANBAN_DATA_DIR = DATA;
const { db } = await import('../server/db.js');
const settings = await import('../server/settings.js');
const { buildCommand } = await import('../server/runner.js');
const { STEPS, buildPrompt } = await import('../server/workflow.js');
after(() => { db.close(); fs.rmSync(DATA, { recursive: true, force: true }); });

const newProject = (body = {}) => {
  const agentId = settings.listAgents()[0].id;
  return settings.saveProject(null, { path: DATA, ...body, steps: Object.fromEntries(STEPS.map((s) => [s, { agent_id: agentId, ...body.steps?.[s] }])) });
};
const promptOf = (project, step, more = {}) => buildPrompt({ project, step, task: { title: 'T', description: '' }, documents: [], inputs: [], files: [], log: [], ...more });

test('a new project sends no skills', () => {
  const project = newProject();
  assert.equal(project.skills, '');
  for (const step of STEPS) {
    assert.equal(project.steps[step].skills, '');
    assert.doesNotMatch(promptOf(project, step), /<(step|project)_skills>/);
  }
});

test('project skills go to every step, step skills only to their own', () => {
  const project = newProject({ skills: ' SHARED ', steps: { coding: { skills: 'ONLY-CODING' } } });
  for (const step of STEPS) {
    const prompt = promptOf(project, step);
    assert.match(prompt, /<project_skills>\nSHARED\n<\/project_skills>/);
    assert.equal(prompt.includes('ONLY-CODING'), step === 'coding');
  }
});

test('saving one field keeps the others', () => {
  const { id } = newProject({ skills: 'A', steps: { plan: { skills: 'P', rules: 'R' } } });
  const saved = settings.saveProject(id, { steps: { plan: { skills: 'P2' } } });
  assert.deepEqual([saved.skills, saved.steps.plan.skills, saved.steps.plan.rules], ['A', 'P2', 'R']);
  assert.equal(settings.saveProject(id, { skills: '' }).skills, '');
});

test('the sections are in the order of their priority', () => {
  const project = newProject({ rules: 'r', prompt: 'p', skills: 's', steps: { plan: { rules: 'r', prompt: 'p', skills: 's' } } });
  const prompt = promptOf(project, 'plan', { knowledge: [{ name: 'K', content: 'k' }] });
  const at = ['project_rules', 'project_prompt', 'step_rules', 'custom_step_rules', 'step_prompt', 'project_knowledge', 'step_skills', 'project_skills', 'task'].map((t) => prompt.indexOf(`<${t}>`));
  assert.ok(at.every((n) => n > 0));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test('lean Claude agents load no outside MCP servers and skills', () => {
  const args = (agent) => buildCommand({ command: 'x', extra_args: '', ...agent }, { prompt: 'hi' }).args;
  const lean = args({ type: 'claude', lean: 1 });
  assert.ok(lean.includes('--strict-mcp-config') && lean.includes('--disable-slash-commands'));
  assert.ok(!args({ type: 'claude', lean: 0 }).includes('--strict-mcp-config'));
  assert.ok(!args({ type: 'antigravity', lean: 1 }).includes('--strict-mcp-config'));
});

test('agents are lean until it is turned off', () => {
  assert.ok(settings.listAgents().every((a) => a.lean === 1));
  const agent = settings.saveAgent(null, { type: 'claude', command: 'claude' });
  assert.equal(agent.lean, 1);
  assert.equal(settings.saveAgent(agent.id, { lean: false }).lean, 0);
  assert.equal(settings.saveAgent(agent.id, { effort: 'low' }).lean, 0);
});
