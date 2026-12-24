// Everything the assistant can do, as one REST API for tools outside the app. It has the same queries and changes as the assistant.
import { httpError } from './db.js';
import { proposeFromOutside } from './assistant.js';
import { QUERIES, callTool } from './assistant-tools.js';
import { CHANGES } from './proposals.js';
import { getProject } from './settings.js';
import { getTask } from './tasks.js';

const USAGE = 'POST { "action": name, "input": fields of its input_schema, "project_id": the open project } to this address. '
  + 'A query answers at once. A change only becomes a proposal, which the user applies or dismisses in the Assistant panel of the project; GET /api/assistant/chats/:chat_id shows its state. '
  + 'Queries give dates in the time of the server, with its offset from UTC.';

const ACTIONS = new Map([
  ...QUERIES.map((action) => [action.name, { ...action, kind: 'query' }]),
  ...CHANGES.map((action) => [action.name, { ...action, kind: 'change' }]),
]);

export const listActions = () => ({
  usage: USAGE,
  actions: [...ACTIONS.values()].map(({ name, kind, description, inputSchema }) => ({ name, kind, description, input_schema: inputSchema })),
});

const IS_TYPE = {
  integer: Number.isInteger,
  string: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  array: Array.isArray,
};
/** The CLIs check what the assistant sends against the schema. Nobody does that for a tool outside. */
function checkInput({ name, inputSchema: { properties, required } }, input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw httpError(400, 'The input must be an object');
  const missing = required.filter((field) => input[field] === undefined);
  if (missing.length) throw httpError(400, `${name} needs ${missing.join(', ')}`);
  for (const [field, value] of Object.entries(input)) {
    if (!Object.hasOwn(properties, field)) throw httpError(400, `${name} has no field ${field}`);
    const { type, enum: values } = properties[field];
    if (!IS_TYPE[type](value)) throw httpError(400, `${field} must be of the type ${type}`);
    if (values && !values.includes(value)) throw httpError(400, `${field} must be one of: ${values.join(', ')}`);
  }
}

/** Returns the answer of a query, or { proposal_id, chat_id, state, note } for a change */
export function callAction({ action: name, project_id: openProject, input = {} }) {
  if (!name) throw httpError(400, 'Give the name of an action');
  const action = ACTIONS.get(name);
  if (!action) throw httpError(404, `Unknown action: ${name}`);
  checkInput(action, input);
  if (openProject !== undefined && !Number.isInteger(openProject)) throw httpError(400, 'project_id must be of the type integer');
  const context = {
    /** Only read when an action needs it, because many do not */
    get projectId() {
      const id = openProject ?? input.project_id ?? (input.task_id && getTask(input.task_id).project_id);
      if (id === undefined) throw httpError(400, `${name} needs a project_id`);
      return getProject(id).id;
    },
  };
  return action.kind === 'query' ? callTool(name, input, context) : proposeFromOutside(context.projectId, { ...input, type: name });
}
