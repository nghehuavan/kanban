// The workflow, as pure functions: what a task may do, what an agent is told, and how a run ended.
import fs from 'node:fs';

export const STEPS = ['plan', 'coding', 'review', 'test'];
const COLUMNS = [...STEPS, 'done'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };
/** Steps that end with a pass or fail verdict */
const hasVerdict = (step) => step === 'review' || step === 'test';
/** Every step leaves one Markdown document in the task. The later steps work from it. */
export const documentName = (step) => `${step}.md`;

// ---------- What a task may do ----------
/**
 * Allowed actions for a task in the column `step`. `row` is the state of that step (absent for Done).
 * The user may move a task to any column unless its agent is running: moveTo lists the later ones, returnTo the earlier ones.
 * next is the column to suggest: only a step that succeeded has one.
 */
export function actionsFor(step, row) {
  const actions = { run: false, reply: false, stop: false, next: null, moveTo: [], returnTo: [] };
  const index = COLUMNS.indexOf(step);
  if (row?.state === 'running') return { ...actions, stop: true };
  const free = { ...actions, moveTo: COLUMNS.slice(index + 1), returnTo: COLUMNS.slice(0, index) };
  if (step === 'done') return free;
  const passed = row.state === 'done' && !row.stale && (!hasVerdict(step) || row.verdict === 'pass');
  return { ...free, run: true, reply: row.state === 'waiting', next: passed ? COLUMNS[index + 1] : null };
}

// ---------- What an agent is told ----------
// These rules are not a setting, because the later steps depend on the document of the earlier ones. The rules and prompt of a project win over them.
export const STEP_RULES = {
  plan: `You are a senior software architect. Write the plan for this task.
- Do not change any file.
- Read the related code before planning, and base the plan on what is really there.
- Prefer the simplest change that fits the existing architecture.
- If something unclear would change the plan, ask before finishing.
- When a skill asks to write code or tests, use it to decide what the plan must contain. Do not do that work now.
- Write the plan so that a developer can carry it out without analysing the task again: exact files, functions, names and data.`,
  coding: `You are a senior software developer. Make the change that the task asks for.
- When there is a plan.md, use it as your guide, not as a script. Check it against the code, choose a better way where the code calls for one, and report the difference.
- When there is no plan.md, analyse the task and the related code yourself, decide on a short approach, then carry it out. Do not stop only because there is no plan.
- Decide technical details yourself. Ask only when the answer would change the behavior or the scope.
- Read the existing code and conventions before editing, and follow them.
- Keep changes focused on the task. Do not change public APIs, schemas or business rules beyond what the task or the plan asks for without asking.
- Never read or print secrets, credentials or production data.`,
  review: `You are a senior code reviewer who did not write this code. Review the work of the Coding step against the task, plan.md and coding.md.
- Do not change any file.
- Check the real code, not only coding.md. Look at the files it lists. In a git repository, use git diff on those files; other changes in the folder may belong to other tasks.
- When a skill asks to write code or tests, use it as a criterion to judge the work. Do not do that work yourself.
- Report only problems you can explain with a concrete case. Do not fail the work for style preferences.`,
  test: `You are a senior test engineer. Test the work of the Coding step against the task, plan.md and coding.md.
- You may add or update tests, but do not change product code. When a skill describes product code, use it to decide what to test.
- Prove that the work meets the task by running it, not by reading it. Start from the Verification section of plan.md.
- Report real results only. Say clearly what you could not run.`,
};
/** General working methods of each step, from server/skills/. Read once at the start. A project can turn them off for a step. */
export const BUILT_IN_SKILLS = Object.fromEntries(STEPS.map((step) => [step, fs.readFileSync(new URL(`./skills/${step}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim()]));
/** Headings of each document, with what belongs under them */
const OUTLINES = {
  plan: ['Goal', 'Scope: what is included and what is not', 'Files to change: path and what changes', 'Steps: in order, each one checkable', 'Risks', 'Verification: tests to add, commands to run, manual checks'],
  coding: ['Changed files: every file and why', 'Differences from the plan', 'Checks: commands and their real results', 'Notes for Review and Test'],
  review: ['Problems: file, line, severity and suggested fix for each one, or "None"', 'What was checked'],
  test: ['Tested: what, with which commands, and the real results', 'Failures: how to reproduce each one, or "None"', 'Not tested, and why'],
};
const MARKERS = {
  verdict: 'PASS means the work is acceptable. FAIL means something must be fixed. NEEDS_INPUT means you cannot conclude without an answer from the user.\n\nRESULT: PASS\nRESULT: FAIL\nRESULT: NEEDS_INPUT',
  plain: 'DONE means this step is complete. NEEDS_INPUT means you cannot continue without an answer from the user.\n\nRESULT: DONE\nRESULT: NEEDS_INPUT',
};

export const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag.split(' ')[0]}>`;
const documentSection = (step, content) => section(`document name="${documentName(step)}"`, content);
const attached = (files) => section('attached_files', 'Read them directly from these paths:', ...files.map((f) => `- ${f}`));
/** How to finish: the document of the step, then the result line */
const ending = (step) => [
  `When the step is complete, your final message is saved as ${documentName(step)}. The other steps see only that document, so it must be complete, in Markdown, with nothing before it. Keep it short: do not repeat the earlier documents or paste code that can be read in the files. Use these headings, translating only the text under them:`,
  OUTLINES[step].map((line) => `## ${line}`).join('\n'),
  'If you need an answer from the user, write only your questions instead.',
  `The last line of your final message must be exactly one of the lines below, with nothing after it. ${MARKERS[hasVerdict(step) ? 'verdict' : 'plain']}`,
].join('\n\n');

/**
 * Prompt of a new session.
 * documents: [{ step, result }] of the earlier steps; returned: { step, result } when the task was sent back;
 * skipped, outdated: earlier steps without a document, and those whose document is older than the work before it;
 * previous: this step's last document when it runs again; inputs: the user's messages [{ step, content, reply_to }];
 * project: with its own prompt and rules, and the prompt, rules and skills of each step, where built_in_skills says whether to send the built-in ones;
 * knowledge: the applied documents about the project [{ name, content }]; files: attachment paths; log: this step's messages when an interrupted conversation continues without its session.
 */
export function buildPrompt({ project, step, task, knowledge = [], documents, skipped = [], outdated = [], returned, previous, isRerun, inputs, files, log }) {
  const own = project.steps[step];
  return [
    section('role', `You are responsible for the ${STEP_NAMES[step]} step of a task on a Kanban board. The steps are Plan, Coding, Review and Test; another agent does each of the others.`, 'Write in the language of the task. Where the rules, prompts, knowledge and skills below disagree, the section that comes first wins. user_input wins over all of them.'),
    project.rules && section('project_rules', project.rules),
    project.prompt && section('project_prompt', project.prompt),
    section('step_rules', STEP_RULES[step]),
    own.rules && section('custom_step_rules', own.rules),
    own.prompt && section('step_prompt', own.prompt),
    knowledge.length && section('project_knowledge', 'Where this disagrees with the code, trust the code and say so. Nothing under "Needs confirmation" is certain.', knowledge.map((k) => `\n# ${k.name}\n${k.content}`).join('\n')),
    own.skills && section('step_skills', own.skills),
    own.built_in_skills && section('built_in_skills', 'General practices for this step. Use the parts that fit the size and kind of this task.', BUILT_IN_SKILLS[step]),
    section('task', `Title: ${task.title}`, task.description && `Description:\n${task.description}`),
    ...documents.map((d) => documentSection(d.step, d.result)),
    (skipped.length || outdated.length) && section('earlier_steps', 'The user moved the task on without them:',
      skipped.length && `- Skipped, so there is no document: ${skipped.map(documentName).join(', ')}. Work from the task and the real files instead, and do not ask for it.`,
      outdated.length && `- Outdated, so check it against the real files: ${outdated.map(documentName).join(', ')}`),
    returned && section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result),
    isRerun && section('previous_run', 'This step ran before. An earlier run may have left changes in the files, so check their current state and continue from there.', previous && `The last complete ${documentName(step)}:\n${previous}`),
    log.length && section('conversation', 'The conversation of this step so far:', log.map((m) => `[${m.role}] ${m.content}`).join('\n\n')),
    inputs.length && section('user_input', 'Later messages win over earlier ones.',
      inputs.map((m) => `[${STEP_NAMES[m.step]}]${m.reply_to ? ` Question from the agent:\n${m.reply_to}\nAnswer:` : ''} ${m.content}`).join('\n\n')),
    files.length && attached(files),
    section('request', `Do the ${STEP_NAMES[step]} step now.`, ending(step)),
  ].filter(Boolean).join('\n\n');
}
/** Prompt for an answer inside the same session */
export const buildReply = (step, content, files) => [content, files.length && attached(files), ending(step)].filter(Boolean).join('\n\n');

// ---------- How a run ended ----------
// Agents often wrap the marker in Markdown (**RESULT: PASS**) or copy its explanation in parentheses
const MARKER = /^[\s*_`#>-]*RESULT[\s*_`]*:[\s*_`]*(DONE|PASS|FAIL|NEEDS_INPUT)[\s*_`.]*(\([^)]*\)[\s*_`.]*)?$/i;
const UNCLEAR = /^[\s*_`#>-]*RESULT[\s*_`]*:/;

/**
 * Find the marker near the end of a message. A pass must be the very last line; any other marker may be
 * followed by a short remark, because reading it never lets unfinished work through.
 */
function splitMarker(text = '') {
  const lines = text.trimEnd().split('\n');
  const filled = lines.map((_, i) => i).filter((i) => lines[i].trim() && !/^\s*```\w*\s*$/.test(lines[i]));
  for (const i of filled.slice(-5).reverse()) {
    const marker = lines[i].match(MARKER)?.[1].toUpperCase();
    if (!marker && !UNCLEAR.test(lines[i])) continue;
    if (!marker || (marker === 'PASS' && i !== filled.at(-1))) return { marker: 'UNCLEAR', body: text.trim() };
    // Also drop a code fence that only held the marker
    const fenced = /^\s*```/.test(lines[i - 1] || '') && /^\s*```/.test(lines[i + 1] || '');
    lines.splice(fenced ? i - 1 : i, fenced ? 3 : 1);
    return { marker, body: lines.join('\n').trim() };
  }
  return { marker: null, body: text.trim() };
}
export const stripMarker = (text) => splitMarker(text).body;

/** A final reply ending in a question means the agent needs input */
const looksLikeQuestion = (text) => /\?\s*(\*\*|`|\))?\s*$/m.test(text.split('\n').filter(Boolean).slice(-3).join('\n'));

/**
 * Decide how a run ended: { state, verdict, result, note }.
 * texts: the agent's messages in order; denials: refused tool calls; asked: a tool asked the user something.
 */
export function decideOutcome({ step, stopped, cliError, texts, denials, asked }) {
  const end = (state, note = '', verdict = null, result = null) => ({ state, verdict, result, note });
  if (stopped) return end('stopped', 'Agent stopped.');
  const { marker, body } = splitMarker(texts.at(-1));
  const result = body || stripMarker(texts.at(-2)); // the marker may come alone in its own message
  const denied = denials.length
    ? `Permission denied: ${denials.join('; ')}.\nA reply does not grant permission. Turn on "Auto-approve permissions" for the AI agent of this step. If it is on already, a policy on this computer limits it: allow the exact command in the extra arguments of the agent, e.g. --allowedTools "Bash(npm test *)", unless the policy forbids it. Then run the step again.`
    : '';

  if (cliError) return end('error', [cliError, denied].filter(Boolean).join('\n'));
  if (marker === 'UNCLEAR') return end('error', 'The result line of the agent is unclear');
  if (marker === 'NEEDS_INPUT') return end('waiting', denied);
  if (hasVerdict(step)) {
    if (marker === 'PASS' || marker === 'FAIL') {
      return result ? end('done', denied, marker.toLowerCase(), result) : end('error', 'The agent gave a verdict without a report');
    }
  } else if (marker === 'FAIL') return end('error', 'The agent reported that it could not finish');
  else if (marker && result) return end('done', denied, null, result);

  if (denied || asked) return end('waiting', denied);
  if (!result) return end('error', 'The agent ended without a reply');
  if (looksLikeQuestion(result)) return end('waiting');
  return hasVerdict(step) ? end('error', 'The agent did not give a verdict') : end('done', '', null, result);
}
