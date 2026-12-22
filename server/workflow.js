// The only place that decides what a task may do next. The API and any future automation go through it.

export const STEPS = ['plan', 'coding', 'review', 'test'];
export const COLUMNS = [...STEPS, 'done'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };
/** Steps that end with a pass or fail verdict */
export const hasVerdict = (step) => step === 'review' || step === 'test';

/**
 * Allowed actions for a task in the column `step`. `row` is the state of that step (absent for Done).
 * A step that ended in an error, was stopped or needs input locks the task until a run succeeds.
 */
export function actionsFor(step, row) {
  const actions = { run: false, reply: false, stop: false, next: null, returnTo: [] };
  const earlier = COLUMNS.slice(0, COLUMNS.indexOf(step));
  if (step === 'done') return { ...actions, returnTo: earlier };
  switch (row.state) {
    case 'running':
      return { ...actions, stop: true };
    case 'waiting':
      return { ...actions, run: true, reply: true };
    case 'idle':
      return { ...actions, run: true, returnTo: earlier };
    case 'done': {
      const passed = !row.stale && (!hasVerdict(step) || row.verdict === 'pass');
      return { ...actions, run: true, returnTo: earlier, next: passed ? COLUMNS[COLUMNS.indexOf(step) + 1] : null };
    }
    default: // error, stopped
      return { ...actions, run: true };
  }
}
