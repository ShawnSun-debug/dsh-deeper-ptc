// Lightweight runtime gate enforcing "plan approval before task card proposal".
// Intercepts only `task(action=propose)` so read-only investigation and plan submission stay open.
import { formatDenial } from '../tasks/task-denials.mjs';
import { PLAN_TITLE, planStatus } from './plan-state.mjs';

export const PLAN_DENIAL_CODE = 'PLAN_UNAPPROVED';

const KNOWN_STATUSES = new Set(['none', 'pending', 'rejected', 'unknown']);
const SUBMIT_PLAN_CALL = `ui_card kind='question' title='${PLAN_TITLE}' options 批准/修改`;

const quietly = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

function blockedToolLabel(exec) {
  if (exec?.name === 'task' && exec?.arguments?.action === 'propose') return 'task(action=propose)';
  if (typeof exec?.name === 'string' && exec.name) {
    return typeof exec.arguments?.action === 'string' && exec.arguments.action
      ? `${exec.name}(action=${exec.arguments.action})`
      : exec.name;
  }
  return 'task(action=propose)';
}

/**
 * Return a structured denial message when `plan` does not authorize proposing a task card,
 * or `undefined` when allowed (`approved` or `off`).
 */
export function planRefusal(plan, exec) {
  const raw = plan?.status;
  if (raw === 'approved' || raw === 'off') return undefined;
  const status = KNOWN_STATUSES.has(raw) ? raw : 'unknown';
  const nextAllowed = status === 'pending'
    ? "wait for the user's answer on the plan card; no tool calls"
    : SUBMIT_PLAN_CALL;
  const note = status === 'unknown'
    ? 'plan state unreadable; fail closed'
    : status === 'pending'
      ? "plan approval card is awaiting the user's answer; stop and wait"
      : status === 'rejected'
        ? 'plan was not approved; revise and re-submit the plan approval card before proposing a task card'
        : 'submit a plan approval card first (plan approval -> task card confirmation -> work)';
  return formatDenial({
    code: PLAN_DENIAL_CODE,
    phase: `plan-${status}`,
    blockedTool: blockedToolLabel(exec),
    nextAllowed,
    note,
  });
}

/**
 * Refuse `task(action=propose)` until the current plan card is approved (or plan cards are off).
 * @param ctx - plugin context emitting `tools/pre-execute`.
 * @param options - `{ enabled, applies, plans }`: settings switch, session scope predicate, and status reader.
 */
export function installPlanRuntimeGate(ctx, { enabled = () => true, applies, plans = planStatus, tracker } = {}) {
  return ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name !== 'task' || exec.arguments?.action !== 'propose') return next();
    const session = exec.agent?.session;
    if (!session || !quietly(() => enabled(), true)) return next();
    if (!quietly(() => applies(session), false)) return next();
    const plan = quietly(() => plans(session), { status: 'unknown' });
    const reason = planRefusal(plan, exec);
    if (reason === undefined) return next();
    const escalation = tracker ? quietly(() => tracker.note(session, PLAN_DENIAL_CODE, ''), '') : '';
    return { kind: 'deny', reason: escalation ? `${reason}\n${escalation}` : reason };
  });
}
