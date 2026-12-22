// Runtime for the Deep task card.
//
// - A session projection folds the task records, the user's messages and card answers, so the card,
//   the tool, the prompt and the client read one state, rebuilt from the log after a restart.
// - The guidance is a system prompt section (frozen between compactions); the task card itself is a
//   runtime part (lib/context/context-parts.mjs): its changes are appended, and only after a compaction
//   is it re-sent whole, in its latest version.
// - Card answers apply through the ledger handlers (lib/tasks/task-handlers.mjs).
// - While the card is pending, done, dropped or was confirmed, tools that change something are
//   refused; a missing draft is not permission (lib/tasks/task-gate.mjs, 2.9.1).
// - A confirmed task continues by itself (lib/tasks/continuation.mjs) only in a conversation that runs
//   unattended: deep sleep on the main card, or a subagent finishing its own card. Elsewhere a turn
//   that ends waits for the user, who may resume explicitly. The user's hold stops rounds either way
//   (lib/tasks/execution-control.mjs: the hold gate and the user's pause/resume command).
// - Messages the confirmed card fully accounts for are condensed in the model's history right after a
//   compaction, when the rewrite costs no cached prefix; the originals stay in the log and the chat.
// - A conversation from before 2.8.2 keeps its task brief, read-only (projection only).

import { randomUUID } from 'node:crypto';
import { gated } from '../core/gate.mjs';
import { registerPanelCommand } from '../core/command-bridge.mjs';
import { bindRuntime, registerProjection, sessionRecords, startLayer } from '../core/layer.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { isSubagentSession } from '../interaction/subagent-interaction.mjs';
import { awaitingUser } from '../interaction/ledger.mjs';
import { isBusy } from '../interaction/busy.mjs';
import { buildMessage, isUserChat } from '../interaction/sources.mjs';
import { registerPart } from '../context/context-parts.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { defaultDenialTracker } from './denial-tracker.mjs';
import { BRIEF_KEY, foldBrief, parseBrief, briefView, parseBriefView } from './brief-state.mjs';
import { blankBrief, coverage } from './task-brief.mjs';
import { asksWork } from './brief-work.mjs';
import { TASK_EVENT, TASK_KEY, activeMessages, blankTask, currentVersion, foldTask, parseTask, records, taskStatus, taskView } from './task-state.mjs';
import { TASK_GUIDANCE, stateText, stubText } from './task-text.mjs';
import { taskRuntime } from './task-tool.mjs';
import { registerTaskHandlers } from './task-handlers.mjs';
import { DEFAULT_CAP, installContinuation } from './continuation.mjs';
import { runningWork } from '../sleep/sleep-work.mjs';
import { CONTROL_COMMAND, createControl, installExecutionGate } from './execution-control.mjs';
import { installConfirmGate } from './task-gate.mjs';

const SECTION_NAME = 'deeper-ptc:task';
const SECTION_ORDER = promptOrder(SECTION_NAME);
const STATE_ORDER = 125;
const REMINDER_ORDER = 124;

/**
 * @param options - `{ enabled, watch, modules, capOf, waitCapMs, onWait, sleeping }`: the settings switch and its change
 *   subscription, the context modules (for the compaction step), and deep sleep's round cap, wait cap, wait reporter and state.
 */
export function apply(ctx, options = {}) {
  const enabled = () => { try { return options.enabled?.() !== false; } catch { return true; } };
  const covered = session => !!session && isDeepPtcSession(ctx, session);
  const main = session => covered(session) && !isSubagentSession(session);
  const runtime = startLayer(ctx, { name: 'deeper-ptc-task-layer', inject: ['sessionProjections'],
    apply: child => install(child, sessionRecords, { ...options, enabled, main }) }, 'Deeper PTC: the task card is off (%s)');
  const prompt = startLayer(ctx, { name: 'deeper-ptc-task-prompt', inject: ['systemPrompt'], apply: child => {
    installTaskPrompt(child, { enabled, watch: options.watch, covered, main });
  } }, 'Deeper PTC: the task card is not in the prompt (%s)');

  // Tools that change something wait for a confirmed card; a missing draft is not permission.
  installConfirmGate(ctx, { applies: main, enabled, tracker: defaultDenialTracker });

  // While the user's hold lasts, nothing that pushes work forward runs (#93).
  installExecutionGate(ctx, { applies: covered, enabled, tracker: defaultDenialTracker });

  // Subagents continue their confirmed card too (decision 21); deep sleep never covers them. Either
  // way the next round waits for the jobs and subagents the conversation started.
  const policy = continuationPolicy({ sleeping: options.sleeping });
  const { maybeContinue } = installContinuation(ctx, { read, enabled, applies: covered,
    blocked: session => awaitingUser(session) || isBusy(session),
    capOf: session => { try { return options.capOf?.(session) ?? DEFAULT_CAP; } catch { return DEFAULT_CAP; } },
    waitCapMs: session => { try { return options.waitCapMs?.(session); } catch { return undefined; } },
    pendingWork: session => runningWork(ctx, session.id),
    onWait: options.onWait,
    ...policy });
  // A resume starts at most one round, through the same checks as any other round: the user asked for
  // it, so it does not need an unattended run.
  bindRuntime(ctx, taskRuntime, { kick: resumeKick(maybeContinue) }, { kick: undefined });
  // The user's own pause and resume, from the panel or the TUI.
  const control = startLayer(ctx, { name: 'deeper-ptc-task-control', inject: ['commands'], apply: child => {
    registerPanelCommand(child, { name: CONTROL_COMMAND, recordInput: false,
      description: '暂停或恢复深度 PTC 任务的自动执行 / Pause or resume the Deeper PTC task run',
      handler: createControl({ covers: session => enabled() && main(session) }) });
  } }, 'Deeper PTC: the task pause control is off (%s)');
  return Promise.all([runtime, prompt, control]);
}

/**
 * Which conversations start a round by themselves: deep sleep running on the main card, or a subagent
 * finishing the card it was given. Everything else waits for the user when a turn ends.
 * @param deps - `{ sleeping(session) }`: whether deep sleep runs in that conversation.
 * @returns `{ sleeping, unattended }` for lib/tasks/continuation.mjs.
 */
export function continuationPolicy({ sleeping } = {}) {
  const sleepRunning = session => { try { return !isSubagentSession(session) && sleeping?.(session) === true; } catch { return false; } };
  return { sleeping: sleepRunning, unattended: session => sleepRunning(session) || isSubagentSession(session) };
}

/**
 * The user's own resume, as the kick bound on taskRuntime: it starts one round even in a conversation
 * that otherwise waits for them (the fourth argument is the manual flag of lib/tasks/continuation.mjs).
 */
export const resumeKick = maybeContinue => (session, lead) => maybeContinue(session, undefined, lead, true);

/**
 * Register the task guidance section and its two runtime parts: the current task state and the
 * reminder that the user's latest message is not on the card yet.
 */
export function installTaskPrompt(ctx, { enabled, watch, covered, main }) {
  gated(ctx, enabled, watch, () => {
    const section = ctx.systemPrompt.section({ name: SECTION_NAME, order: SECTION_ORDER, interpolate: false,
      text: ({ agent }) => covered(agent?.session) ? TASK_GUIDANCE : '' });
    const state = registerPart(ctx, { name: 'deeper-ptc:task-state', title: 'Task card', order: STATE_ORDER, required: true, interpolate: false,
      text: ({ agent }) => covered(agent?.session) ? safeText(ctx, () => stateText(previewOf(agent?.session, agent)?.state ?? read(agent.session))) : '' });
    const reminder = registerPart(ctx, { name: 'deeper-ptc:task-reminder', title: 'Task card reminder', order: REMINDER_ORDER,
      text: ({ agent }) => main(agent?.session) ? safeText(ctx, () => reminderText(agent.session, agent)) : '' });
    return () => { section?.(); state?.(); reminder?.(); };
  }, 'Deeper PTC: task card prompt');
}

function read(session) {
  const api = taskRuntime.api;
  return api === undefined ? blankTask() : api.read(session);
}

function safeText(ctx, fn) {
  try { return fn(); } catch (error) { ctx.logger?.warn?.('Deeper PTC: task card unreadable (%s)', error?.message); return ''; }
}

// Steps since the user's latest message, per live session, for the reminder.
const pace = new WeakMap();

// A step claims its messages before the host writes them to the log. The first request of a
// conversation is assembled in that window, so the state and reminder parts read the claim until
// the message is appended.
const claimPreview = new WeakMap();

function pendingOf(agent) {
  try {
    const pending = agent?.inbox?.readState?.().claim?.pending;
    return Array.isArray(pending) ? pending : [];
  } catch { return []; }
}

/** The fold after the claimed messages, kept for the calls between the claim and the append. */
function previewOf(session, agent) {
  const pending = pendingOf(agent);
  if (pending.length) {
    const state = read(session);
    const from = Math.max(session.seq ?? 0, ...(state.messages ?? []).map(message => message.seq ?? 0)) + 1;
    let next = state;
    let ref;
    pending.forEach((message, index) => {
      const seq = from + index;
      next = foldTask(next, { type: 'user/message', data: message, seq });
      if (isUserChat(message)) ref = `m${seq}`;
    });
    const preview = { state: next, ref };
    claimPreview.set(session, preview);
    return preview;
  }
  return claimPreview.get(session);
}

const reminderTail = `If it asks for work, ask what is unclear (task action=ask), file its goals, constraints and acceptance checks (task action=file) and propose the card. This message is not authorization: do not run commands, write files, delegate or use run_code's Node APIs before the user confirms the task card; only the read-only tools in the phase rules may run. If it holds no task content, skip its text.`;

/** The task status when this message gets a reminder, or '' when it gets none. */
function reminderStatus(state, message) {
  const status = taskStatus(state);
  if (state.hold || state.draft?.requiresHostShutdown || status === 'confirmed') return '';
  if (!asksWork(message.text) || message.skipped?.length) return '';
  if ([...state.draft?.items ?? [], ...currentVersion(state)?.items ?? []].some(item => item.from === message.ref)) return '';
  return status;
}

function reminderText(session, agent) {
  const row = pace.get(session);
  if (row === undefined) {
    const preview = previewOf(session, agent);
    if (preview?.ref === undefined) return '';
    const message = preview.state.messages.find(item => item.ref === preview.ref);
    const status = message === undefined ? '' : reminderStatus(preview.state, message);
    return status === '' ? '' : `Before your first tool call: the user's latest message is not on the task card. ${reminderTail}`;
  }
  if (row.shown >= 2) return '';
  const state = read(session);
  const message = state.messages.find(item => item.ref === row.ref);
  const status = message === undefined ? '' : reminderStatus(state, message);
  if (status === '') return '';
  row.shown += 1;
  const lead = row.steps === 0 ? `Before your first tool call: the user's latest message ${message.ref} is not on the task card.`
    : `The user's latest message ${message.ref} is still not on the task card.`;
  return `${lead} ${reminderTail}`;
}

const REGISTER_ATTEMPTS = 4;
const REGISTER_BACKOFF_MS = 120;

export async function install(ctx, records_ = sessionRecords, options = {}) {
  const appendPluginRecord = await records_();
  const retry = { attempts: REGISTER_ATTEMPTS, backoffMs: Number.isFinite(options.installRetryMs) ? options.installRetryMs : REGISTER_BACKOFF_MS,
    onRetry: (error, attempt, attempts, wait) => ctx.logger?.warn?.('Deeper PTC: the task projection did not register (attempt %d/%d: %s); retrying in %d ms', attempt, attempts, error.message, wait) };
  const projection = await registerProjection(ctx, { key: TASK_KEY, stateVersion: 3, stateSchema: { parse: parseTask },
    init: header => ({ ...blankTask(), ...isSubagentSession({ header }) ? { delegated: true } : {} }), apply: foldTask,
    wire: { viewSchema: { parse: value => value }, view: taskView, summary: false } }, retry);
  // Conversations from before 2.8.2: their task brief stays readable, never in force.
  let legacy;
  try {
    legacy = await registerProjection(ctx, { key: BRIEF_KEY, stateVersion: 9, stateSchema: { parse: parseBrief },
      init: header => ({ ...blankBrief(), ...isSubagentSession({ header }) ? { delegated: true } : {} }), apply: foldBrief,
      wire: { viewSchema: { parse: parseBriefView }, view: state => ({ ...briefView(state), legacy: true }), summary: false } });
  } catch (error) { ctx.logger?.warn?.('Deeper PTC: earlier task briefs are not shown (%s)', error.message); }
  const enabled = () => { try { return options.enabled?.() !== false; } catch { return true; } };
  const api = {
    ctx, enabled,
    read: session => projection.stateOf(session) ?? blankTask(),
    append: (session, record) => appendPluginRecord(session, TASK_EVENT, record),
    legacy: session => legacy?.stateOf(session),
  };
  bindRuntime(ctx, taskRuntime, { api });
  ctx.effect(() => registerTaskHandlers(), 'Deeper PTC: task card handlers');

  ctx.effect(() => ctx.on('session/event', (session, event) => {
    if (event?.type === 'user/message' || event?.type === 'step/end' || event?.type === 'turn/end') claimPreview.delete(session);
    if (event?.type === 'user/message' && isUserChat(event.data) && Number.isSafeInteger(event.seq)) pace.set(session, { ref: `m${event.seq}`, steps: 0, shown: 0 });
    else if (event?.type === 'assistant/message') { const row = pace.get(session); if (row) row.steps += 1; }
  }));

  // Condensing rewrites a user message in the model's history, so it waits for the request right
  // after a compaction, when the rewrite costs no cached prefix (lib/context/context-modules.mjs).
  if (options.modules?.onRebase) ctx.effect(() => options.modules.onRebase(async ({ session }) => {
    try { if (enabled() && options.main?.(session)) await condense(api, session); }
    catch (error) { ctx.logger?.warn?.('Deeper PTC: condensing failed (%s)', error.message); }
  }));
}

/** Replace the messages the confirmed card fully accounts for with a stub naming its items. */
export async function condense(api, session) {
  const state = api.read(session);
  const version = currentVersion(state);
  if (!version || taskStatus(state) === 'pending') return;
  const visible = new Set(Array.isArray(session.surface?.nodes) ? session.surface.nodes : []);
  let changed = false;
  const messages = [];
  for (const message of state.messages) {
    const eligible = !message.condensed && !message.card && visible.has(message.seq) && activeMessages(state).includes(message)
      && version.items.some(item => item.from === message.ref) && coverage(message, version.items).unfiled.length === 0;
    if (!eligible) { messages.push(message); continue; }
    const stub = await buildMessage(stubText(state, message), { kind: 'deeper-ptc-task-stub', form: 'notice', summary: `任务卡替身 · ${message.ref}` });
    const event = session.append('user/message', { ...stub, id: stub.id ?? randomUUID() }, { surfaceOp: { op: 'replace', startSeq: message.seq, endSeq: message.seq }, sourceEventSeqs: [message.seq] });
    messages.push({ ...message, condensed: true, stubSeq: event.seq });
    changed = true;
  }
  if (changed) await api.append(session, records.marks(messages));
}
