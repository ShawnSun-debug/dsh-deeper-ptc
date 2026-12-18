// The plan gate: a task that will change files or run commands stops for a plan the user approves.
//
// Deeper PTC already has one approval of its own (the task card). This adds the one Claude Code's plan
// mode provided, and fixes the order between them: the plan first, then the task card, then the work.
// Reading, searching and answering questions never reach the gate, so a pure question stays a
// one-message answer. The gate is prompt-level on purpose: deciding from the outside whether a
// request will write costs a classification that is wrong exactly where it matters, while the model
// already knows what it is about to do.
import { gated } from '../core/gate.mjs';
import { PHASE_ORDER_TEXT } from './phase-rules.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';

export const SECTION_NAME = 'deeper-ptc:plan-gate';
export const SECTION_ORDER = 10199;

/** The clause a gated conversation carries; empty in every other conversation. */
export const PLAN_TEXT = [
  '## 计划闸门（动手前的批准）',
  '',
  '- **硬规则**：只要这一步会改动文件或系统状态——调用 `write`、`edit`、`apply_patch`，改配置，跑会写盘的命令，删任何东西——就必须先给计划、拿到批准，**没有例外**，包括"只是新建一个文件""只改一行""用户已经说得很清楚"。',
  '- **这条优先于任何"小任务直接做"的判断**。区别不在任务大小，而在这一步会不会写：用 `read`、`glob`、`grep` 等只读工具读、搜，以及问答、解释免闸门；写就要批准。',
  '- 计划两三句话加一份验证清单：',
  '  - **Context**：为什么做、动哪个文件或目录、可能踩到什么。',
  '  - **Verification**：跑什么检查、看什么输出、怎么确认结果对。',
  '- **计划闸门覆盖所有改状态的方式。** 借 `run_code` 里的 Node API、子进程、动态 import、联网写入或其它脚本直接改文件、启动进程、改配置或发数据，同样受这条闸门约束；shell 和 Node 直调都不算“只读调查”。',
  '- **计划批准不是任务卡确认。** 用户批准计划只表示计划可行，不授权执行。下一步必须用 `task action=file` 落卡、`task action=propose` 提交任务确认卡，并等到任务卡自己的确认结果；口头同意、批准计划、“继续”都不算。这一道不能跳，也不能和其他步骤并做。',
  '- 发出计划提问卡后必须真的停下等待回答，不能顺手调用任何工具；没有新的回答就没有下一步。',
  '- 提交方式：`ui_card` 提问卡（`kind: \'question\'`，两个选项：批准 / 修改）。提问卡不可用时，用一条消息把计划摆出来并停下等回复。**不要**说一句"我现在就做"然后自己开工。',
  '- 批准之前只做只读调查：用 `read`、`glob`、`grep` 等只读工具（把计划写具体需要这些）；**不写文件、不改配置、不跑会改变状态的命令**。`pwsh` 在任务卡确认前不可用，只读的 shell 命令也不可用。',
  '- ' + PHASE_ORDER_TEXT,
  '- 用户要求改计划，就改完重新提交一次；明确拒绝，就停下来说清理解与替代方案，不要换个说法继续推。批准只覆盖计划写明的范围。',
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
  }), 'Deeper PTC: plan gate');
}
