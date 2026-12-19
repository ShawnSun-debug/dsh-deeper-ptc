// Compact, machine-readable denial text shared by the task, plan, card and sleep gates.
import { REFUSED, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';

const SHELL_NAMES = ['pwsh', 'bash', 'zsh', 'fl_bash'];
const BLOCKED_SHELLS = toolNamesOf(REFUSED).filter(n => SHELL_NAMES.includes(n)).join(', ');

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
