// The phase rules: what the model may do before the user confirms the task card.
//
// Registered apart from the plan gate, so turning that switch off keeps this task-card rule. Tool
// classes come from the confirmation gate's permission table: prompt and runtime read one table.
import { gated } from '../core/gate.mjs';
import { isSubagentSession } from '../core/session-kind.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { awaitingUser } from '../interaction/ledger.mjs';
import { CARD_ASK, PRE_CARD, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';
import { SHELL_TOOL_NAMES } from '../interaction/shell-names.mjs';
import { taskStatus } from '../tasks/task-state.mjs';
import { taskRuntime } from '../tasks/task-tool.mjs';

export const PHASE_SECTION_NAME = 'deeper-ptc:phase-rules';
export const PHASE_SECTION_ORDER = promptOrder(PHASE_SECTION_NAME);

const SHELL_TOOLS = toolNamesOf(REFUSED).filter(name => SHELL_TOOL_NAMES.includes(name));
const names = list => list.join(', ');
const actionsOf = (tool, cls) => Object.entries(UNCONFIRMED_TOOL_POLICY[tool])
  .filter(([key, value]) => key !== 'default' && value === cls).map(([key]) => key);
const actions = (tool, cls) => names(actionsOf(tool, cls));
const readOnlyTools = toolNamesOf(READ_ONLY).filter(name => name !== 'run_code');

export const PHASE_ORDER_TEXT = '顺序固定：**计划批准 → 任务卡确认 → 动手**。改状态工作先获批计划再提任务卡确认；计划阶段可先起草，草稿不算授权，两道都过才动手。';

export const PHASE_RULES = [
  '## PHASE: UNCONFIRMED',
  '',
  'ORDER: plan approval -> task card confirmation -> work. ' + PHASE_ORDER_TEXT,
  '',
  'ALLOWED (source: unconfirmed-policy.mjs):',
  '- read-only: ' + names(readOnlyTools),
  '- entry: run_code（仅调用入口，内部按表判定；禁 node:fs/node:child_process/worker_threads/动态 import()/eval/new Function/fetch/定时器）',
  '- card/ask: ' + names(toolNamesOf(CARD_ASK)),
  '- task: allow ' + actions('task', READ_ONLY) + ', ' + actions('task', CARD_ASK) + '; refuse ' + actions('task', REFUSED) + ', 带 verdict 的 complete, 未知 action',
  '- project_cards: allow ' + actions('project_cards', READ_ONLY) + '; refuse ' + actions('project_cards', REFUSED) + ', 未知',
  '- context: op=' + actionsOf('context', READ_ONLY).join(', ') + '; 其余拒绝',
  '- deep_ptc_tools: allow ' + actions('deep_ptc_tools', READ_ONLY) + '; 其余拒绝',
  '- board: allow ' + actions('board', READ_ONLY) + ', ' + actions('board', PRE_CARD) + '（领取）; refuse ' + actions('board', REFUSED) + ', 未知',
  '',
  'BLOCKED:',
  '- tools: ' + names(toolNamesOf(REFUSED)),
  '- shell: ' + names(SHELL_TOOLS) + '（连只读命令也不可用）',
  '- 未知工具/action 及包装绕过（MCP/技能/ui_card/脚本/Timeline 建树/项目卡 setup/子代理）',
  '',
  'TRANSITION:',
  '- 无已确认卡（无卡/草稿/pending/done/dropped）时，工作请求首动作必须是 task action=ask/file/propose；纯问答免卡。',
  '- 计划批准/口头同意/沉默/未报错/未被拦截均不算确认；仅任务确认卡确认结果有效。小任务/时间紧/已写方案不破例。',
  '- 禁伪造任务卡或策略状态；若越界立即停手告知并回到 task。',
  '',
  'ON_DENIAL:',
  '- 禁换工具/换 shell/换参数/拆小块/Node API 重试；回到 task(ask|file|propose|read) 或说明等待确认。',
].join('\n');

export const PHASE_WAITING_RULES = [
  '## PHASE: WAITING',
  '',
  '有卡片等待用户操作：停止调用任何工具，简短说明并结束本轮，等待 `[Card answer]`。不要提前执行下一步、重发卡片或猜测选择。',
].join('\n');

export const PHASE_HOLD_RULES = [
  '## PHASE: HOLD',
  '',
  '用户已暂停执行（hold 生效中）：不要推进任务、写文件、跑命令、委派或自我续跑；等待用户明确恢复。仅在用户要求时回答或只读查看。',
].join('\n');

export const PHASE_CONFIRMED_RULES = [
  '## PHASE: CONFIRMED',
  '',
  '- 已确认任务卡持续有效，在已确认范围内直接推进；普通聊天跟进不必重新确认同一张卡。',
  '- 范围变化或遇到阻塞项走 `task action=adjust`；阶段进展与验收证据记 `task action=progress`。',
  '- 涉及宿主重启或停服前，先 `task action=propose`（`requiresHostShutdown: true`）取得确认。',
  '- 闭环前核对全部目标与验收项，不要跳过验收。',
].join('\n');

/** Resolve the current prompt phase from card wait state and task state (fail-closed). */
export function resolvePhase(session, { tasks = taskRuntime, awaiting = awaitingUser } = {}) {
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
    return 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }
}

/** Return the compact protocol block for a resolved phase. */
export function renderPhaseRules(phase) {
  if (phase === 'waiting') return PHASE_WAITING_RULES;
  if (phase === 'hold') return PHASE_HOLD_RULES;
  if (phase === 'confirmed') return PHASE_CONFIRMED_RULES;
  return PHASE_RULES;
}

/** Register the static phase protocol section for Deeper PTC main sessions only.
 *  Dynamic per-turn phase transitions are emitted via `deeper-ptc:phase-state` (`registerPart`)
 *  in `lib/plan/phase-state-part.mjs` so the system prompt prefix stays cache-stable. */
export function installPhaseRules(ctx, { enabled, watch } = {}) {
  gated(ctx, enabled, watch, () => ctx.systemPrompt.section({
    name: PHASE_SECTION_NAME,
    order: PHASE_SECTION_ORDER,
    interpolate: false,
    text: ({ agent }) => {
      const session = agent?.session;
      return session && isDeepPtcSession(ctx, session) && !isSubagentSession(session)
        ? PHASE_RULES
        : '';
    },
  }), 'Deeper PTC: phase rules');
}
