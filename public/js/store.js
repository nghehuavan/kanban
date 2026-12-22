// What the page knows, and the requests for what a task can do. The server decides which actions are available.
import { api, askConfirm } from './ui.js';

export const STEPS = ['plan', 'coding', 'review', 'test'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };

export const S = { groups: [], skills: [], agents: [], projects: [], projectId: null, tasks: new Map(), home: '', stepRules: {}, dev: false };
const URLS = { groups: '/api/skill-groups', skills: '/api/skills', agents: '/api/agents', projects: '/api/projects' };

export async function reload(...keys) {
  const lists = await Promise.all(keys.map((k) => api('GET', URLS[k])));
  keys.forEach((k, i) => { S[k] = lists[i]; });
}
export const reloadAll = () => reload(...Object.keys(URLS));
export const currentProject = () => S.projects.find((p) => p.id === S.projectId);
/** Steps of a project whose settings { agent_id, prompt, rules, skill_ids } pass the test */
export const stepsWith = (project, test) => STEPS.filter((s) => test(project.steps[s]));
export const byId = (list, id) => list.find((x) => x.id === id);

// ---- Task states and actions ----
/** How the current state of a step is shown */
export function stateOf(row) {
  if (row.state === 'done') {
    if (row.stale) return { key: 'stale', icon: 'restart', label: 'Outdated, run again' };
    if (row.verdict === 'fail') return { key: 'fail', icon: 'warning', label: 'Failed' };
    return { key: 'done', icon: 'check', label: row.verdict === 'pass' ? 'Passed' : 'Finished' };
  }
  return {
    idle: { key: 'idle', icon: null, label: 'Not started' },
    running: { key: 'running', icon: 'loading', label: 'Running' },
    waiting: { key: 'waiting', icon: 'question', label: 'Needs input' },
    error: { key: 'error', icon: 'warning', label: 'Error' },
    stopped: { key: 'stopped', icon: 'stop', label: 'Stopped' },
  }[row.state];
}

const post = (task, action, body = {}) => api('POST', `/api/tasks/${task.id}/${action}`, { step: task.step, ...body });
/** Resolves to undefined when the user cancels */
export async function run(task, body) {
  const other = [...S.tasks.values()].find((t) => t.id !== task.id && t.project_id === task.project_id && t.state === 'running');
  if (other && !await askConfirm(`"${other.title}" is also running in this project folder. Two agents may change the same files. Run anyway?`, 'Run anyway')) return undefined;
  return post(task, 'run', body);
}
export const reply = (task, body) => post(task, 'reply', body);
export const stop = (task) => post(task, 'stop');
export const next = (task) => post(task, 'next');
export const sendBack = (task, to, body) => post(task, 'return', { to, ...body });

export const runLabel = (task) => (task.state === 'idle' ? `Run ${STEP_NAMES[task.step]}` : 'Run again');
export const nextLabel = (task) => `Move to ${STEP_NAMES[task.actions.next]}`;
/** Where a task normally goes back to */
export const defaultReturn = (task) => (task.actions.returnTo.includes('coding') ? 'coding' : task.actions.returnTo.at(-1));

/** The one action worth showing on a card, or null */
export function mainAction(task) {
  const { actions } = task;
  if (actions.stop) return { label: 'Stop', icon: 'stop', cls: 'is-danger is-outlined', go: () => stop(task) };
  if (actions.reply) return null; // answered in the task panel
  if (actions.next) return { label: nextLabel(task), icon: 'next', cls: 'is-link', go: () => next(task) };
  if (task.state === 'done' && task.verdict === 'fail' && !task.stale) return { label: `Return to ${STEP_NAMES[defaultReturn(task)]}`, icon: 'back', cls: 'is-warning is-outlined', go: () => sendBack(task, defaultReturn(task)) };
  if (actions.run) return { label: runLabel(task), icon: 'play', cls: '', go: () => run(task) };
  return null;
}
