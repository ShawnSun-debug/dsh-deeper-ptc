// The confirmation gate: a card the user has not confirmed authorizes no work.
//
// While the task card is not confirmed, only the calls in the whitelist (lib/interaction/unconfirmed-policy.mjs:
// UNCONFIRMED_TOOL_POLICY) may run: read-only tools, ui_card and the task tool's own filing and reading
// actions. Everything else is refused by default, including every tool or action the table does not
// know. The gate is closed while the card reads pending, done or dropped and while a work message
// was never filed. A user message after confirmation does not demote the card. Reading, searching,
// asking and filing the card stay open.
//
// A lasting hold answers first (lib/tasks/execution-control.mjs): while it lasts, its own message says
// how to resume, so this gate steps aside and the hold gate decides.

import { isMutating } from '../interaction/mutating.mjs';
import { CARD_ASK, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, isAllowedUnconfirmed, toolNamesOf, unconfirmedAccess } from '../interaction/unconfirmed-policy.mjs';
import { activeMessages, taskStatus } from './task-state.mjs';
import { taskRuntime } from './task-tool.mjs';

export { CARD_ASK, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, isAllowedUnconfirmed, toolNamesOf, unconfirmedAccess }
  from '../interaction/unconfirmed-policy.mjs';

const READ_EXAMPLES = toolNamesOf(READ_ONLY).slice(0, 3).join(', ');
const TASK_ASK = ['ask', 'file', 'propose'].filter(action => unconfirmedAccess('task', { action }) === CARD_ASK)
  .map(action => `task action=${action}`).join(', ');
const BOARD_OPEN = Object.entries(UNCONFIRMED_TOOL_POLICY.board)
  .filter(([action, cls]) => action !== 'default' && cls !== REFUSED).map(([action]) => action).join(', ');
const OPEN = `Only read-only tools (${READ_EXAMPLES}), asking or filing the card (ui_card, ${TASK_ASK}) and the board's ${BOARD_OPEN} actions are available`;

export const UNAVAILABLE = 'Task state unavailable. Read the task card before proceeding.';
export const PENDING = `The task card is not confirmed. ${OPEN} until the user confirms it. Nothing that changes files, runs commands, delegates work, starts deep sleep or closes the task may run; pwsh is unavailable at this stage, even for read-only commands. Finish asking (task action=ask), file the items (task action=file) and post the card (task action=propose). A closed task authorizes nothing either: file and propose the next card. A plan approval, an ordinary typed yes or a tool not being refused is not confirmation. Do not retry a refused call through another tool, action, shell, parameter or run_code's Node APIs. If you already bypassed the card, stop and tell the user.`;
// Legacy text kept for older snapshots: new folds never produce a was-confirmed state.
export const WAS_CONFIRMED = `The user wrote after the task card was confirmed, so it needs confirming again before work goes on. ${OPEN} until it is confirmed again; pwsh is unavailable at this stage, even for read-only commands. If their message adds or changes anything, file it and propose the card; if it changes nothing, post task action=keep.`;

// lib/interaction/mutating.mjs predates the worktree tools, and the task tool's own writes are not
// files at all: sending a card to a child, starting deep sleep, and closing the task with verdicts.
// This is the hold gate's older work set, kept as it was so its allowed and refused calls do not move.
const ALSO_WORK = new Set(['enter_worktree', 'exit_worktree']);
const TASK_WRITES = new Set(['assign', 'sleep']);

/** Whether a call pushes work forward for the hold gate (lib/tasks/execution-control.mjs). */
export function pushesWork(name, args) {
  if (name === 'task') return TASK_WRITES.has(args?.action)
    || (args?.action === 'complete' && Array.isArray(args.verdicts) && args.verdicts.length > 0);
  return isMutating(name, args) || ALSO_WORK.has(name);
}

/** Whether the confirmation gate refuses a call: everything the whitelist does not allow. */
export function refusesWork(name, args) {
  return !isAllowedUnconfirmed(name, args);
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
  return undefined;
}

/**
 * Refuse calls the whitelist does not allow while the card is not confirmed.
 * @param options - `{ applies(session), enabled(), tasks }`: which conversations are covered, the
 *   settings switch, and the task runtime (test seam).
 */
export function installConfirmGate(ctx, { applies, enabled = () => true, tasks = taskRuntime } = {}) {
  return ctx.on('tools/pre-execute', (exec, next) => {
    const session = exec.agent?.session;
    if (!session || !quietly(() => enabled(), true)) return next();
    if (isAllowedUnconfirmed(exec.name, exec.arguments)) return next();
    if (!quietly(() => applies(session), false)) return next();
    const reason = refusalFor(quietly(() => tasks.api?.read(session), undefined));
    return reason === undefined ? next() : { kind: 'deny', reason };
  });
}
