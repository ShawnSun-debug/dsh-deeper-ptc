// The phase rules: what the model may do before the user confirms the task card.
//
// Registered apart from the plan gate, so turning that switch off keeps this task-card rule. Tool
// classes come from the confirmation gate's permission table: prompt and runtime read one table.
import { gated } from '../core/gate.mjs';
import { isSubagentSession } from '../core/session-kind.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { CARD_ASK, PRE_CARD, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';

export const PHASE_SECTION_NAME = 'deeper-ptc:phase-rules';
export const PHASE_SECTION_ORDER = 10188;

const names = list => list.map(name => '`' + name + '`').join('、');
const actionsOf = (tool, cls) => Object.entries(UNCONFIRMED_TOOL_POLICY[tool])
  .filter(([key, value]) => key !== 'default' && value === cls).map(([key]) => key);
const actions = (tool, cls) => names(actionsOf(tool, cls));
const readOnlyTools = toolNamesOf(READ_ONLY).filter(name => name !== 'run_code');

export const PHASE_ORDER_TEXT = '顺序固定：**计划批准 → 任务卡确认 → 动手**。会改状态的工作先提交计划并获批，随后才提交任务卡确认卡；计划阶段可以先有任务卡草稿，但草稿不算授权，两道都过才动手。';

export const PHASE_RULES = [
  '# 阶段规则（最高优先级）',
  '',
  '本段是任务卡阶段规则的**最高裁决口径**：其它段落里与它相反的说法——按耗时直接开工的「小任务捷径」、遇到闸门拒绝就换个工具的「绕过障碍」、先建 Timeline 树或先做项目卡 setup 的「先做别的」提示——一律以本段为准。',
  '',
  '- **工作请求先走任务卡。** 没有已确认任务卡时（无卡、草稿、pending、done、dropped 都算未确认），工作请求的第一个动作是 `task` 的 ask/file/propose：先用 `task action=ask` 问清不清楚的地方，用 `task action=file` 逐条落卡，再用 `task action=propose` 提交整张卡等用户确认；确认之前只做只读调查、提卡和提问。',
  '- **已确认的任务卡持续有效。** 用户确认后又在聊天里发消息时，按同一张已确认卡继续，不要重新提交同一张卡或再次要求确认；真正改变范围时用 `task action=adjust`，不要把普通跟进当成新一轮确认。',
  '- **未确认时可用的调用以任务卡闸门的许可表为准**（`lib/interaction/unconfirmed-policy.mjs`，运行时拒绝的也是同一张表）：',
  '  - 只读工具（可用）：' + names(readOnlyTools) + '。',
  '  - `run_code` 是唯一的工具调用入口，未确认时也可用；它只是入口，内部每个工具调用仍按上表逐个判定；未确认时不要在 `run_code` 里直接用 Node API 读写文件、执行 shell 或其它改状态操作。',
  '  - 提卡与提问（可用）：' + names(toolNamesOf(CARD_ASK)) + '。',
  '  - `task` 可用 action：' + actions('task', READ_ONLY) + '（只读）、' + actions('task', CARD_ASK) + '（提卡与提问）；不可用：' + actions('task', REFUSED) + '，以及带 verdict 的 complete 和未知 action。',
  '  - `project_cards` 只有 action ' + actions('project_cards', READ_ONLY) + ' 可用，' + actions('project_cards', REFUSED) + ' 与未知 action 不可用；`context` 只有 op=' + actionsOf('context', READ_ONLY).join('、') + ' 可用；`deep_ptc_tools` 只可用 action ' + actions('deep_ptc_tools', READ_ONLY) + '。',
  '  - `board` 在任务卡确认前可用 action：' + actions('board', READ_ONLY) + '（查看）、' + actions('board', PRE_CARD) + '（领取）；' + actions('board', REFUSED) + ' 与未知 action 要等任务卡确认。',
  '  - 其余不可用：' + names(toolNamesOf(REFUSED)) + '，以及任何没有列进许可表的工具与 action。',
  '  - `pwsh` 未确认时整个不可用，连只读命令（如 `Get-ChildItem`、`git status`）也不能跑；需要 shell 的工作等确认之后再做。',
  '- **被闸门拒绝不是障碍。** 它说明你该先去提卡或等用户确认：回到 `task` 的 ask、file、propose，或用 `task action=read` 读卡；不要换工具、换 shell、换命令或换说法再试。',
  `- ${PHASE_ORDER_TEXT} Timeline 建树、项目卡 setup 等开局动作排在任务卡确认之后，不能成为工作请求的第一个动作。`,
  '- 纯问答与纯解释无需立卡，直接回答。纯只读调查仍可按现有任务卡约定先立卡；只读工具不受闸门影响。',
].join('\n');

/** Register the phase rules section for Deeper PTC main sessions only. */
export function installPhaseRules(ctx, { enabled, watch } = {}) {
  gated(ctx, enabled, watch, () => ctx.systemPrompt.section({
    name: PHASE_SECTION_NAME,
    order: PHASE_SECTION_ORDER,
    interpolate: false,
    text: ({ agent }) => {
      const session = agent?.session;
      return session && isDeepPtcSession(ctx, session) && !isSubagentSession(session) ? PHASE_RULES : '';
    },
  }), 'Deeper PTC: phase rules');
}
