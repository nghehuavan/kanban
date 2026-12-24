// The assistant with a fake CLI and a real server for its tools. Import setup.js first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import express from 'express';
import { TEMP, tempProject } from './setup.js';
import * as assistant from '../server/assistant.js';
import { saveAgent, saveProject } from '../server/settings.js';
import { stopAll } from '../server/tasks.js';
import { STEPS } from '../server/workflow.js';

const CLI = fileURLToPath(new URL('./fake-cli.mjs', import.meta.url));
const LOG = path.join(TEMP, 'calls.txt');
process.env.FAKE_CLI_LOG = LOG;
after(() => { assistant.stopAll(); stopAll(); }); // a failed test may leave a CLI waiting, which would keep the test run open

const app = express();
app.use(express.json());
app.all('/api/assistant/mcp', assistant.handleMcp);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => { server.on('listening', resolve); });
server.unref();
export const URL_OF_BOARD = `http://127.0.0.1:${server.address().port}`;
assistant.setBoardUrl(URL_OF_BOARD);

export const fakeAgent = (type, settings) => saveAgent(null, { type, command: CLI, ...settings });
/** A project whose assistant and steps use fake agents */
export function assistedProject(name, { type = 'claude', ...settings } = {}) {
  const agent = fakeAgent(type, settings);
  const worker = fakeAgent('claude');
  return saveProject(tempProject(name).id, { assistant: { agent_id: agent.id }, steps: Object.fromEntries(STEPS.map((s) => [s, { agent_id: worker.id }])) });
}
/** What the fake CLI received, oldest first */
export const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
export const lastCall = () => calls().at(-1);

export async function until(check, what = check) {
  for (let i = 0; i < 400; i++) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  throw new Error(`Waited too long for: ${what}`);
}
/** Send a message and wait for the answer. Returns the chat. */
export async function ask(projectId, content, more = {}) {
  const { id } = assistant.send(projectId, { content, ...more });
  await until(() => !assistant.getChat(id).running, `the answer to ${content}`);
  return assistant.getChat(id);
}
