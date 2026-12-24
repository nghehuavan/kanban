// Changes the assistant may propose. The server checks and describes them; only applyChanges() writes, after the user approved.
// It uses the same functions as the page, so the rules of the board hold here too.
import { createHash } from 'node:crypto';
import { httpError } from './db.js';
import { isDirectory } from './files.js';
import { PROJECT_DOCUMENTS, getProject, listAgents, saveProject } from './settings.js';
import { createTask, deleteTask, getDocument, getTask, nextStep, replyStep, returnStep, runStep, savePlan, updateTask } from './tasks.js';
import { STEPS, STEP_NAMES } from './workflow.js';

const LIMIT = 50; // changes in one proposal
const CHANGED = 'Changed since this was proposed';
const text = (value) => String(value ?? '').trim();
const quote = (title) => `"${title}"`;
/** Something to compare later. A hash, because the settings of an agent must not end up in a chat. */
const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Everything the user judged a task by: its texts, the state of its steps, and its latest document and message */
const situation = ({ title, description, step, steps, documents, messages }) => ({
  step, seen: fingerprint([title, description, steps.map((s) => [s.state, s.verdict, s.stale, s.run_count]), documents.at(-1)?.id, messages.at(-1)?.id]),
});
/** The agent that would work on a step of a task now */
function agentFor(task, step) {
  const id = task.steps.find((s) => s.step === step).agent_id ?? getProject(task.project_id).steps[step].agent_id;
  return listAgents().find((a) => a.id === id);
}
const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, from[k]]));
const PROJECT_TEXTS = ['prompt', 'rules'], STEP_TEXTS = ['prompt', 'rules', 'skills'];
const given = (input, fields) => fields.filter((f) => input[f] !== undefined);
/** The given text fields that differ from now. Returns { before, after }. */
function differences(input, now, fields) {
  const changed = given(input, fields).filter((f) => text(input[f]) !== now[f]);
  if (!changed.length) throw httpError(400, 'There is nothing to change');
  return { before: pick(now, changed), after: Object.fromEntries(changed.map((f) => [f, text(input[f])])) };
}

/**
 * One entry per type of change.
 * help and fields: what the agent is told and may send. required: the fields it cannot do without. describe(input): { label, before, after }, or an error when the change cannot work.
 * alone: 'change' when it must be the only change of a proposal, 'type' when it only goes with others of its type.
 * guard(input): what must still be the same when the user applies it. apply(input, guard): may return more for the result.
 */
const TYPES = {
  create_task: {
    help: 'a new task in the column Plan. title, description?, project_id?',
    fields: ['project_id', 'title', 'description'],
    required: ['title'],
    describe(input) {
      const title = text(input.title);
      if (!title) throw httpError(400, 'A task needs a title');
      return { label: `Create ${quote(title)}`, before: null, after: { title, description: text(input.description) } };
    },
    guard: () => null,
    apply: (input) => ({ task_id: createTask(input).id }),
  },
  update_task: {
    help: 'title? and description? of task_id',
    fields: ['task_id', 'title', 'description'],
    required: ['task_id'],
    describe(input) {
      const task = getTask(input.task_id);
      if (input.title !== undefined && !text(input.title)) throw httpError(400, 'A task needs a title');
      return { label: `Change ${quote(task.title)}`, ...differences(input, task, ['title', 'description']) };
    },
    guard: (input) => pick(getTask(input.task_id), given(input, ['title', 'description'])),
    apply: (input) => { updateTask(input.task_id, pick(input, ['title', 'description'])); },
  },
  edit_plan: {
    help: 'the complete new content of the plan.md that task_id already has. Later results become outdated',
    fields: ['task_id', 'content'],
    required: ['task_id', 'content'],
    describe(input) {
      const task = getTask(input.task_id);
      const { content } = getDocument(task.id, 'plan.md');
      const now = { 'plan.md': content };
      if (!text(input.content)) throw httpError(400, 'The plan is empty');
      if (task.step === 'done') throw httpError(400, 'Return the task to an earlier step first');
      return { label: `Edit plan.md of ${quote(task.title)}`, ...differences({ 'plan.md': input.content }, now, ['plan.md']) };
    },
    guard: (input) => ({ version: getDocument(input.task_id, 'plan.md').version }),
    apply: (input, { version }) => { savePlan(input.task_id, 'plan.md', { content: input.content, version }); },
  },
  move_task: {
    help: 'move task_id to the column "to" without running anything. message?: a note for the agent, only when the task goes back',
    fields: ['task_id', 'to', 'message'],
    required: ['task_id', 'to'],
    describe(input) {
      const task = getTask(input.task_id);
      const back = task.actions.returnTo.includes(input.to);
      if (!back && !task.actions.moveTo.includes(input.to)) throw httpError(400, `${quote(task.title)} cannot move from ${STEP_NAMES[task.step]} to ${STEP_NAMES[input.to] ?? input.to} now`);
      if (!back && input.message !== undefined) throw httpError(400, 'A message is only possible when the task goes back');
      return {
        label: `Move ${quote(task.title)} from ${STEP_NAMES[task.step]} to ${STEP_NAMES[input.to]}`,
        before: { column: STEP_NAMES[task.step] }, after: { column: STEP_NAMES[input.to], ...(input.message && { message: text(input.message) }) },
      };
    },
    guard: (input) => situation(getTask(input.task_id)),
    apply: (input, { step }) => { moveTask(input.task_id, step, input.to, input.message); },
  },
  update_project: {
    help: 'name?, prompt? and rules? of a project. The prompt and rules go to every step',
    fields: ['project_id', 'name', ...PROJECT_TEXTS],
    required: [],
    describe(input) {
      const project = getProject(input.project_id);
      if (input.name !== undefined && !text(input.name)) throw httpError(400, 'A project needs a name');
      const found = differences(input, project, ['name', ...PROJECT_TEXTS]);
      return { label: `Change the settings of ${quote(project.name)}: ${Object.keys(found.after).join(', ')}`, ...found };
    },
    guard: (input) => pick(getProject(input.project_id), given(input, ['name', ...PROJECT_TEXTS])),
    apply: (input) => { saveProject(input.project_id, pick(input, given(input, ['name', ...PROJECT_TEXTS]))); },
  },
  update_step: {
    help: 'prompt?, rules? and skills? of one step in a project',
    fields: ['project_id', 'step', ...STEP_TEXTS],
    required: ['step'],
    describe(input) {
      const project = getProject(input.project_id);
      if (!STEPS.includes(input.step)) throw httpError(400, `Choose a step: ${STEPS.join(', ')}`);
      const found = differences(input, project.steps[input.step], STEP_TEXTS);
      return { label: `Change the ${STEP_NAMES[input.step]} settings of ${quote(project.name)}: ${Object.keys(found.after).join(', ')}`, ...found };
    },
    guard: (input) => pick(getProject(input.project_id).steps[input.step], given(input, STEP_TEXTS)),
    apply: (input) => { saveProject(input.project_id, { steps: { [input.step]: pick(input, given(input, STEP_TEXTS)) } }); },
  },
  update_knowledge: {
    help: 'the complete new content of a knowledge document. kind, content, steps? that receive it (needed for a new document), name for a skill, which must exist',
    fields: ['project_id', 'kind', 'name', 'content', 'steps'],
    required: ['kind', 'content'],
    describe(input) {
      const project = getProject(input.project_id);
      const now = findKnowledge(input);
      const name = input.kind === 'skill' ? text(input.name) : PROJECT_DOCUMENTS[input.kind];
      if (!name) throw httpError(400, `Choose a kind: ${[...Object.keys(PROJECT_DOCUMENTS), 'skill'].join(', ')}, and a name for a skill`);
      if (input.kind === 'skill' && !now) throw httpError(400, `There is no skill guide ${quote(name)}`);
      if (!text(input.content)) throw httpError(400, 'The document is empty. The user can remove it in the project settings');
      if (input.steps !== undefined && (!Array.isArray(input.steps) || input.steps.some((s) => !STEPS.includes(s)))) throw httpError(400, 'Unknown step');
      if (!now && !input.steps) throw httpError(400, 'A new document needs its steps');
      const next = { content: text(input.content), ...(input.steps && { steps: STEPS.filter((s) => input.steps.includes(s)) }) };
      const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(now?.[k]));
      if (!changed.length) throw httpError(400, 'There is nothing to change');
      return { label: `${now ? 'Change' : 'Write'} ${quote(name)} in the knowledge of ${quote(project.name)}`, before: now && pick(now, changed), after: pick(next, changed) };
    },
    guard: (input) => findKnowledge(input),
    apply: ({ project_id: projectId, kind, name, content, steps }, now) => { saveProject(projectId, { knowledge: [{ kind, name, content, steps: steps ?? now.steps }] }); },
  },
  delete_task: {
    help: 'delete task_id with its results, messages and attachments. Goes only with other deletions',
    fields: ['task_id'],
    required: ['task_id'],
    alone: 'type',
    describe: (input) => ({ label: `Delete ${quote(getTask(input.task_id).title)}`, before: null, after: null }),
    guard: (input) => situation(getTask(input.task_id)),
    apply: (input) => { deleteTask(input.task_id); },
  },
  run_step: {
    help: 'let the agent of a step work on task_id; the only change of a proposal. step?: the column to move to first, default the current one. mode?: "run" (default) starts the step, "reply" sends message to the agent of the current column in its session, to ask or answer something. message?: what the user wants from this run, in their words, e.g. a limit or a correction. It is sent to the agent, and is needed for "reply"',
    fields: ['task_id', 'step', 'mode', 'message'],
    required: ['task_id'],
    alone: 'change',
    describe(input) {
      const task = getTask(input.task_id);
      const { mode = 'run', step = task.step } = input;
      const title = quote(task.title), name = STEP_NAMES[step], message = text(input.message);
      if (!STEPS.includes(step)) throw httpError(400, `Choose a step to run: ${STEPS.join(', ')}`);
      if (!['run', 'reply'].includes(mode)) throw httpError(400, 'The mode is run or reply');
      if (task.actions.stop) throw httpError(400, `The agent of ${title} is running now`);
      if (mode === 'reply') {
        if (step !== task.step) throw httpError(400, `A message can only go to the agent of the column the task is in: ${STEP_NAMES[task.step]}`);
        if (!task.actions.reply) throw httpError(400, `The ${name} step of ${title} has not run yet`);
        if (!message) throw httpError(400, 'This mode needs a message');
      }
      const label = mode === 'reply' ? `Send a message to the ${name} agent of ${title}`
        : step === task.step ? `Run ${name} of ${title}${task.steps.find((s) => s.step === step).run_count ? ' again' : ''}`
          : `${task.actions.returnTo.includes(step) ? 'Return' : 'Move'} ${title} to ${name} and run it`;
      return { label, before: null, after: { agent: agentFor(task, step).name, ...(message && { message }) } };
    },
    guard(input) {
      const task = getTask(input.task_id);
      const { works, is_preferred: isPreferred, created_at: createdAt, updated_at: updatedAt, ...agent } = agentFor(task, input.step ?? task.step); // the result of a check changes nothing
      return { ...situation(task), agent: fingerprint(agent) };
    },
    apply({ task_id: id, step, mode, message }, { step: current }) {
      const target = step ?? current;
      if (target !== current) {
        const { path } = getProject(getTask(id).project_id);
        if (!isDirectory(path)) throw httpError(400, `The project folder does not exist: ${path}`); // before the task moves
        moveTask(id, current, target);
      }
      (mode === 'reply' ? replyStep : runStep)(id, { step: target, content: message });
      return { task_id: id, step: target };
    },
  },
};
/** The applied document a change is about, or null */
function findKnowledge({ project_id: projectId, kind, name }) {
  const row = getProject(projectId).knowledge.find((d) => d.kind === kind && (kind !== 'skill' || d.name.toLowerCase() === text(name).toLowerCase()));
  return row ? { content: row.content, steps: row.steps } : null;
}
function moveTask(id, step, to, content) {
  if (getTask(id).actions.returnTo.includes(to)) returnStep(id, { step, to, content });
  else nextStep(id, { step, to });
}

/** What the agent has to send */
export const CHANGES_SCHEMA = {
  type: 'array', minItems: 1, maxItems: LIMIT,
  description: `Every change has a type and the fields of that type:\n${Object.entries(TYPES).map(([type, { help }]) => `- ${type}: ${help}`).join('\n')}`,
  items: {
    type: 'object', required: ['type'],
    properties: {
      type: { type: 'string', enum: Object.keys(TYPES) },
      task_id: { type: 'integer' }, project_id: { type: 'integer', description: 'Default: the open project' },
      title: { type: 'string' }, description: { type: 'string' }, content: { type: 'string' }, message: { type: 'string' },
      to: { type: 'string', enum: [...STEPS, 'done'] },
      step: { type: 'string', enum: STEPS }, mode: { type: 'string', enum: ['run', 'reply'] },
      name: { type: 'string' }, prompt: { type: 'string' }, rules: { type: 'string' }, skills: { type: 'string' },
      kind: { type: 'string', enum: [...Object.keys(PROJECT_DOCUMENTS), 'skill'] }, steps: { type: 'array', items: { type: 'string', enum: STEPS } },
    },
  },
};

/** The same types one by one, each with only its own fields: [{ name, description, inputSchema }] */
export const CHANGES = Object.entries(TYPES).map(([name, { help, fields, required }]) => ({
  name, description: help, inputSchema: { type: 'object', properties: pick(CHANGES_SCHEMA.items.properties, fields), required },
}));

/** Check the changes an agent sent and describe them for the user. Returns [{ type, label, before, after, project_id, task_id, input, guard }] */
export function prepare(changes, projectId) {
  if (!Array.isArray(changes) || !changes.length) throw httpError(400, 'Propose at least one change');
  if (changes.length > LIMIT) throw httpError(400, `Propose at most ${LIMIT} changes at once`);
  for (const { type, alone } of changes.map((c) => ({ type: c?.type, alone: Object.hasOwn(TYPES, c?.type) && TYPES[c.type].alone }))) {
    if (alone === 'change' && changes.length > 1) throw httpError(400, `${type} must be the only change of a proposal`);
    if (alone === 'type' && changes.some((c) => c?.type !== type)) throw httpError(400, `${type} needs its own proposal`);
  }
  return changes.map((change, i) => {
    try {
      return prepareOne(change ?? {}, projectId);
    } catch (e) {
      if (!e.status) throw e;
      throw httpError(e.status, `Change ${i + 1}: ${e.message}`);
    }
  });
}
function prepareOne({ type, ...input }, projectId) {
  if (!Object.hasOwn(TYPES, type)) throw httpError(400, `Unknown change: ${type}`);
  const { fields, describe, guard } = TYPES[type];
  const unknown = Object.keys(input).filter((k) => !fields.includes(k));
  if (unknown.length) throw httpError(400, `${type} has no field ${unknown.join(', ')}`);
  // The project of a task may be another one than the open one
  if (fields.includes('project_id')) input.project_id = getProject(input.project_id ?? projectId).id;
  if (fields.includes('task_id')) input.task_id = getTask(input.task_id).id; // a number, also when the agent sent a text
  const { label, ...values } = describe(input);
  const changedId = input.project_id ?? getTask(input.task_id).project_id;
  const where = changedId === projectId ? '' : ` in the project ${quote(getProject(changedId).name)}`;
  return { type, label: label + where, ...values, project_id: changedId, task_id: input.task_id, input, guard: guard(input) };
}

const attempt = (action) => {
  try {
    return action();
  } catch (e) {
    if (!e.status) console.error(e);
    return { ok: false, error: e.message };
  }
};
/**
 * Apply the selected changes in order and store a result in each: { ok: true, … } or { ok: false, error }.
 * All are compared with the board first, because one change may touch the task of the next one.
 */
export function applyChanges(changes, indexes) {
  const selected = changes.filter((_, i) => indexes.includes(i));
  for (const c of selected) c.result = attempt(() => (JSON.stringify(TYPES[c.type].guard(c.input)) === JSON.stringify(c.guard) ? null : { ok: false, error: CHANGED }));
  for (const c of selected) c.result ??= attempt(() => ({ ok: true, ...TYPES[c.type].apply(c.input, TYPES[c.type].guard(c.input)) }));
}
