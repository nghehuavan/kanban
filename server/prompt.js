// Builds what an agent receives. Pure: all data comes in as arguments.
import { STEP_RULES } from './step-rules.js';
import { STEP_NAMES, hasVerdict } from './workflow.js';

const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag}>`;

const attached = (files) => section('attached_files', 'Read them directly from these paths:', files.map((f) => `- ${f}`).join('\n'));

const MARKERS = {
  verdict: 'PASS means the work is acceptable. FAIL means something must be fixed. NEEDS_INPUT means you cannot conclude without an answer from the user.\n\nRESULT: PASS\nRESULT: FAIL\nRESULT: NEEDS_INPUT',
  plain: 'DONE means this step is complete. NEEDS_INPUT means you cannot continue without an answer from the user.\n\nRESULT: DONE\nRESULT: NEEDS_INPUT',
};
const ending = (step) => `The last line of your final message must be exactly one of the lines below, with nothing after it. ${MARKERS[hasVerdict(step) ? 'verdict' : 'plain']}`;

/**
 * Prompt of a new session.
 * results: [{ step, result }] of the earlier steps; returned: { step, result } when the task was sent back;
 * previous: this step's last result when it runs again; inputs: the user's messages [{ step, content, reply_to }];
 * files: attachment paths; log: this step's messages when an interrupted conversation continues without its session.
 */
export function buildPrompt({ project, step, task, skills, results = [], returned, previous, isRerun, inputs = [], files = [], log = [] }) {
  const parts = [
    section('role', `You are responsible for the ${STEP_NAMES[step]} step of a task on a Kanban board. The steps are Plan, Coding, Review and Test; another agent does each of the others.`, 'Write in the language of the task.'),
    section('step_rules', 'These rules win over the skills and the project rules.', STEP_RULES[step]),
  ];
  if (skills.length) parts.push(section('skills', 'Guidelines to follow within the step rules. Where they disagree, the more specific one wins.', skills.map((s) => `\n# ${s.name}\n${s.content}`).join('\n')));
  if (project.prompt) parts.push(section('project_rules', 'These rules win over the skills, but not over the step rules.', project.prompt));
  parts.push(section('task', `Title: ${task.title}`, task.description && `Description:\n${task.description}`));
  for (const r of results) parts.push(section(`${r.step}_result`, r.result));
  if (returned) parts.push(section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result));
  if (isRerun) {
    parts.push(section('previous_run', 'This step ran before. An earlier run may have left changes in the files, so check their current state and continue from there.', previous && `Its last complete result:\n${previous}`));
  }
  if (log.length) parts.push(section('conversation', 'The conversation of this step so far:', log.map((m) => `[${m.role}] ${m.content}`).join('\n\n')));
  if (inputs.length) {
    parts.push(section('user_input', 'What the user said during this task. It wins over everything above; later messages win over earlier ones.',
      inputs.map((m) => `[${STEP_NAMES[m.step]}]${m.reply_to ? ` Question from the agent:\n${m.reply_to}\nAnswer:` : ''} ${m.content}`).join('\n\n')));
  }
  if (files.length) parts.push(attached(files));
  parts.push(section('request', `Do the ${STEP_NAMES[step]} step now.`, ending(step)));
  return parts.join('\n\n');
}

/** Prompt for an answer inside the same session */
export const buildReply = (step, content, files) => [
  content,
  files.length && attached(files),
  ending(step),
].filter(Boolean).join('\n\n');
