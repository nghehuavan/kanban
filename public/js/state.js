// What the page knows. Settings lists are reloaded from the server after each change.
import { api } from './ui.js';

export const STEPS = ['plan', 'coding', 'review', 'test'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };

export const S = { groups: [], skills: [], brains: [], projects: [], projectId: null, tasks: new Map(), home: '' };
const URLS = { groups: '/api/skill-groups', skills: '/api/skills', brains: '/api/brains', projects: '/api/projects' };

export async function reload(...keys) {
  const lists = await Promise.all(keys.map((k) => api('GET', URLS[k])));
  keys.forEach((k, i) => { S[k] = lists[i]; });
}
export const reloadAll = () => reload(...Object.keys(URLS));
export const currentProject = () => S.projects.find((p) => p.id === S.projectId);
/** Steps of a project whose settings { brain_id, skill_ids } pass the test */
export const stepsWith = (project, test) => STEPS.filter((s) => test(project.steps[s]));
export const byId = (list, id) => list.find((x) => x.id === id);
