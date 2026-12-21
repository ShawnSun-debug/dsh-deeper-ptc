// What the user says to a subagent directly reaches its parent as an internal card: a record in the
// parent's log that enters the parent's context and is never drawn in the chat.
//
// - The subagent files it: `task report` with the user's instructions as checkable items.
// - If it does not within two steps, waits for the user on a card, or ends its turn first, the user's
//   words are passed on as they are, so the parent always learns about them in time.
// - Every live ancestor receives the card; one that is not loaded receives it when it next runs.

import { LEDGER_EVENT as CARDS_EVENT } from './ledger-state.mjs';
import { isSubagentSession } from './subagent-interaction.mjs';
import { hasDirectInput, ownSince } from './subagent-direct.mjs';
import { bindRuntime, registerProjection, sessionRecords, startLayer } from '../core/layer.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { registerPart } from '../context/context-parts.mjs';
import { CARD_SOURCE, quote } from '../cards/model-view.mjs';
import { messageText } from '../tasks/task-brief.mjs';
import { agentOf, labelOf } from './host-agents.mjs';

export const INTERVENTION_EVENT = 'plugin:dsh-deeper-ptc/intervention';
export const INTERVENTION_KEY = 'deepPtcInterventions';
const CONTEXT_ORDER = 127;
const REMINDER_ORDER = 128;
// Internal cards kept in the parent's context; older ones stay in the log.
const KEEP = 6;
const MAX_WORDS = 1200;
const FALLBACK_STEPS = 2;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// What the user chose, without the model-view scaffolding around it.
const answerOnly = text => text.split('\n').filter(line => /^\w+ = /u.test(line)).join('\n') || text;
const clip = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export const blankInterventions = () => ({ v: 1, next: 1, cards: [] });

const wordKey = word => JSON.stringify([word?.text ?? '', word?.card === true]);

/** Fold internal cards in the parent's log; a fork keeps its own list only. */
export function foldInterventions(state, event) {
  if (event?.type !== INTERVENTION_EVENT || !isRecord(event.data) || event.data.v !== 1 || event.seq < (state.own ?? 0)) return state;
  const { v: _v, ...card } = event.data;
  if (typeof card.child !== 'string' || !Array.isArray(card.words)) return state;
  // One batch (child + key) keeps one report card; a raw pass-on only adds words that report did not
  // carry yet, so a partial report followed by the fallback never repeats the user's words.
  const sameBatch = row => row.child === card.child && row.key === card.key;
  let shown = card;
  let cards;
  if (card.auto) {
    const reported = state.cards.filter(row => sameBatch(row) && !row.auto);
    if (reported.length > 0) {
      const seen = new Set(reported.flatMap(row => (row.words ?? []).map(wordKey)));
      const words = card.words.filter(word => !seen.has(wordKey(word)));
      if (words.length === 0) return state;
      shown = { ...card, words };
    }
    cards = state.cards.filter(row => !(row.auto && sameBatch(row)));
  } else {
    cards = state.cards.filter(row => !sameBatch(row));
  }
  return { ...state, next: state.next + 1, cards: [...cards, { ...shown, id: `I${state.next}` }].slice(-KEEP) };
}

function parse(value) {
  if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.cards)) throw new Error('Invalid Deeper PTC interventions');
  return value;
}

/** The parent's view of the internal cards. */
export function interventionText(state) {
  if (!state?.cards?.length) return '';
  const lines = ['Internal cards: the user wrote to your subagents directly. These are the user’s words with full authority; the chat does not show these cards.',
    'Take them into account now: update the task card (task action=file, or adjust on a confirmed card), your plan and other subagents where they change scope, constraints or acceptance. Do not ask the user to repeat them, and do not undo them.'];
  for (const card of state.cards) {
    lines.push(`[${card.id}] subagent ${card.label ? `${quote(card.label)} ` : ''}${card.child}${card.title ? ` — ${card.title}` : ''}`);
    for (const words of card.words) lines.push(`  ${words.card ? 'card answer' : 'user'}: ${quote(words.text)}`);
    for (const item of card.items ?? []) lines.push(`  - ${item.section}: ${item.text}`);
    if (card.summary) lines.push(`  subagent: ${card.summary}`);
    if (card.auto) lines.push('  (passed on as written; the subagent has not organized it yet)');
  }
  return lines.join('\n');
}

/** The runtime task action=report uses; set once the layer is installed. */
export const interventionRuntime = { report: undefined };

export function apply(ctx, options = {}) {
  return startLayer(ctx, { name: 'deeper-ptc-interventions', inject: ['sessionProjections', 'systemPrompt'], apply: child => install(child, options.records ?? sessionRecords) },
    'Deeper PTC: direct messages to subagents are not passed to the parent (%s)');
}

export async function install(ctx, records = sessionRecords) {
  const append = await records();
  const projection = await registerProjection(ctx, { key: INTERVENTION_KEY, stateVersion: 1, stateSchema: { parse },
    init: (_header, inherited) => ({ ...blankInterventions(), own: Number(inherited ?? 0) }), apply: foldInterventions });
  // Per subagent: the user's words not yet reported, and the model steps since the first of them.
  const open = new WeakMap();
  // Cards for an ancestor that is not loaded, by session id.
  const waiting = new Map();
  const flushing = new Set();
  const parentOf = session => session?.header?.parentSession;

  async function store(id, card) {
    const session = agentOf(ctx, id)?.session;
    if (session === undefined) {
      const queued = [...waiting.get(id) ?? [], card];
      waiting.set(id, queued.slice(-QUEUE_LIMIT));
      return;
    }
    await append(session, INTERVENTION_EVENT, card);
  }
  async function flush(session) {
    const cards = waiting.get(session.id);
    if (cards === undefined || flushing.has(session.id)) return;
    flushing.add(session.id);
    try {
      while (cards.length > 0) {
        await append(session, INTERVENTION_EVENT, cards[0]);
        cards.shift();
      }
      if (waiting.get(session.id) === cards) waiting.delete(session.id);
    } finally {
      flushing.delete(session.id);
    }
  }
  function ancestors(session) {
    const out = [];
    for (let id = parentOf(session); typeof id === 'string' && !out.includes(id) && out.length < 8; id = parentOf(agentOf(ctx, id)?.session)) out.push(id);
    return out;
  }

  async function send(session, row, filed = {}) {
    const card = { v: 1, child: session.id, ...labelOf(session) ? { label: labelOf(session) } : {}, key: row.key, words: row.words, ...filed };
    const signature = JSON.stringify({ words: row.words, ...filed });
    row.sent ??= new Map();
    let failures = 0;
    for (const id of ancestors(session)) {
      // A retry after a partial failure only repeats the ancestors that did not receive this card.
      if (row.sent.get(id) === signature) continue;
      // A fresh snapshot per record: the log keeps its own copy.
      try { await store(id, structuredClone(card)); row.sent.set(id, signature); }
      catch (error) { failures += 1; ctx.logger?.warn?.('Deeper PTC: an internal card did not reach %s (%s)', id, error?.message); }
    }
    return failures === 0;
  }
  async function passOn(session, row) {
    if (row.passed === row.total) return true;
    if (row.passing === row.total) return row.passingPromise ?? false;
    // Advance only after every ancestor accepted the card, so a failed append is retried on the
    // next event instead of silently dropping the user's words.
    row.passing = row.total;
    row.passingPromise = (async () => {
      try {
        const delivered = await send(session, row, { auto: true });
        if (delivered) { row.passed = row.total; row.failedPass = undefined; }
        else row.failedPass = row.total;
        return delivered;
      } finally { row.passing = undefined; row.passingPromise = undefined; }
    })();
    return row.passingPromise;
  }
  const QUEUE_LIMIT = 12;

  // The session's append guard is still held while session/event callbacks run: defer writes.
  const defer = (fn, label) => queueMicrotask(() => { void fn().catch(error => ctx.logger?.warn?.('Deeper PTC: %s (%s)', label, error?.message)); });

  ctx.effect(() => ctx.on('session/event', (session, event) => {
    if (waiting.has(session.id)) defer(() => flush(session), 'internal cards not stored');
    if (!isSubagentSession(session) || !isDeepPtcSession(ctx, session) || event?.seq < ownSince(session)) return;
    const row = open.get(session);
    // A pass-on that failed while the turn was ending is retried on the next event for this session.
    if (row !== undefined && row.failedPass === row.total && event.type !== 'turn/end') {
      defer(async () => {
        if (await passOn(session, row) && row.ended && open.get(session) === row) open.delete(session);
      }, 'internal card pass-on failed');
    }
    if (event.type === 'user/message') {
      const card = event.data?.source?.kind === CARD_SOURCE;
      if (!hasDirectInput(event) && !card) return;
      const text = clip(card ? answerOnly(messageText(event.data)) : messageText(event.data), MAX_WORDS);
      if (text === '') return;
      const total = (row?.total ?? 0) + 1;
      const words = [...row?.words ?? [], { text, ...card ? { card: true } : {} }].slice(-8);
      open.set(session, { key: row?.key ?? `m${event.seq}`, steps: row?.steps ?? 0, passed: row?.passed ?? 0,
        reported: row?.reported, total, words, sent: row?.sent, failedPass: row?.failedPass });
    } else if (row !== undefined && event.type === CARDS_EVENT && event.data?.op === 'show') {
      defer(() => passOn(session, row), 'internal card pass-on failed');
    } else if (row !== undefined && event.type === 'assistant/message') {
      row.steps += 1;
      if (row.steps >= FALLBACK_STEPS) defer(() => passOn(session, row), 'internal card pass-on failed');
    } else if (row !== undefined && event.type === 'turn/end') {
      row.ended = true;
      defer(async () => {
        if (await passOn(session, row) && open.get(session) === row) open.delete(session);
      }, 'internal card pass-on failed');
    }
  }));
  ctx.effect(() => ctx.on('session/disposed', session => {
    waiting.delete(session.id);
  }), 'Deeper PTC: queued internal cards');

  registerPart(ctx, { name: 'deeper-ptc:interventions', title: 'What the user told your subagents', order: CONTEXT_ORDER, required: true, interpolate: false, text: ({ agent }) => {
    try { return isDeepPtcSession(ctx, agent?.session) ? interventionText(projection.stateOf(agent.session)) : ''; } catch { return ''; }
  } });
  registerPart(ctx, { name: 'deeper-ptc:report-intervention', title: 'Report to the parent', order: REMINDER_ORDER, text: ({ agent }) => {
    const row = agent?.session && open.get(agent.session);
    return row && row.reported !== row.total
      ? 'The user wrote to you directly. Before your next other tool call, tell the parent with task action=report (or send_message when you have no task tool): title, the user’s instructions as items (quote their words), and summary (how it changes your assignment and what you will do). Then follow the user.' : '';
  } });

  const runtime = {
    /** task action=report, called by the subagent. */
    async report(session, { title, items, summary }) {
      const row = open.get(session);
      if (row === undefined) throw new Error('There is no new message from the user in this conversation to report.');
      const delivered = await send(session, row, { ...title ? { title } : {}, ...items.length ? { items } : {}, ...summary ? { summary } : {} });
      if (!delivered) throw new Error('The report could not be delivered to the parent conversation. Try again. / 汇报未能送到父对话，请重试。');
      row.reported = row.total;
      row.passed = row.total;
      row.failedPass = undefined;
      if (row.ended && open.get(session) === row) open.delete(session);
      return { reported: ancestors(session).length, words: row.total };
    },
  };
  bindRuntime(ctx, interventionRuntime, { report: runtime.report });
}
