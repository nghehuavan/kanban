// Project rules: how they are stored, and where they stand in the prompt of an agent
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { STEPS, buildPrompt } from '../server/workflow.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-test-'));
// A database from before project rules existed, with one project in it
const old = new Database(path.join(dir, 'kanban.db'));
old.exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, path TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '');
  INSERT INTO projects (name, path, prompt) VALUES ('Old', 'x', 'Old prompt');`);
old.close();
process.env.KANBAN_DATA_DIR = dir;
const { db } = await import('../server/db.js');
const settings = await import('../server/settings.js');
after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const promptOf = (step, project) => buildPrompt({
  step, task: { title: 'T', description: '' }, skills: [{ name: 'S', content: 'skill text' }], documents: [], inputs: [], files: [], log: [],
  project: { prompt: '', rules: '', ...project, steps: { [step]: { prompt: 'step prompt text', rules: 'step rules text' } } },
});

test('an old database gets the column and keeps its projects', () => {
  const [project] = settings.listProjects();
  assert.equal(project.prompt, 'Old prompt');
  assert.equal(project.rules, '');
});

test('project rules are saved, kept when absent from the request, and can be cleared', () => {
  const agentId = settings.listAgents()[0].id;
  const steps = Object.fromEntries(STEPS.map((s) => [s, { agent_id: agentId }]));
  const { id, rules } = settings.saveProject(null, { path: dir, rules: '  No new packages  ', steps });
  assert.equal(rules, 'No new packages');
  assert.equal(settings.saveProject(id, { name: 'Other' }).rules, 'No new packages');
  assert.equal(settings.saveProject(id, { rules: '' }).rules, '');
});

test('every step gets the project rules, then the project prompt, before its own rules and the skills', () => {
  for (const step of STEPS) {
    const prompt = promptOf(step, { rules: 'rules text', prompt: 'prompt text' });
    assert.match(prompt, /<project_rules>[^<]*rules text\n<\/project_rules>/);
    assert.match(prompt, /<project_prompt>[^<]*prompt text\n<\/project_prompt>/);
    const order = ['project_rules', 'project_prompt', 'step_rules', 'custom_step_rules', 'step_prompt', 'skills'].map((tag) => prompt.indexOf(`<${tag}>`));
    assert.ok(!order.includes(-1));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
  }
});

test('empty project rules and prompt are not sent', () => {
  assert.doesNotMatch(promptOf('plan', {}), /<project_(rules|prompt)>/);
});
