// Task tool action policy: which actions exist, and which a subagent or open draft allows.
import { currentVersion, taskStatus } from './task-state.mjs';
import { ask, file, propose, keep, adjust, progress, complete, pause, resume, read, source, assign, report } from './task-actions.mjs';

// One table drives the tool schema, the per-session restrictions and the action dispatch.
const TASK_ACTIONS = {
  ask: { forSubagent: false, whileDraftLocked: true, run: ({ api, exec, session, args }) => ask(api, exec, session, args) },
  file: { forSubagent: false, whileDraftLocked: true, run: ({ api, session, state, args }) => file(api, session, state, args) },
  propose: { forSubagent: false, whileDraftLocked: false, run: ({ api, exec, session, state, args }) => propose(api, exec, session, state, args) },
  keep: { forSubagent: false, run: ({ api, exec, session, state, args }) => keep(api, exec, session, state, args) },
  adjust: { forSubagent: false, run: ({ api, exec, session, state, args }) => adjust(api, exec, session, state, args) },
  progress: { forSubagent: true, confirmed: true, run: ({ api, session, state, args }) => progress(api, session, state, args) },
  read: { forSubagent: true, whileDraftLocked: true, run: ({ state, session, runtime }) => read(state, session, runtime) },
  source: { forSubagent: true, whileDraftLocked: true, run: ({ state, session, args }) => source(state, session, args) },
  complete: { forSubagent: true, confirmed: true, run: ({ api, exec, session, state, args }) => complete(api, exec, session, state, args) },
  assign: { forSubagent: true, run: ({ api, exec, args }) => assign(api, exec, args) },
  report: { forSubagent: true, run: ({ api, exec, args }) => report(api, exec, args) },
  sleep: { forSubagent: false, run: ({ runtime, exec, state, args }) => {
    if (runtime.sleep === undefined) throw new Error('Deep sleep mode is turned off in settings.');
    if (taskStatus(state) !== 'confirmed') throw new Error('Deep sleep starts from a confirmed task card: propose it and wait for the user to confirm first.');
    return runtime.sleep.confirm(exec, { ...args, version: currentVersion(state) });
  } },
  pause: { forSubagent: true, whileDraftLocked: true, run: ({ api, session, state, args }) => pause(api, session, state, args) },
  resume: { forSubagent: true, run: ({ api, session, state, runtime }) => resume(api, session, state, runtime) },
};
const TASK_ACTION_NAMES = Object.keys(TASK_ACTIONS);

export { TASK_ACTIONS, TASK_ACTION_NAMES };
