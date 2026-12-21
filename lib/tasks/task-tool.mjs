// The `task` tool: how the model keeps the task card. Bound to the installed runtime at call time
// (lib/tasks/task-context.mjs sets `taskRuntime.api`; a Deeper PTC preset row registers the tool).
//
//   ask       post a task-ask card: questions grouped as goal, detail or requirement
//   file      add, reword or remove draft items (quoting the user or marked inferred), skip text
//   propose   post the whole draft on a task-confirm card
//   keep      legacy for was-confirmed cards; user chat no longer demotes a confirmed card
//   adjust    post a task-adjust card for a confirmed card: rows old beside new; blocked when an item
//             cannot be met
//   progress  record acceptance checks done, each with its evidence
//   read      the card, the draft, coverage; source: a user message's original text
//   complete  without verdicts: the checklist; with a verdict for every check: close the task
//   assign    send a confirmed task card to a direct subagent, or return it as a new subagent’s prompt;
//             report: a subagent tells its parent what the user said and files it on its own card
//   sleep     post the deep sleep confirmation card for the confirmed task (lib/sleep)
//   pause     a lasting hold, at the user's request: no continuation and no work until they lift it
//   resume    lift the user's hold, only when they ask for it in their own words
//
// Cards are built by the server from the task state, never copied from the arguments: what the user
// confirms is exactly what is recorded.

import { questionSchema } from '../cards/card-tools.mjs';
import { runtimeBridge } from '../core/runtime-bridge.mjs';
import { isSubagentSession, REPORT_TO_PARENT } from '../interaction/subagent-interaction.mjs';
import { ASK_GROUPS, ITEM_SECTIONS } from './task-bodies.mjs';
import { TASK_TOOL, taskStatus } from './task-state.mjs';
import { TASK_ACTIONS, TASK_ACTION_NAMES } from './task-rules.mjs';
import { ready, noCardWaiting, requestHostRevision } from './task-actions.mjs';

/** Set by lib/tasks/task-context.mjs; `sleep` by the deep sleep layer and `kick` by continuation. */
export const taskRuntime = runtimeBridge('task', { api: undefined, sleep: undefined, kick: undefined });

// ---- Definition --------------------------------------------------------------------------------

export function taskToolDefinition(runtime = taskRuntime) {
  const item = { type: 'object', additionalProperties: false, required: ['text'], properties: {
    id: { type: 'string', description: 'file: an existing draft item (G1, C2, …) to reword; omit for a new item.' },
    section: { type: 'string', enum: ITEM_SECTIONS, description: 'New items: goal, constraint, acceptance or context.' },
    text: { type: 'string', description: 'One self-contained fact in the user\'s language.' },
    quote: { type: 'string', description: 'The user\'s words this item restates, copied exactly.' },
    from: { type: 'string', description: 'Message ref (m…) the quote is from; default: the newest message containing it.' },
    inferred: { type: 'boolean', description: 'true for an implicit need the user did not state; no quote.' },
  } };
  const questions = { ...questionSchema, items: { ...questionSchema.items, properties: { ...questionSchema.items.properties,
    group: { type: 'string', enum: ASK_GROUPS, description: 'goal, detail (default) or requirement.' } } } };
  return {
    name: TASK_TOOL,
    resident: true,
    description: 'Keep this conversation\'s task card. ask posts questions grouped as goal, detail or requirement. file adds, rewords or removes draft items (quote the user exactly, or inferred:true) and skips text with no task content. propose posts the whole draft for the user to confirm. adjust proposes rows old beside new on a confirmed card (blocked:true when an item cannot be met; op drop gives the task up). progress records finished checks with evidence. read returns the card, the draft and coverage; source returns a user message\'s original text. complete returns the checklist, then closes the task once every goal and acceptance item has a passing verdict. assign sends a confirmed task card to a direct continuable subagent (child), or without child returns it as the start of a new subagent’s prompt; report (subagents) passes what the user told you to the parent. sleep posts the deep sleep confirmation card for the confirmed task. pause puts execution on hold when the user asks you to wait (reason: their words); resume lifts that hold only when they ask for it in their own words.',
    parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
      action: { type: 'string', enum: TASK_ACTION_NAMES },
      title: { type: 'string', description: 'ask, propose, keep, adjust: the card title. assign: the assignment. complete: the task in one line. report: the user\'s request.' },
      subtitle: { type: 'string', description: 'ask: one line of context.' },
      questions,
      items: { type: 'array', items: item, description: 'file: draft items. assign, report: the items to send.' },
      remove: { type: 'array', items: { type: 'string' }, description: 'file: draft item ids no longer wanted.' },
      skip: { type: 'array', description: 'file: spans of user text with no task content.', items: { type: 'object', additionalProperties: false, required: ['quote'],
        properties: { quote: { type: 'string' }, from: { type: 'string' } } } },
      note: { type: 'string', description: 'propose, keep: one line the card shows under the items.' },
      reason: { type: 'string', description: 'adjust: why the card should change. pause: what the user asked to wait for.' },
      blocked: { type: 'boolean', description: 'adjust: true when you cannot do what an item asks.' },
      requiresHostShutdown: { type: 'boolean', description: 'Set true on file or propose if any next step may require closing or restarting the DSH host running this conversation. Refuses the task and requests a revision, even after confirmation. Excludes independent test hosts.' },
      rows: { type: 'array', description: 'adjust: 1–40 rows.', items: { type: 'object', additionalProperties: false, required: ['op'], properties: {
        op: { type: 'string', enum: ['add', 'edit', 'remove', 'drop'] },
        id: { type: 'string', description: 'edit, remove: the item.' },
        section: { type: 'string', enum: ITEM_SECTIONS, description: 'add: the section.' },
        text: { type: 'string', description: 'add, edit: the new wording.' },
        because: { type: 'string', description: 'Why; the card shows it.' },
      } } },
      done: { type: 'array', description: 'progress: finished items.', items: { type: 'object', additionalProperties: false, required: ['id'],
        properties: { id: { type: 'string' }, evidence: { type: 'string', description: 'How you verified it.' } } } },
      verdicts: { type: 'array', description: 'complete: one verdict per goal and acceptance item.', items: { type: 'object', additionalProperties: false, required: ['id', 'pass'],
        properties: { id: { type: 'string' }, pass: { type: 'boolean' }, evidence: { type: 'string' } } } },
      summary: { type: 'string', description: 'complete: the outcome in one line. report: how the user\'s words change the assignment.' },
      ref: { type: 'string', description: 'source: the message ref (m…).' },
      offset: { type: 'integer', description: 'source: character offset in a long message.' },
      child: { type: 'string', description: 'assign: name or id of your continuable direct subagent; leave out to get the card as a new subagent\'s prompt.' },
      rounds: { type: 'integer', description: 'sleep: the round cap for the unattended run.' },
      waitMinutes: { type: 'integer', description: 'sleep: minutes the next round waits for running jobs or subagents before continuing (1-120, default 10).' },
      quota: { type: 'integer', description: 'sleep: virtual DSH uses the run may spend.' },
      summaryRows: { type: 'array', description: 'sleep: rows the confirmation card shows.', items: { type: 'object', additionalProperties: false, required: ['label', 'value'],
        properties: { label: { type: 'string' }, value: { type: 'string' } } } },
    } },
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { api, session } = ready(runtime, exec);
      if (args.requiresHostShutdown === true && isSubagentSession(session)) {
        throw new Error('Do not stop this DSH host. Report the risk to the parent with send_message and request a task revision.');
      }
      const action = TASK_ACTIONS[args.action];
      if (args.action === 'report') return action.run({ api, exec, args });
      // A subagent never questions or confirms the card its parent gave it.
      const delegated = isSubagentSession(session);
      if (delegated && !action?.forSubagent) throw new Error(REPORT_TO_PARENT);
      const state = api.read(session);
      if (args.requiresHostShutdown === true) return requestHostRevision(api, exec, session, state, args);
      if (state.draft?.requiresHostShutdown) {
        if (args.action === 'propose') return requestHostRevision(api, exec, session, state, args);
        if (!action?.whileDraftLocked) {
          throw new Error('Cannot close the current DSH host. File a revised task and obtain confirmation first.');
        }
      }
      if (action?.confirmed) {
        if (taskStatus(state) !== 'confirmed') throw new Error('Confirm the latest task card before recording progress or completing it.');
        noCardWaiting(session);
      }
      if (action === undefined) throw new Error('Unknown action');
      return action.run({ api, exec, session, state, args, runtime });
    },
  };
}
