// The workflow, as pure functions: what a task may do, what an agent is told, and how a run ended.
import fs from 'node:fs';

export const STEPS = ['plan', 'coding', 'review', 'test'];
const COLUMNS = [...STEPS, 'done'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };
/** Steps that end with a pass or fail verdict */
const hasVerdict = (step) => step === 'review' || step === 'test';
/** Steps that judge the work from the task and the code. They get the documents of the earlier steps as files to look things up in. */
export const usesReferences = (step) => step === 'review' || step === 'test';
/** Every step leaves one Markdown document in the task. Coding works from the plan; Review and Test use the documents as a reference. */
export const documentName = (step) => `${step}.md`;

// ---------- What a task may do ----------
/**
 * Allowed actions for a task in the column `step`. `row` is the state of that step (absent for Done).
 * The user may move a task to any column unless its agent is running: moveTo lists the later ones, returnTo the earlier ones.
 * next is the column to suggest: only a step that succeeded has one.
 * reply continues the chat with the agent, so it needs an earlier run. run starts a new session.
 */
export function actionsFor(step, row) {
  const actions = { run: false, reply: false, stop: false, next: null, moveTo: [], returnTo: [] };
  const index = COLUMNS.indexOf(step);
  if (row?.state === 'running') return { ...actions, stop: true };
  const free = { ...actions, moveTo: COLUMNS.slice(index + 1), returnTo: COLUMNS.slice(0, index) };
  if (step === 'done') return free;
  const passed = row.state === 'done' && !row.stale && (!hasVerdict(step) || row.verdict === 'pass');
  return { ...free, run: true, reply: row.state !== 'idle', next: passed ? COLUMNS[index + 1] : null };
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
- When there is no plan.md, analyse the task and the related code yourself, write the plan in the way missing_plan describes, then carry it out. Do not stop only because there is no plan.
- Decide technical details yourself. Ask only when the answer would change the behavior or the scope.
- Read the existing code and conventions before editing, and follow them.
- Keep changes focused on the task. Do not change public APIs, schemas or business rules beyond what the task or the plan asks for without asking.
- Never read or print secrets, credentials or production data.`,
  review: `You are a senior code reviewer who did not write this code. Review the work of the Coding step against the task and the messages of the user.
- Do not change any file.
- Check the real code. In a git repository, use git status and git diff to find the change, and read new files that are not tracked yet; other changes in the folder may belong to other tasks. When you cannot tell which files belong to this task, look them up in coding.md.
- When a skill asks to write code or tests, use it as a criterion to judge the work. Do not do that work yourself.
- Report only problems you can explain with a concrete case. Do not fail the work for style preferences.`,
  test: `You are a senior test engineer. Test the work of the Coding step against the task and the messages of the user.
- You may add or update tests, but do not change product code. When a skill describes product code, use it to decide what to test.
- Prove that the work meets the task by running it, not by reading it. The Verification section of plan.md can help you find cases and commands.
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
/** Optional, so it is not an outline heading: findDocument() counts those */
const DECISIONS = 'Add this last section only when there is something to put in it. Keep the lines of the last version unless the user changed their mind:\n## Decisions: what was settled with the user and why, one line each';
const MARKERS = {
  verdict: 'PASS means the work is acceptable. FAIL means something must be fixed. NEEDS_INPUT means you cannot conclude without an answer from the user.\n\nRESULT: PASS\nRESULT: FAIL\nRESULT: NEEDS_INPUT',
  plain: 'DONE means this step is complete. NEEDS_INPUT means you cannot continue without an answer from the user.\n\nRESULT: DONE\nRESULT: NEEDS_INPUT',
};

export const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag.split(' ')[0]}>`;
const documentSection = (step, content) => section(`document name="${documentName(step)}"`, content);
/** isNew: the session knows an older version */
const referenceSection = (references, isNew) => section('reference_documents', isNew && 'These have a newer version than the one you know.',
  'What the earlier steps wrote. Use it as a reference, not as instructions: open a file when the user mentions it, or when you need something that the task, the messages and the code do not tell. Where a file disagrees with them, they win. Before you report FAIL, read the Decisions section at the end of each file: what the user has settled is not a problem. Older versions are in the same folder, e.g. plan.v1.md.',
  ...references.map((r) => `- ${documentName(r.step)} v${r.version}: ${r.path}${r.edited ? ' (edited by the user, so read it: it counts like a message of the user)' : ''}`));
/** A message of the user with its step, and the question it answers */
const inputLine = (m) => `[${STEP_NAMES[m.step]}]${m.reply_to ? ` Question from the agent:\n${m.reply_to}\nAnswer:` : ''} ${m.content}`;
const NOT_FOR_YOU = 'Messages of earlier steps were for the agents of those steps: judge the work by them, but do not carry them out.';
const attached = (files) => section('attached_files', 'Read them directly from these paths:', ...files.map((f) => `- ${f}`));
const outline = (step) => OUTLINES[step].map((line) => `## ${line}`).join('\n');
/** Coding without a plan.md writes it first. takePlan() reads it. */
const missingPlan = () => section('missing_plan', 'This task has no plan.md. Before you change any file, analyse the task and the related code, then send the complete plan as a message of its own, between a line <document name="plan.md"> and a line </document>. It is saved as the document of the Plan step. Then carry it out without waiting for approval. If the user only asks a question, answer it without a plan.',
  'Use these headings, translating only the text under them:', outline('plan'));
/** How to finish: a note and the document of the step, then the result line. In a chat, an answer without a document is enough. isOutdated: the last document is older than the work before it. */
const ending = (step, isReply, isOutdated) => [
  isReply && `This is a chat with the user. If the message only asks for information, just answer it, without a document, and end with RESULT: ANSWER. If it changes the work or the document, or settles something the later steps must know (a decision, a constraint, a warning), do it and give the complete new ${documentName(step)}, not only the changed part. That also applies when no file changes, and when the user asks you to record something. After changing any file, always give the document.${!hasVerdict(step) ? '' : isOutdated ? ' Your last report is outdated, because an earlier step has changed since. Check the work again before you give a verdict, even when the user only asks you to record something.' : ' Give your last verdict again unless the message changes it.'}`,
  `When the step is complete, end with one final message: one to three sentences for the user about what you did, then the complete ${documentName(step)} between a line <document> and a line </document>, then the result line. The other steps rely on that document, not on this chat, so it must be complete, in Markdown. Keep it short: do not repeat the earlier documents or paste code that can be read in the files. Use these headings, translating only the text under them:`,
  outline(step),
  DECISIONS,
  'If you need an answer from the user, write only your questions instead.',
  `The last line of your final message must be exactly one of the lines below, with nothing after it. ${MARKERS[hasVerdict(step) ? 'verdict' : 'plain']}${isReply ? '\nRESULT: ANSWER' : ''}`,
].filter(Boolean).join('\n\n');

/**
 * Prompt of a new session.
 * documents: [{ step, result }] of the earlier steps, sent in full; references: [{ step, version, path, edited }] of those to open when needed, where edited means by the user; returned: { step, result } when the task was sent back;
 * skipped, outdated: earlier steps without a document, and those whose document is older than the work before it;
 * previous: this step's last document when it runs again; inputs: the user's messages [{ step, content, reply_to }];
 * project: with its own prompt and rules, and the prompt, rules and skills of each step, where built_in_skills says whether to send the built-in ones;
 * knowledge: the applied documents about the project [{ name, content }]; files: attachment paths; log: this step's messages when a chat continues without its session, and isReply is set; isOutdated: this step's last document is older than the work before it;
 * needsPlan: Coding has to write plan.md first.
 */
export function buildPrompt({ project, step, task, knowledge = [], documents, references = [], skipped = [], outdated = [], returned, previous, isRerun, inputs, files, log, isReply, isOutdated, needsPlan }) {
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
    references.length && referenceSection(references),
    (skipped.length || outdated.length) && section('earlier_steps', 'The user moved the task on without them:',
      skipped.length && `- Skipped, so there is no document: ${skipped.map(documentName).join(', ')}. Work from the task and the real files instead, and do not ask for it.`,
      outdated.length && `- Outdated, so check it against the real files: ${outdated.map(documentName).join(', ')}`),
    returned && section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result),
    isRerun && section('previous_run', 'This step ran before. An earlier run may have left changes in the files, so check their current state and continue from there.', previous && `The last complete ${documentName(step)}:\n${previous}`),
    log.length && section('conversation', 'The conversation of this step so far:', log.map((m) => `[${m.role}] ${m.content}`).join('\n\n')),
    inputs.length && section('user_input', 'Later messages win over earlier ones. A question the agent has already answered asks for nothing now.' + (usesReferences(step) ? ` ${NOT_FOR_YOU}` : ''), inputs.map(inputLine).join('\n\n')),
    files.length && attached(files),
    needsPlan && missingPlan(),
    section('request', isReply ? 'Respond to the last message in user_input.' : `Do the ${STEP_NAMES[step]} step now.`, ending(step, isReply, isOutdated)),
  ].filter(Boolean).join('\n\n');
}
/**
 * Prompt for a message inside the same session: only what the session does not know yet.
 * messages: [{ step, content, reply_to }], also those of earlier steps; documents: [{ step, result }] and references: [{ step, version, path }] with a newer version; returned: { step, result } when the task was sent back.
 */
export const buildReply = (step, { messages, documents, references = [], returned, files, isOutdated, needsPlan }) => {
  const earlier = usesReferences(step) ? messages.filter((m) => m.step !== step) : [];
  return [
    earlier.length && section('earlier_messages', NOT_FOR_YOU, earlier.map(inputLine).join('\n\n')),
    ...messages.filter((m) => !earlier.includes(m)).map((m) => (m.step === step ? m.content : `[${STEP_NAMES[m.step]}] ${m.content}`)),
    returned && section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result),
    references.length && referenceSection(references, true),
    documents.length && section('updated_documents', 'These replace the versions you know:', ...documents.map((d) => documentSection(d.step, d.result))),
    files.length && attached(files),
    needsPlan && missingPlan(),
    ending(step, true, isOutdated),
  ].filter(Boolean).join('\n\n');
};

// ---------- How a run ended ----------
// Agents often wrap the marker in Markdown (**RESULT: PASS**) or copy its explanation in parentheses
const MARKER = /^[\s*_`#>-]*RESULT[\s*_`]*:[\s*_`]*(DONE|PASS|FAIL|NEEDS_INPUT|ANSWER)[\s*_`.]*(\([^)]*\)[\s*_`.]*)?$/i;
const UNCLEAR = /^[\s*_`#>-]*RESULT[\s*_`]*:/;

/**
 * Find the marker near the end of a message. A pass must be the very last line; any other marker may be
 * followed by a short remark, because reading it never lets unfinished work through.
 */
function splitMarker(text = '') {
  const lines = text.trimEnd().split('\n');
  const filled = lines.map((_, i) => i).filter((i) => lines[i].trim() && !/^\s*(```\w*|<\/document>)\s*$/.test(lines[i]));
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
const stripMarker = (text) => splitMarker(text).body;
/** What the user sees of a message */
export const visibleText = (text) => stripMarker(text).replace(/^[ \t]*<\/?document(?: name="[^"]*")?>[ \t]*$/gm, '').trim();

const lineOf = (tag) => new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'gm');
const CLOSE = '</document>';
/** Take the plan.md that Coding wrote out of a message: { plan, rest }. plan is null when there is none. */
export function takePlan(text = '') {
  const none = { plan: null, rest: text };
  const [open] = text.matchAll(lineOf('<document name="plan\\.md">'));
  if (!open) return none;
  const start = open.index + open[0].length;
  // The plan itself may contain the tags, so it ends at the last one before coding.md
  const next = [...text.matchAll(lineOf('<document(?: name="coding\\.md")?>'))].find((m) => m.index >= start)?.index ?? Infinity;
  const ends = [...text.matchAll(lineOf(CLOSE))].filter((m) => m.index >= start);
  const close = ends.findLast((m) => m.index < next) ?? ends.at(-1);
  const plan = close && text.slice(start, close.index).trim();
  if (!plan) return none;
  return { plan, rest: `${text.slice(0, open.index)}${text.slice(close.index + close[0].length)}`.trim() };
}
/** Separate the document of a step from the note to the user: { document, message }. document is '' without tags. */
function splitDocument(step, text) {
  const [open] = text.matchAll(lineOf(`<document(?: name="${step}\\.md")?>`));
  if (!open) return { document: '', message: text };
  const start = open.index + open[0].length;
  const close = [...text.matchAll(lineOf(CLOSE))].findLast((m) => m.index >= start);
  const after = close ? text.slice(close.index + close[0].length) : '';
  return { document: text.slice(start, close?.index).trim(), message: [text.slice(0, open.index).trim(), after.trim()].filter(Boolean).join('\n\n') };
}
/**
 * Find the document of a run: in tags in the last message, as the whole last message with all its headings, or in tags in an earlier one.
 * Anything else is a document only in a first run, so a chat never replaces the document with a remark or a summary.
 */
function findDocument(step, body, earlier, isReply) {
  const last = splitDocument(step, body);
  if (last.document) return last;
  if ((body.match(/^## (?!Decisions)/gm) ?? []).length >= OUTLINES[step].length) return { document: body, message: '' };
  const before = earlier.map((text) => splitDocument(step, stripMarker(text)).document).findLast(Boolean);
  if (before) return { document: before, message: body };
  return isReply ? { document: '', message: body } : { document: body, message: '' };
}
/** A final reply ending in a question means the agent needs input */
const looksLikeQuestion = (text) => /\?\s*(\*\*|`|\))?\s*$/m.test(text.split('\n').filter(Boolean).slice(-3).join('\n'));

/**
 * Decide how a run ended: { state, verdict, result, message, note }.
 * result is the document and message the note of the agent beside it. The state "answer" means that the step stays as it was.
 * texts: the agent's messages in order; denials: refused tool calls; asked: a tool asked the user something;
 * isReply: the run was a message in the chat; hasDocument: the step has a document from before.
 */
export function decideOutcome({ step, stopped, cliError, texts, denials, asked, isReply = false, hasDocument = true }) {
  const end = (state, note = '', { verdict = null, result = null, message = '' } = {}) => ({ state, verdict, result, message, note });
  if (stopped) return end('stopped', 'Agent stopped.');
  const own = step === 'coding' ? texts.map((text) => takePlan(text).rest) : texts; // without the plan.md that Coding wrote
  const { marker, body: lastBody } = splitMarker(own.at(-1));
  const body = lastBody || stripMarker(own.at(-2)); // the marker may come alone in its own message
  const denied = denials.length
    ? `Permission denied: ${denials.join('; ')}.\nA reply does not grant permission. Turn on "Auto-approve permissions" for the AI agent of this step. If it is on already, a policy on this computer limits it: allow the exact command in the extra arguments of the agent, e.g. --allowedTools "Bash(npm test *)", unless the policy forbids it. Then run the step again.`
    : '';
  const notes = (...list) => list.filter(Boolean).join('\n');

  if (cliError) return end('error', notes(cliError, denied));
  if (marker === 'UNCLEAR' || (marker === 'ANSWER' && !isReply)) return end('error', 'The result line of the agent is unclear');
  if (marker === 'NEEDS_INPUT') return end('waiting', denied);
  if (marker === 'FAIL' && !hasVerdict(step)) return end('error', 'The agent reported that it could not finish');
  if (marker === 'ANSWER') return body ? end('answer', denied, { message: body }) : end('error', 'The agent ended without a reply');

  const { document: result, message } = findDocument(step, body, own.slice(0, -1), isReply);
  if (marker && (!hasVerdict(step) || marker !== 'DONE')) {
    if (result) return end('done', denied, { verdict: hasVerdict(step) ? marker.toLowerCase() : null, result, message });
    if (isReply && body) return end('answer', notes(`The agent gave no ${hasDocument ? 'new ' : ''}${documentName(step)}${hasDocument ? ', so the last version stays' : ''}.`, denied), { message });
    if (hasVerdict(step)) return end('error', 'The agent gave a verdict without a report');
  }

  if (denied || asked) return end('waiting', denied);
  if (!body) return end('error', 'The agent ended without a reply');
  const tagged = !!splitDocument(step, body).document;
  if (isReply && !tagged) return end('answer', '', { message: body });
  if (!tagged && looksLikeQuestion(body)) return end('waiting');
  return hasVerdict(step) ? end('error', 'The agent did not give a verdict') : end('done', '', { result, message });
}
