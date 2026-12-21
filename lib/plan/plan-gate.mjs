// The plan gate: a task that will change files or run commands stops for a plan the user approves.
//
// Deeper PTC already has one approval of its own (the task card). This adds the one Claude Code's plan
// mode provided, and fixes the order between them: the plan first, then the task card, then the work.
// Reading, searching and answering questions never reach the gate, so a pure question stays a
// one-message answer. Whether a request writes is still classified by the model; the order "plan
// before task card" is enforced at runtime on `task action=propose` (by `lib/plan/plan-runtime.mjs`).
import { gated } from '../core/gate.mjs';
import { isSubagentSession } from '../core/session-kind.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { REFUSED, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';
import { SHELL_TOOL_NAMES } from '../interaction/shell-names.mjs';
import { PHASE_ORDER_TEXT } from './phase-rules.mjs';
import { PLAN_TITLE } from './plan-state.mjs';

export const SECTION_NAME = 'deeper-ptc:plan-gate';
export const SECTION_ORDER = promptOrder(SECTION_NAME);

const SHELL_TOOLS = toolNamesOf(REFUSED).filter(name => SHELL_TOOL_NAMES.includes(name));
const names = list => list.map(name => '`' + name + '`').join('、');

/** The clause a gated conversation carries before task confirmation; empty outside Deeper PTC. */
export const PLAN_TEXT = [
  '## 计划闸门（动手前的批准）',
  '',
  '- **触发**：任何会改动文件、配置、命令状态或系统环境的操作（含小改动），必须先提计划并获批；仅 `read`/`glob`/`grep` 等只读工具和纯问答免闸门。',
  '- **格式**：**Context**（基于已读源码/配置的现状与根因、改哪些文件与接口/不变量、影响面与风险/回退、需确认后跑命令才能锁定的运行时假设、以及**明确不做什么**）+ **Verification**（具体验证命令、新增/回归测试与边界用例、预期通过信号）。',
  '- **提交**：`ui_card` 提问卡（`kind: \'question\'`，标题以「' + PLAN_TITLE + '」开头，批准 / 修改）；不可用时发消息等待。发出后立即停下等待，不得顺手调用工具。',
  '- **边界**：批准前不写文件、不改配置，不跑 ' + names(SHELL_TOOLS) + ' 等任何 shell（含只读命令），也不在 `run_code` 内用 Node API/子进程/动态 import/联网写入产生副作用。',
  '- **两道门**：计划批准 != 任务卡确认；未获批前运行时会拒绝 `task action=propose`。获批后仍须 `task action=file` 落卡并 `task action=propose` 等任务卡确认；口头同意/“继续”不算。' + PHASE_ORDER_TEXT,
  '- 修改意见则改后重提；拒绝则停下说明理解与替代方案。',
].join('\n');

/** Minimal invariant carried once the task card is confirmed and not held. */
export const PLAN_CONFIRMED_TEXT = '计划前提仍有效：重大新改动或扩大已确认范围时，先重提计划或走 `task action=adjust`；纯问答与只读调查不受限。';

/**
 * Register the static plan gate clause for Deeper PTC main sessions while the setting allows it.
 * Subagents work on parent-assigned confirmed cards and do not carry the main-session plan gate.
 * Dynamic per-turn plan phase transitions are emitted via `deeper-ptc:phase-state` (`registerPart`)
 * in `lib/plan/phase-state-part.mjs` so the system prompt prefix stays cache-stable.
 * @param ctx - the plugin context that owns the section.
 * @param options - `{ enabled, watch }`: the switch and its change subscription.
 */
export function installPlanGate(ctx, { enabled, watch } = {}) {
  gated(ctx, enabled, watch, () => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    text: ({ agent }) => agent?.session && isDeepPtcSession(ctx, agent.session) && !isSubagentSession(agent.session)
      ? PLAN_TEXT
      : '',
  }), 'Deeper PTC: plan gate');
}
