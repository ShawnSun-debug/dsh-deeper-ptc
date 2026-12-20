// The task confirmation gate's one whitelist: what a call may do while the task card is not confirmed
// (lib/tasks/task-gate.mjs installConfirmGate).
//
// Four classes: READ_ONLY (inspection and skill loading), CARD_ASK (asking the user or keeping the
// task card itself), PRE_CARD (taking a board ticket before the card is confirmed), REFUSED (work
// that needs a confirmed card). Any tool or action not in the table is refused too. Composite tools
// are judged per action (context by op); an action not listed is refused. Prompts and refusal texts
// read the same table.

export const READ_ONLY = 'read-only';
export const CARD_ASK = 'card-ask';
export const PRE_CARD = 'pre-card';
export const REFUSED = 'refused';

export { RUN_CODE_BOUNDARY } from './run-code-boundary.mjs';

const perAction = table => Object.freeze({ default: REFUSED, ...table });

export const UNCONFIRMED_TOOL_POLICY = Object.freeze({
  // Read-only: files and search, skill loading, read-only network, session and timeline reads.
  read: READ_ONLY,
  glob: READ_ONLY,
  grep: READ_ONLY,
  read_image: READ_ONLY,
  skill: READ_ONLY,
  web_search: READ_ONLY,
  web_fetch: READ_ONLY,
  session_search: READ_ONLY,
  session_trace: READ_ONLY,
  session_event_search: READ_ONLY,
  session_event_read: READ_ONLY,
  session_event_trace: READ_ONLY,
  list_agents: READ_ONLY,
  list_subagent_models: READ_ONLY,
  job_list: READ_ONLY,
  job_output: READ_ONLY,
  list_mcp_resources: READ_ONLY,
  list_mcp_resource_templates: READ_ONLY,
  read_mcp_resource: READ_ONLY,
  schedule_list: READ_ONLY,
  schedule_view: READ_ONLY,
  cordis_inspect: READ_ONLY,
  timeline_read: READ_ONLY,
  timeline_pull: READ_ONLY,
  // The PTC program entry: the one top-level tool a real session calls. A program itself is only the
  // entry; every tool it calls arrives at tools/pre-execute again with its own name, so the gate still
  // decides each nested call one by one. Without the entry nothing else could be called at all. Only
  // the entry is allowed: Node file and process APIs used directly by the program stay forbidden
  // (RUN_CODE_BOUNDARY). The confirmation gate statically lints the program text for obvious direct
  // Node access before it runs; that lint is not a security boundary, and only the host can enforce it.
  run_code: READ_ONLY,

  // Card and ask: the question card, and the task tool's own actions below.
  ui_card: CARD_ASK,
  ask_user_question: CARD_ASK,

  task: perAction({
    read: READ_ONLY, source: READ_ONLY,
    ask: CARD_ASK, file: CARD_ASK, propose: CARD_ASK, keep: CARD_ASK, adjust: CARD_ASK, progress: CARD_ASK,
    complete: CARD_ASK, pause: CARD_ASK, resume: CARD_ASK, report: CARD_ASK,
    assign: REFUSED, sleep: REFUSED,
  }),
  project_cards: perAction({
    read: READ_ONLY, propose: REFUSED, write: REFUSED, setup: REFUSED, suggest: REFUSED, clarify: REFUSED,
  }),
  context: perAction({ list: READ_ONLY }),
  deep_ptc_tools: perAction({ search: READ_ONLY, skills: READ_ONLY, load: READ_ONLY }),
  // The shared board: viewing tickets and claiming one stay open before the card; posting,
  // updating, releasing, completing, reopening and deleting need a confirmed card.
  board: perAction({
    list: READ_ONLY, get: READ_ONLY, claim: PRE_CARD,
    post: REFUSED, update: REFUSED, release: REFUSED, complete: REFUSED, reopen: REFUSED, delete: REFUSED,
  }),

  // Work: needs a confirmed card. Listed to name the class; unlisted tools are refused as well.
  pwsh: REFUSED, bash: REFUSED, zsh: REFUSED, fl_bash: REFUSED, write: REFUSED, edit: REFUSED, apply_patch: REFUSED,
  str_replace_editor: REFUSED, subagent: REFUSED, subagent_fork: REFUSED, subagent_codex: REFUSED,
  timeline_tree: REFUSED, timeline_tasks: REFUSED, timeline_reply: REFUSED, cua: REFUSED,
  plugin_manager: REFUSED, virtual_dsh: REFUSED, schedule_create: REFUSED, schedule_edit: REFUSED,
  enter_worktree: REFUSED, exit_worktree: REFUSED, send_message: REFUSED, job_kill: REFUSED,
  present: REFUSED, workflow: REFUSED, team_task_create: REFUSED, team_task_update: REFUSED, job_cancel: REFUSED,
});

/** The policy class of one call: READ_ONLY, CARD_ASK, PRE_CARD or REFUSED. Unknown tools and actions are refused. */
export function unconfirmedAccess(name, args) {
  if (name === 'task' && args?.action === 'complete' && Array.isArray(args.verdicts) && args.verdicts.length > 0) return REFUSED;
  if (typeof name !== 'string' || !Object.hasOwn(UNCONFIRMED_TOOL_POLICY, name)) return REFUSED;
  const entry = UNCONFIRMED_TOOL_POLICY[name];
  if (typeof entry === 'string') return entry;
  const action = name === 'context' ? args?.op : args?.action;
  return typeof action === 'string' && Object.hasOwn(entry, action) ? entry[action] : entry.default;
}

/** Whether a call may run while the task card is not confirmed. */
export function isAllowedUnconfirmed(name, args) {
  return unconfirmedAccess(name, args) !== REFUSED;
}

/** The tool names classified at the top level in one class; prompts and tests read the policy from here. */
export function toolNamesOf(cls) {
  return Object.freeze(Object.entries(UNCONFIRMED_TOOL_POLICY)
    .filter(([, entry]) => entry === cls).map(([name]) => name));
}
