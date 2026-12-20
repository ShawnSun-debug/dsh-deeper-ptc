// Dynamic per-turn phase state delivered as a runtime context part (`registerPart`).
//
// Moving volatile phase state out of `systemPrompt.section` keeps the system prompt cache-stable
// while still surfacing a concise, fail-closed next-step/stop directive on every request.
import { registerPart } from '../context/context-parts.mjs';
import { PART_ORDERS } from '../context/prompt-orders.mjs';
import { isSubagentSession } from '../core/session-kind.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { awaitingUser } from '../interaction/ledger.mjs';
import { taskStatus } from '../tasks/task-state.mjs';
import { taskRuntime } from '../tasks/task-tool.mjs';
import { planStatus } from './plan-state.mjs';

export const PHASE_STATE_PART_NAME = 'deeper-ptc:phase-state';
export const PHASE_STATE_PART_ORDER = PART_ORDERS[PHASE_STATE_PART_NAME];
export const PHASE_STATE_BUDGET = 220;

export const PHASE_STATE_TEXTS = Object.freeze({
  waiting: 'phase=waiting：有卡片等待用户回答。停止调用任何工具，简短说明并结束本轮等待 [Card answer]，不得推进、重发或猜测。',
  hold: 'phase=hold：用户已暂停执行。禁止推进任务、写文件、跑命令、委派或续跑；等待用户明确恢复。仅在用户要求时回答或只读查看。',
  confirmed: 'phase=confirmed：任务卡已确认。在已确认范围内推进；范围变化/阻塞走 task action=adjust，进展与验收记 task action=progress；停服/重启宿主前须 task action=propose。',
  'plan-pending': 'phase=plan-pending：计划审批卡等待用户回答。停止调用任何工具，简短说明并等待点击批准/修改，不得起草确认或执行命令。',
  'plan-approved': 'phase=plan-approved：计划已获批，任务卡未确认。下一步 task action=file 落卡并 task action=propose 请求确认；此前禁写文件或运行 shell/run_code 副作用。',
  'plan-needed': 'phase=plan-needed：改动前先用 ui_card(kind:"question"，标题以「计划审批」开头)提交计划(Context+Verification)并停下等待；此前仅可只读查证或纯问答，禁 shell/写文件。',
  unconfirmed: 'phase=unconfirmed：无已确认任务卡。工作请求首动作须为 task(ask|file|propose)；此前仅可只读查证、提问卡或纯问答，禁 shell/写文件/副作用。',
});

/**
 * Resolve the current phase state from waiting card, task hold/status, and plan gate state.
 * Priority (fail-closed): waiting > hold > confirmed > plan-* > unconfirmed.
 */
export function resolvePhaseState(
  session,
  { tasks = taskRuntime, awaiting = awaitingUser, plans = planStatus, planGateEnabled = true } = {},
) {
  if (!session) return 'unconfirmed';
  let awaitingFailed = false;
  try {
    if (typeof awaiting === 'function' && awaiting(session) === true) return 'waiting';
  } catch {
    awaitingFailed = true;
  }

  const api = tasks?.api;
  if (!api || typeof api.read !== 'function') return 'unconfirmed';
  try {
    const state = api.read(session);
    if (!state || typeof state !== 'object') return 'unconfirmed';
    if (state.hold) return 'hold';
    if (awaitingFailed) return 'unconfirmed';
    if (taskStatus(state) === 'confirmed') return 'confirmed';
  } catch {
    return 'unconfirmed';
  }

  if (planGateEnabled) {
    if (typeof plans !== 'function') return 'plan-needed';
    let status;
    try {
      status = plans(session)?.status;
    } catch {
      return 'plan-needed';
    }
    if (status === 'pending') return 'plan-pending';
    if (status === 'approved') return 'plan-approved';
    if (status === 'off') return 'unconfirmed';
    return 'plan-needed';
  }

  return 'unconfirmed';
}

/** Return the concise phase directive for a resolved state, failing closed to `unconfirmed`. */
export function renderPhaseState(state) {
  return Object.hasOwn(PHASE_STATE_TEXTS, state)
    ? PHASE_STATE_TEXTS[state]
    : PHASE_STATE_TEXTS.unconfirmed;
}

/** Resolve and render the phase state directive for one session. */
export function phaseStateText(session, opts) {
  return renderPhaseState(resolvePhaseState(session, opts));
}

/**
 * Register the dynamic phase state runtime part for Deeper PTC main sessions only.
 * Both `enabled` and `planGate` fail closed (treat throws as `true`).
 */
export function installPhaseStatePart(ctx, { enabled = () => true, planGate = () => true, tasks, awaiting, plans } = {}) {
  return registerPart(ctx, {
    name: PHASE_STATE_PART_NAME,
    title: 'Current phase',
    order: PHASE_STATE_PART_ORDER,
    required: true,
    interpolate: false,
    text: ({ agent } = {}) => {
      let isEnabled = true;
      try {
        isEnabled = enabled() !== false;
      } catch {
        isEnabled = true;
      }
      if (!isEnabled) return '';
      const session = agent?.session;
      if (!session || !isDeepPtcSession(ctx, session) || isSubagentSession(session)) return '';
      let planGateEnabled = true;
      try {
        planGateEnabled = planGate() !== false;
      } catch {
        planGateEnabled = true;
      }
      return phaseStateText(session, { tasks, awaiting, plans, planGateEnabled });
    },
  });
}
