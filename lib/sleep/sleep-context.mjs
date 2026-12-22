// Runtime for deep sleep mode (lib/sleep/sleep-state.mjs).
//
// - The side-panel switch is the `deeper-ptc-sleep` command. Flipping it never wakes the model: the
//   notice waits behind the user's next valid interaction (lib/interaction/outbox.mjs).
// - Once the task card is confirmed, the model posts the deep sleep confirmation card
//   (task action=sleep). The user's "start" on it begins the run; nothing else does.
// - While the run goes, the task continues by itself (lib/tasks/continuation.mjs) up to the card's
//   round budget, and the tools that ask the user are refused: the model decides within the card.
// - The rules are a system prompt section while the switch is on (frozen between compactions like
//   every section); the run's state is a runtime part.

import { isDeepPtcSession } from '../core/session-preset.mjs';
import { isSubagentSession } from '../interaction/subagent-interaction.mjs';
import { registerPart } from '../context/context-parts.mjs';
import { bindRuntime, registerProjection, sessionRecords, startLayer } from '../core/layer.mjs';
import { coded, NO_SESSION, WRONG_MODE, quote } from '../cards/model-view.mjs';
import { postCard } from '../cards/card-tools.mjs';
import { registerHandler } from '../interaction/ledger.mjs';
import { outboxRuntime } from '../interaction/outbox.mjs';
import { CHANNELS } from '../interaction/sources.mjs';
import { taskRuntime } from '../tasks/task-tool.mjs';
import { deepSleepNoAskDenial } from '../tasks/task-denials.mjs';
import { installRecovery } from './recovery.mjs';
import { currentVersion, taskStatus } from '../tasks/task-state.mjs';
import * as sleepQuota from '../creative/sleep-virtual-quota.mjs';
import { DEFAULT_ROUNDS, SLEEP_CONFIRM, readSleepConfirmInput } from './sleep-body.mjs';
import { DEFAULT_USES, MAX_USES } from './sleep-uses.mjs';
import { DEFAULT_WAIT_MINUTES, MAX_WAIT_MINUTES } from './sleep-limits.mjs';
import { SLEEP_COMMAND, SLEEP_EVENT, SLEEP_KEY, blankSleep, foldSleep, parseSleepState, records, runCap } from './sleep-state.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { registerPanelCommand } from '../core/command-bridge.mjs';

export const name = 'deeper-ptc-deep-sleep';

/** Read by other layers (the skill card skips its question during a run). */
export const sleepRuntime = { read: () => blankSleep() };

const SECTION_NAME = 'deeper-ptc:deep-sleep';
const SECTION_ORDER = promptOrder(SECTION_NAME);
const STATE_ORDER = 126;
// Asking is the question kind of the one card tool; a display card still shows results mid-run.
const ASKS = new Set(['ask_user_question']);
const isAsk = exec => ASKS.has(exec.name) || (exec.name === 'ui_card' && exec.arguments?.kind === 'question');

export const SLEEP_RULES = [
  '# Deep sleep mode is on',
  'The user turned this on in the side panel and is stepping away. The task card is still the plan: ask, file and confirm it as usual while the user is here.',
  `- Once the task card is confirmed, post the deep sleep confirmation card with task action=sleep: summaryRows state the goal, the route, the constraints, the acceptance and the deliverable; rounds is the round budget (default ${DEFAULT_ROUNDS}); waitMinutes is how long the next round waits for running jobs or subagents before continuing (default ${DEFAULT_WAIT_MINUTES}, at most ${MAX_WAIT_MINUTES}); quota asks for virtual DSH uses (default ${DEFAULT_USES}, request 3x your estimate, at most ${MAX_USES}). Only the user's "start" on that card begins the run.`,
  '- While the run goes, the conversation continues by itself. Do not ask: decide every new question within the card\'s goals and constraints, prefer the smallest reversible option, and note each decision in your progress. Each round begins by reviewing the remaining task-card items with the last round\'s evidence, then does the next unfinished step only; do not redo finished items or re-dispatch work whose job or subagent has already finished. Verify each item before you mark it done. Never burn rounds retrying the same failing command or hypothesis—after two failed attempts on the same approach, stop, re-read full errors/source, and pivot; never weaken or skip tests to turn CI green. If an item cannot be met or lacks authorization, post task action=adjust with blocked:true; it waits for the user.',
  '- If a background job you started or a subagent you delegated is still running, the next round waits for it automatically and resumes after it finishes: end your turn instead of polling or starting duplicate work, and read its result in the next round.',
  '- Stop only for a destructive or irreversible action the user has not authorized, and say exactly what you need.',
  '- If the user writes, the run is void: the task card stays confirmed. Settle any real scope change with task action=adjust, then post a new deep sleep confirmation card to start again.',
  '- Finish with task action=complete only after re-running verification on the final code and auditing git status/diff, then write the closing summary: the outcome, exact commands and observed evidence, the files or commits, and what the user should review.',
].join('\n');

function stateLine(state, task) {
  if (!state.on) return '';
  if (state.phase === 'running') {
    const waiting = Array.isArray(state.wait?.names) && state.wait.names.length > 0 ? ` Waiting for ${state.wait.names.join(', ')} before the next round.` : '';
    return `Deep sleep: the run on task card v${state.run.taskVersion} is going (round budget ${state.run.roundBudget}).${waiting} Decide within the card; do not ask.`;
  }
  const status = taskStatus(task);
  const tail = state.ended === 'changed' ? 'Task version changed. Ask for fresh sleep confirmation before continuing unattended. '
    : state.ended === 'void' ? 'The user wrote, so the last run is void. ' : state.phase === 'done' ? 'The last run finished. ' : '';
  return `Deep sleep: switched on, no run going. ${tail}${status === 'confirmed' ? 'The task card is confirmed: post the deep sleep confirmation card (task action=sleep).' : 'Confirm the task card first, then post the deep sleep confirmation card (task action=sleep).'}`;
}

/** @param options - `{ enabled }`: the settings switch (the feature tree). */
export function apply(ctx, { enabled = () => true } = {}) {
  const on = () => { try { return enabled() !== false; } catch { return true; } };
  const main = session => !!session && !isSubagentSession(session) && isDeepPtcSession(ctx, session);
  const read = session => sleepRuntime.read(session);
  // Asking would stop an unattended run: the model decides instead.
  ctx.on('tools/pre-execute', (exec, next) => {
    const session = exec.agent?.session;
    if (!on() || !main(session) || !(isAsk(exec) || (exec.name === 'task' && exec.arguments?.action === 'ask'))) return next();
    let state;
    try { state = read(session); } catch { return next(); }
    return state.phase === 'running' ? {
      kind: 'deny',
      reason: deepSleepNoAskDenial(exec),
    } : next();
  });
  // A restart may retry an unfinished turn, never reset the budget or approve a new task (2.9.1).
  if (typeof ctx.on === 'function') installRecovery(ctx, {
    main,
    enabled: on,
    sleep: read,
    task: session => { try { return taskRuntime.api?.read(session); } catch { return undefined; } },
  });
  void startLayer(ctx, { name: 'deeper-ptc-sleep-layer', inject: ['sessionProjections', 'commands', 'systemPrompt'],
    apply: child => install(child, sessionRecords, { enabled: on, main }) }, 'Deeper PTC: deep sleep mode is off (%s)');
}

export async function install(ctx, records_ = sessionRecords, { enabled = () => true, main = () => true } = {}) {
  const appendPluginRecord = await records_();
  const schema = { parse: parseSleepState };
  const projection = await registerProjection(ctx, { key: SLEEP_KEY, stateVersion: 7, stateSchema: schema,
    init: () => blankSleep(), apply: foldSleep, wire: { viewSchema: schema, view: state => state, summary: false } });
  const read = session => projection.stateOf(session) ?? blankSleep();
  const append = (session, record) => appendPluginRecord(session, SLEEP_EVENT, record);
  const normalizeWait = names => (Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && name.trim() !== '')
    .slice(0, 8).map(name => name.trim().slice(0, 80));
  const setWait = async (session, names) => {
    if (!enabled() || !main(session)) return;
    const state = read(session);
    if (state.phase !== 'running') return;
    const next = normalizeWait(names);
    const before = state.wait?.names ?? [];
    if (next.length === before.length && next.every((name, index) => name === before[index])) return;
    await append(session, records.wait(next, Date.now()));
  };
  bindRuntime(ctx, sleepRuntime, { read, setWait }, { read: () => blankSleep(), setWait: undefined });

  // task action=sleep: the confirmation card, built from the confirmed task.
  const hooks = {
    async confirm(exec, args) {
      const session = exec.agent.session;
      if (!enabled() || !read(session).on) throw new Error('Deep sleep mode is off in this conversation; the user turns it on in the side panel.');
      const rows = Array.isArray(args.summaryRows) ? args.summaryRows : [];
      const parsed = readSleepConfirmInput({ title: args.title || '开始深度睡眠？', task: args.version.v, rows, rounds: args.rounds, waitMinutes: args.waitMinutes, quota: args.quota });
      if (parsed.issues) throw new Error(parsed.issues.join('; '));
      const { version, next } = await postCard(exec, undefined, parsed.card);
      return { card: version.id, status: 'posted, waiting for the user to start the run', next };
    },
  };
  bindRuntime(ctx, taskRuntime, { sleep: hooks }, { sleep: undefined });

  ctx.effect(() => registerHandler(SLEEP_CONFIRM, { async answer({ session, version: card, answer }) {
    if (answer.decision !== 'start') {
      return { text: `[Card answer: ${card.id} ${quote(card.title)}] The user did not start the run${answer.note ? `: ${quote(answer.note)}` : '.'} Revise what they ask (adjust the task card if it changes), then post a new deep sleep confirmation card.`,
        event: 'declined', summary: `深度睡眠 · 未开始 · ${card.title}` };
    }
    const task = taskRuntime.api?.read(session);
    const version = task && currentVersion(task);
    if (!read(session).on) throw new Error('Deep sleep mode was switched off. / 深度睡眠已关闭。');
    if (!version || version.v !== card.task || taskStatus(task) !== 'confirmed') {
      throw new Error('The task card changed since this card was posted; ask the model to confirm it again. / 任务卡已变化，请让模型重新确认。');
    }
    const waitMinutes = answer.waitMinutes ?? card.waitMinutes ?? DEFAULT_WAIT_MINUTES;
    await append(session, records.start({ task: card.task, rounds: card.rounds, from: task.rounds, card: card.id, waitMinutes, at: Date.now() }));
    const started = read(session);
    if (started.phase !== 'running' || started.run?.taskVersion !== card.task) {
      throw new Error('The deep sleep run could not be started. / 深度睡眠未能开始，请重试或重新开关深度睡眠。');
    }
    sleepQuota.begin(session);
    if (answer.quota !== undefined) sleepQuota.grant(session, answer.quota);
    return { text: `[Card answer: ${card.id} ${quote(card.title)}] The user started the deep sleep run on task card v${card.task} (round budget ${card.rounds}, wait limit ${waitMinutes} min). Work without asking; the conversation continues by itself.`,
      event: 'started', details: { rounds: card.rounds }, summary: `深度睡眠 · 开始运行 · ${card.title}` };
  } }), 'Deeper PTC: deep sleep card');

  registerPanelCommand(ctx, { name: SLEEP_COMMAND, recordInput: false,
    description: '深度睡眠模式的开关与状态 / Toggle deep sleep mode and read its state',
    handler: request => runCommand(ctx, request, { read, append, enabled }) });

  ctx.effect(() => ctx.systemPrompt.section({ name: SECTION_NAME, order: SECTION_ORDER, interpolate: false,
    text: ({ agent }) => enabled() && main(agent?.session) && read(agent.session).on ? SLEEP_RULES : '' }), 'Deeper PTC: deep sleep rules');
  registerPart(ctx, { name: 'deeper-ptc:deep-sleep', title: 'Deep sleep mode', order: STATE_ORDER, interpolate: false,
    text: ({ agent }) => {
      if (!enabled() || !main(agent?.session)) return '';
      try { return stateLine(read(agent.session), taskRuntime.api?.read(agent.session) ?? { versions: [], messages: [] }); } catch { return ''; }
    } });
  // The run's virtual DSH quota ends with the run, however it ends.
  const running = new Set();
  ctx.on('session/event', session => {
    let phase;
    try { phase = read(session).phase; } catch { return; }
    if (phase === 'running') running.add(session.id);
    else if (running.delete(session.id)) sleepQuota.finish(session);
  });
}

const PHASE_LABELS = { off: '已关闭', idle: '已开启', running: '无人值守运行中', done: '运行已结束' };

function parseCommand(rawInput) {
  const raw = String(rawInput ?? '').trim();
  if (raw === '') return 'toggle';
  if (['on', 'off', 'status', 'toggle'].includes(raw)) return raw;
  try {
    const value = JSON.parse(raw);
    const wanted = typeof value?.action === 'string' ? value.action : value?.on === true ? 'on' : value?.on === false ? 'off' : 'toggle';
    if (['on', 'off', 'status', 'toggle'].includes(wanted)) return wanted;
  } catch { /* plain words were tried first */ }
  return undefined;
}

async function runCommand(ctx, request, { read, append, enabled }) {
  const agent = request.agent;
  const session = agent?.session;
  if (!session) return { kind: 'error', text: NO_SESSION };
  if (!isDeepPtcSession(ctx, session)) return { kind: 'error', text: WRONG_MODE };
  const action = parseCommand(request.rawInput);
  if (action === undefined) return { kind: 'error', text: 'Use on, off or status. / 请使用 on、off 或 status。' };
  const state = read(session);
  const label = state => coded('sleep:' + state.phase, PHASE_LABELS[state.phase] ?? state.phase);
  if (action === 'status') return { kind: 'success', text: label(state) };
  const next = action === 'on' ? true : action === 'off' ? false : !state.on;
  if (next === state.on) return { kind: 'success', text: label(state) };
  if (next && !enabled()) return { kind: 'error', text: 'Deep sleep mode is turned off in the Deeper PTC settings. / 深度睡眠模式已在Deeper PTC 设置中关闭，请先在设置里打开。' };
  await append(session, records.toggle(next, Date.now()));
  // The switch alone never starts a turn: the notice travels behind the user's next valid interaction.
  await outboxRuntime.notify?.(agent, CHANNELS.toggle, next
    ? 'The user switched deep sleep mode on. Once the task card is confirmed, post the deep sleep confirmation card (task action=sleep).'
    : 'The user switched deep sleep mode off. Any unattended run has ended; work with the user as usual.',
  next ? '深度睡眠已开启' : '深度睡眠已关闭', { wake: false, key: 'deep-sleep-switch' });
  return { kind: 'success', text: coded(next ? 'sleep:on' : 'sleep:off', next ? '深度睡眠模式已开启。' : '深度睡眠模式已关闭。') };
}
