#!/usr/bin/env node
// Stands in for Claude CLI (--verbose) and Antigravity CLI. What it does depends on words in the message it receives.
import fs from 'node:fs';

const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const isClaude = args.includes('--verbose');
const prompt = isClaude ? fs.readFileSync(0, 'utf8') : after('-p');
fs.appendFileSync(process.env.FAKE_CLI_LOG, `${JSON.stringify({ args, prompt, cwd: process.cwd() })}\n`);
const message = prompt.slice(Math.max(0, prompt.lastIndexOf('<message>'), prompt.lastIndexOf('<run_result>')));

const print = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const SESSION = 's1';
function answer(text) {
  if (isClaude) {
    print({ type: 'system', session_id: SESSION });
    print({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    print({ type: 'result', subtype: 'success', result: text });
  } else {
    print({ event: 'step_update', step_update: { conversation_id: SESSION, step_index: 1, step_type: 'agent_response', text_delta: text, state: 'DONE' } });
    print({ event: 'result', result: { status: 'SUCCESS', response: text } });
  }
}
async function callBoard(name, input) {
  const config = JSON.parse(isClaude ? after('--mcp-config') : fs.readFileSync('.agents/mcp_config.json', 'utf8')).mcpServers.board;
  const res = await fetch(config.url ?? config.serverUrl, { method: 'POST', headers: { ...config.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
  return (await res.json()).result.content[0].text;
}

/** The agent of a step ends as the task says */
function stepAnswer() {
  if (prompt.includes('STEP_ASKS')) return 'Which format?\n\nRESULT: NEEDS_INPUT';
  if (prompt.includes('RESULT: ANSWER')) return 'It rounds up.\n\nRESULT: ANSWER';
  const result = !prompt.includes('RESULT: PASS') ? 'DONE' : prompt.includes('STEP_FAILS') ? 'FAIL' : 'PASS';
  return `<document>\nWhat the step did\n</document>\n\nRESULT: ${result}`;
}
const isStep = !message.startsWith('<message>') && !message.startsWith('<run_result>');
const call = message.match(/CALL (\w+) (\{.*\})/);
if (message.includes('WAIT') || (isStep && prompt.includes('STEP_WAITS'))) {
  print(isClaude ? { type: 'system', session_id: SESSION } : { event: 'init', conversation_id: SESSION });
  setInterval(() => {}, 1000);
} else if (message.includes('LOSE') && args.includes('--resume')) {
  print({ type: 'result', subtype: 'error', is_error: true, result: 'gone', startup_failure_reason: 'resume_target_not_found' });
} else if (message.includes('BREAK')) {
  process.stderr.write('it broke');
  process.exitCode = 1;
} else if (isStep) answer(stepAnswer());
else answer(call ? await callBoard(call[1], JSON.parse(call[2])) : 'ok');
