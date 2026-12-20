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
import { CARD_ASK, REFUSED, UNCONFIRMED_TOOL_POLICY, isAllowedUnconfirmed, toolNamesOf, unconfirmedAccess } from '../interaction/unconfirmed-policy.mjs';
import { RUN_CODE_BOUNDARY } from '../interaction/run-code-boundary.mjs';
import { activeMessages, taskStatus } from './task-state.mjs';
import { taskRuntime } from './task-tool.mjs';
import { runCodeLintRefusal, unconfirmedProgramIssue } from './run-code-lint.mjs';

export { CARD_ASK, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, isAllowedUnconfirmed, toolNamesOf, unconfirmedAccess }
  from '../interaction/unconfirmed-policy.mjs';

const TASK_ASK = ['ask', 'file', 'propose'].filter(action => unconfirmedAccess('task', { action }) === CARD_ASK)
  .map(action => `task(action=${action})`);
const BOARD_OPEN = Object.entries(UNCONFIRMED_TOOL_POLICY.board)
  .filter(([action, cls]) => action !== 'default' && cls !== REFUSED).map(([action]) => action).join('|');
const NEXT_ALLOWED = [...TASK_ASK, 'task(action=read)', 'ui_card', `board(${BOARD_OPEN})`].join(' | ');

import { formatDenial } from './task-denials.mjs';
export { formatDenial } from './task-denials.mjs';

export const UNAVAILABLE = formatDenial({
  code: 'TASK_UNCONFIRMED',
  phase: 'unavailable',
  blockedTool: '(unspecified)',
  nextAllowed: 'task(action=read)',
  note: 'task state unavailable; read the task card before proceeding',
});
export const PENDING = formatDenial({
  code: 'TASK_UNCONFIRMED',
  phase: 'pending',
  blockedTool: '(unspecified)',
  nextAllowed: NEXT_ALLOWED,
  note: 'plan approval and typed yes are not card confirmation',
});
// Legacy text kept for older snapshots: new folds never produce a was-confirmed state.
export const WAS_CONFIRMED = formatDenial({
  code: 'TASK_UNCONFIRMED',
  phase: 'was-confirmed',
  blockedTool: '(unspecified)',
  nextAllowed: [...TASK_ASK, 'task(action=keep)', 'ui_card', `board(${BOARD_OPEN})`].join(' | '),
  note: 'user wrote after confirmation; file changes and propose, or task(action=keep) if unchanged',
});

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
export function refusalFor(state, exec) {
  const toolName = typeof exec?.name === 'string' && exec.name ? exec.name : undefined;
  if (state === undefined || state === null) {
    return toolName === undefined ? UNAVAILABLE : formatDenial({
      code: 'TASK_UNCONFIRMED',
      phase: 'unavailable',
      blockedTool: toolName,
      nextAllowed: 'task(action=read)',
      note: 'task state unavailable; read the task card before proceeding',
    });
  }
  if (state.hold) return undefined;
  const status = taskStatus(state);
  // A user message that was never filed is work waiting to be authorized: only a card answer on its
  // own leaves the conversation free to talk.
  if (status === 'pending' || status === 'dropped' || status === 'done'
    || (status === 'none' && activeMessages(state).some(message => !message.card))) {
    return toolName === undefined ? PENDING : formatDenial({
      code: 'TASK_UNCONFIRMED',
      phase: status,
      blockedTool: toolName,
      nextAllowed: NEXT_ALLOWED,
      note: (status === 'done' || status === 'dropped'
        ? 'closed task authorizes nothing; file and propose the next card (plan approval and typed yes are not card confirmation)'
        : 'plan approval and typed yes are not card confirmation') + ' ' + RUN_CODE_BOUNDARY,
    });
  }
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
    const allowed = isAllowedUnconfirmed(exec.name, exec.arguments);
    if (allowed && exec.name !== 'run_code') return next();
    if (!quietly(() => applies(session), false)) return next();
    const state = quietly(() => tasks.api?.read(session), undefined);
    if (allowed) {
      if (refusalFor(state) !== PENDING) return next();
      const code = exec.arguments?.code;
      const issue = typeof code === 'string' ? quietly(() => unconfirmedProgramIssue(code), undefined) : undefined;
      if (issue === undefined) return next();
      return { kind: 'deny', reason: formatDenial({
        code: 'TASK_UNCONFIRMED',
        phase: quietly(() => taskStatus(state), 'pending'),
        blockedTool: 'run_code',
        nextAllowed: NEXT_ALLOWED,
        note: runCodeLintRefusal(issue),
      }) };
    }
    const reason = refusalFor(state, exec);
    return reason === undefined ? next() : { kind: 'deny', reason };
  });
}
