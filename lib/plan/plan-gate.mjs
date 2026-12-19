// The plan gate: a task that will change files or run commands stops for a plan the user approves.
//
// Deeper PTC already has one approval of its own (the task card). This adds the one Claude Code's plan
// mode provided, and fixes the order between them: the plan first, then the task card, then the work.
// Reading, searching and answering questions never reach the gate, so a pure question stays a
// one-message answer. The gate is prompt-level on purpose: deciding from the outside whether a
// request will write costs a classification that is wrong exactly where it matters, while the model
// already knows what it is about to do.
import { gated } from '../core/gate.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { REFUSED, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';
import { taskStatus } from '../tasks/task-state.mjs';
import { taskRuntime } from '../tasks/task-tool.mjs';
import { PHASE_ORDER_TEXT } from './phase-rules.mjs';

export const SECTION_NAME = 'deeper-ptc:plan-gate';
export const SECTION_ORDER = 10199;

const SHELL_NAMES = new Set(['pwsh', 'bash', 'zsh', 'fl_bash']);
const SHELL_TOOLS = toolNamesOf(REFUSED).filter(name => SHELL_NAMES.has(name));
const names = list => list.map(name => '`' + name + '`').join('、');

/** The clause a gated conversation carries before task confirmation; empty outside Deeper PTC. */
export const PLAN_TEXT = [
  '## 计划闸门（动手前的批准）',
  '',
  '- **触发**：任何会改动文件、配置、命令状态或系统环境的操作（含小改动），必须先提计划并获批；仅 `read`/`glob`/`grep` 等只读工具和纯问答免闸门。',
  '- **格式**：**Context**（为何改、改哪些文件、风险）+ **Verification**（跑什么检查、看什么输出）。',
  '- **提交**：`ui_card` 提问卡（`kind: \'question\'`，批准 / 修改）；不可用时发消息等待。发出后立即停下等待，不得顺手调用工具。',
  '- **边界**：批准前不写文件、不改配置，不跑 ' + names(SHELL_TOOLS) + ' 等任何 shell（含只读命令），也不在 `run_code` 内用 Node API/子进程/动态 import/联网写入产生副作用。',
  '- **两道门**：计划批准 != 任务卡确认，获批后仍须 `task action=file` 落卡并 `task action=propose` 等任务卡确认；口头同意/“继续”不算。' + PHASE_ORDER_TEXT,
  '- 修改意见则改后重提；拒绝则停下说明理解与替代方案。',
].join('\n');

/** Minimal invariant carried once the task card is confirmed and not held. */
export const PLAN_CONFIRMED_TEXT = '计划前提仍有效：重大新改动或扩大已确认范围时，先重提计划或走 `task action=adjust`；纯问答与只读调查不受限。';

function planTextFor(session, tasks = taskRuntime) {
  const api = tasks?.api;
  if (!api || typeof api.read !== 'function') return PLAN_TEXT;
  try {
    const state = api.read(session);
    if (state && typeof state === 'object' && !state.hold && taskStatus(state) === 'confirmed') {
      return PLAN_CONFIRMED_TEXT;
    }
  } catch {
    // Fail closed: keep the full plan gate clause when task state cannot be read.
  }
  return PLAN_TEXT;
}

/**
 * Register the gate clause while the setting allows it, following live setting changes.
 * @param ctx - the plugin context that owns the section.
 * @param options - `{ enabled, watch, tasks }`: the switch, its change subscription, and optional task runtime.
 */
export function installPlanGate(ctx, { enabled, watch, tasks } = {}) {
  gated(ctx, enabled, watch, () => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    text: ({ agent }) => agent?.session && isDeepPtcSession(ctx, agent.session)
      ? planTextFor(agent.session, tasks)
      : '',
  }), 'Deeper PTC: plan gate');
}
