// Tools that change something: files, commands, delegation, schedules, project cards, the virtual DSH.
// They are refused while a card waits for the user (lib/interaction/gate.mjs) and while the task card
// is not confirmed (lib/tasks/task-gate.mjs). Reading, searching and asking stay available.
// Both shell families count (bash/zsh and the Windows pwsh), and apply_patch writes like edit.
//
// Deliberately kept out of this set:
//   - send_message, timeline_tasks: refused only while execution is held (lib/tasks/execution-control.mjs)
//     and before the task card is confirmed. A subagent must still be able to report while a card waits,
//     and the timeline task tree is planning, not authorization. scripts/check-prompt-lint.mjs lists them
//     in CARD_WAITS_EXEMPT.
//   - cua: entirely refused before confirmation; while a card waits only the read-only CUA_READS pass.
//   - change_host: stays in MUTATING, so it is refused while a card waits.

import { SHELL_TOOL_NAMES } from './shell-names.mjs';

const MUTATING = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor', ...SHELL_TOOL_NAMES, 'virtual_dsh',
  'schedule_create', 'schedule_edit', 'subagent', 'subagent_codex', 'subagent_fork', 'workflow',
  'team_task_create', 'team_task_update', 'job_cancel', 'job_kill', 'change_host', 'enter_worktree', 'exit_worktree',
  'plugin_manager', 'present', 'timeline_tree', 'timeline_reply']);
const CUA_READS = new Set(['getCapabilities', 'listApps', 'findApps', 'getApp', 'listWindows', 'screenshot', 'getState', 'listActions', 'getActionSchema']);

/** Whether a call changes something. project_cards only reads with action=read; board only with list, get or claim. */
export function isMutating(name, args) {
  if (name === 'cua') return !CUA_READS.has(args?.method);
  if (name === 'task') return args?.action === 'assign' || args?.action === 'sleep' ||
    (args?.action === 'complete' && Array.isArray(args?.verdicts) && args.verdicts.length > 0);
  if (name === 'project_cards') return args?.action !== 'read';
  if (name === 'board') return args?.action !== 'list' && args?.action !== 'get' && args?.action !== 'claim';
  return MUTATING.has(name);
}
