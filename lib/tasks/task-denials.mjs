// Compact, machine-readable denial text shared by the task, plan, card and sleep gates.
import { REFUSED, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';
import { SHELL_TOOL_NAMES } from '../interaction/shell-names.mjs';

const BLOCKED_SHELLS = toolNamesOf(REFUSED).filter(n => SHELL_TOOL_NAMES.includes(n)).join(', ');

/** Build a compact, machine-readable denial message for the confirmation gate. */
export function formatDenial({ code = 'TASK_UNCONFIRMED', phase, blockedTool = '(unspecified)', nextAllowed, note }) {
  const lines = [
    `DENIED[${code}]`,
    `blocked_tool: ${blockedTool}`,
    `phase: ${phase}`,
    `shells_blocked: ${BLOCKED_SHELLS} (even read-only commands)`,
    'do_not: retry this tool, switch shells, or use run_code Node APIs',
    `next_allowed_calls: ${nextAllowed}`,
  ];
  if (note) lines.push(`note: ${note}`);
  return lines.join('\n');
}

/** Denial for a question during an unattended deep sleep run (lib/sleep/sleep-context.mjs). */
export function deepSleepNoAskDenial(exec) {
  return formatDenial({
    code: 'DEEP_SLEEP_NO_ASK',
    phase: 'deep-sleep-running',
    blockedTool: exec.name === 'task' ? 'task(action=ask)' : (exec.name || '(ask-tool)'),
    nextAllowed: 'decide within the task card goals and constraints and note the decision',
    note: 'deep sleep run is unattended; do not ask the user',
  });
}

/** Denial for a subagent that tries to reach the absent user instead of its parent. */
export function subagentReportDenial(exec, note) {
  return formatDenial({
    code: 'SUBAGENT_REPORT_TO_PARENT',
    phase: 'delegated',
    blockedTool: exec.name || '(interactive-tool)',
    nextAllowed: 'ui_card(kind="question") | send_message',
    note,
  });
}
