// Tools that change something: files, commands, delegation, schedules, project cards, the virtual DSH.
// They are refused while a card waits for the user (lib/interaction/gate.mjs) and while the task card
// is not confirmed (lib/tasks/task-gate.mjs). Reading, searching and asking stay available.
// Both shell families count (bash/zsh and the Windows pwsh), and apply_patch writes like edit.

const MUTATING = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor', 'bash', 'pwsh', 'zsh', 'fl_bash', 'virtual_dsh',
  'schedule_create', 'schedule_edit', 'subagent', 'subagent_codex', 'subagent_fork', 'workflow',
  'team_task_create', 'team_task_update', 'job_cancel', 'change_host', 'enter_worktree', 'exit_worktree']);
const CUA_READS = new Set(['getCapabilities', 'listApps', 'findApps', 'getApp', 'listWindows', 'screenshot', 'getState', 'listActions', 'getActionSchema']);

/** Whether a call changes something. project_cards only reads with action=read; board only lists or gets a ticket. */
export function isMutating(name, args) {
  if (name === 'cua') return !CUA_READS.has(args?.method);
  if (name === 'task') return args?.action === 'assign' || args?.action === 'sleep' ||
    (args?.action === 'complete' && Array.isArray(args?.verdicts) && args.verdicts.length > 0);
  if (name === 'project_cards') return args?.action !== 'read';
  if (name === 'board') return args?.action !== 'list' && args?.action !== 'get';
  return MUTATING.has(name);
}
