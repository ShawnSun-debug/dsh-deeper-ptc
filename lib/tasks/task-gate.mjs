// The confirmation gate: a card the user has not confirmed authorizes no work.
//
// A missing draft is not permission (2.9.1). A model can otherwise ignore both reminders and start a
// shell before its first filing, including right after a previous task closed. So a call that changes
// files, runs commands, delegates, starts deep sleep or closes the task with verdicts is refused while
// the card reads pending, done or dropped, and while it reads was-confirmed (the user wrote after
// confirming and their message may carry new requirements). Reading, searching, asking and filing the
// card stay open.
//
// A lasting hold answers first (lib/tasks/execution-control.mjs): while it lasts, its own message says
// how to resume, so this gate steps aside and the hold gate decides.

import { isMutating } from '../interaction/mutating.mjs';
import { activeMessages, taskStatus } from './task-state.mjs';
import { taskRuntime } from './task-tool.mjs';

export const UNAVAILABLE = 'Task state unavailable. Read the task card before proceeding.';
export const PENDING = 'The task card is not confirmed. Nothing that changes files, runs commands, delegates work, starts deep sleep or closes the task may run until the user confirms it: finish asking (task action=ask), file the items (task action=file) and post the card (task action=propose). A closed task authorizes nothing either: file and propose the next card. Reading and searching are fine.';
export const WAS_CONFIRMED = 'The user wrote after the task card was confirmed, so it needs confirming again before work goes on. If their message adds or changes anything, file it and propose the card; if it changes nothing, post task action=keep. Reading and searching are fine.';

// lib/interaction/mutating.mjs predates the worktree tools, and the task tool's own writes are not
// files at all: sending a card to a child, starting deep sleep, and closing the task with verdicts.
const ALSO_WORK = new Set(['enter_worktree', 'exit_worktree']);
const TASK_WRITES = new Set(['assign', 'sleep']);

/** Whether a call pushes work forward, from the confirmation gate's point of view. */
export function refusesWork(name, args) {
  if (name === 'task') return TASK_WRITES.has(args?.action)
    || (args?.action === 'complete' && Array.isArray(args.verdicts) && args.verdicts.length > 0);
  return isMutating(name, args) || ALSO_WORK.has(name);
}

const quietly = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

/** Why this state authorizes no work now, or undefined when it does. A hold is the hold gate's. */
export function refusalFor(state) {
  if (state === undefined || state === null) return UNAVAILABLE;
  if (state.hold) return undefined;
  const status = taskStatus(state);
  // A user message that was never filed is work waiting to be authorized: only a card answer on its
  // own leaves the conversation free to talk.
  if (status === 'pending' || status === 'dropped' || status === 'done'
    || (status === 'none' && activeMessages(state).some(message => !message.card))) return PENDING;
  if (status === 'was-confirmed') return WAS_CONFIRMED;
  return undefined;
}

/**
 * Refuse calls that push work forward while the card is not confirmed.
 * @param options - `{ applies(session), enabled(), tasks }`: which conversations are covered, the
 *   settings switch, and the task runtime (test seam).
 */
export function installConfirmGate(ctx, { applies, enabled = () => true, tasks = taskRuntime } = {}) {
  return ctx.on('tools/pre-execute', (exec, next) => {
    const session = exec.agent?.session;
    if (!session || !quietly(() => enabled(), true) || !refusesWork(exec.name, exec.arguments) || !quietly(() => applies(session), false)) return next();
    const reason = refusalFor(quietly(() => tasks.api?.read(session), undefined));
    return reason === undefined ? next() : { kind: 'deny', reason };
  });
}
