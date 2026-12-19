// Plan approval state derived from the interaction ledger and the task card.
// Pure derivation helpers plus a runtime reader with fail-closed semantics.
import { ANSWERED, isWaiting, latestVersions } from '../interaction/ledger-state.mjs';
import { ledgerRuntime } from '../interaction/ledger.mjs';
import { taskRuntime } from '../tasks/task-tool.mjs';

export const PLAN_TITLE = '计划审批';
export const PLAN_TITLE_PATTERN = /^\s*(计划审批|plan approval)/iu;

const APPROVE_PATTERN = /(批准|同意|approve|yes)/iu;
const REJECT_PATTERN = /(修改|拒绝|取消|reject|revise|change|\bno\b)/iu;

/** Whether a ledger card version is a plan approval question card. */
export function isPlanCard(version) {
  return version?.kind === 'question'
    && typeof version.title === 'string'
    && PLAN_TITLE_PATTERN.test(version.title);
}

/**
 * Classify a settled plan card's first question answer.
 * Free text or anything ambiguous fails closed as `'rejected'`.
 */
export function planDecision(version) {
  const firstQ = version?.questions?.[0];
  const value = firstQ && version?.result?.answers ? version.result.answers[firstQ.id] : undefined;
  if (typeof value !== 'string' || !Array.isArray(firstQ?.options)) return 'rejected';
  const option = firstQ.options.find(item => item?.value === value);
  if (!option) return 'rejected';
  const text = `${option.label ?? ''} ${option.value ?? ''}`;
  return APPROVE_PATTERN.test(text) && !REJECT_PATTERN.test(text) ? 'approved' : 'rejected';
}

/** Derive the current plan status relative to the last closed task event. */
export function derivePlan(ledgerState, taskState) {
  const since = taskState?.closed?.seq ?? -1;
  if (!ledgerState || !Array.isArray(ledgerState.versions)) return { status: 'none' };
  let candidate;
  for (const version of latestVersions(ledgerState).values()) {
    if (!isPlanCard(version)) continue;
    if (!((version.posted ?? 0) > since)) continue;
    if (!candidate || version.rev > candidate.rev) candidate = version;
  }
  if (!candidate) return { status: 'none' };
  if (isWaiting(candidate)) return { status: 'pending', card: candidate.id };
  if (candidate.phase === ANSWERED) return { status: planDecision(candidate), card: candidate.id };
  return { status: 'none', card: candidate.id };
}

/**
 * Read the current plan status for a session.
 * Returns `{ status: 'off' }` when the ledger store is absent or question cards are disabled,
 * and `{ status: 'unknown' }` if reading state throws.
 */
export function planStatus(session, { ledger = ledgerRuntime, tasks = taskRuntime } = {}) {
  const store = ledger?.store;
  if (!store) return { status: 'off' };
  try {
    if (store.enabled?.('question') === false) return { status: 'off' };
    return derivePlan(store.read(session), tasks?.api?.read(session));
  } catch {
    return { status: 'unknown' };
  }
}
