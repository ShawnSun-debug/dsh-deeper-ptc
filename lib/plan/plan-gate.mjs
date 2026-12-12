// The plan gate: a task that will change files or run commands stops for a plan the user approves.
//
// Deep PTC already has one approval of its own (the task card). This adds the one Claude Code's plan
// mode provided, and fixes the order between them: the plan first, then the task card, then the work.
// Reading, searching and answering questions never reach the gate, so a pure question stays a
// one-message answer. The gate is prompt-level on purpose: deciding from the outside whether a
// request will write costs a classification that is wrong exactly where it matters, while the model
// already knows what it is about to do.
import { gated } from '../core/gate.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';

export const SECTION_NAME = 'deep-ptc:plan-gate';
export const SECTION_ORDER = 10199;

/** The clause a gated conversation carries; empty in every other conversation. */
export const PLAN_TEXT = [
  '## 计划闸门',
  '',
  '- 会改文件、改配置、跑会改变状态的命令的活，动手前先给一段**简短计划**，等用户批准。纯读、纯搜索、纯问答、纯解释**不触发**闸门：直接答，不要为了流程完整先要批准。',
  '- 计划至少要有两块：',
  '  - **Context**：为什么做、动哪里、会碰到什么、有什么风险或取舍。',
  '  - **Verification**：怎么证明它是对的——要跑的检查、要看的输出、要对比的行为。',
  '- 用提问卡（`ask_user`，两个选项：批准 / 修改）提交计划；提问卡不可用时，就用一条消息把计划摆出来并停下等回复。**不要**只说一句"我打算这样做"就自己开工。',
  '- 用户批准之前：可以读、可以搜、可以跑只读命令（这是把计划写具体所必需的）；**不写文件、不改配置、不跑会改变状态的命令**。',
  '- 顺序固定：**计划批准 → 任务卡确认 → 动手**。卡还没立就先立卡；两道都过之前不动手。',
  '- 用户要求改计划，就改完重新提交一次；明确拒绝，就停下来说清你的理解和替代方案，不要换个说法继续推。',
  '- 批准覆盖计划里写明的范围；计划之外的新改动要重新过闸门。',
  '- 计划要短：一段话加一份验证清单就够，不要写成长篇设计文档。',
].join('\n');

/**
 * Register the gate clause while the setting allows it, following live setting changes.
 * @param ctx - the plugin context that owns the section.
 * @param options - `{ enabled, watch }`: the switch and its change subscription.
 */
export function installPlanGate(ctx, { enabled, watch } = {}) {
  gated(ctx, enabled, watch, () => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    text: ({ agent }) => agent?.session && isDeepPtcSession(ctx, agent.session) ? PLAN_TEXT : '',
  }), 'Deep PTC: plan gate');
}
