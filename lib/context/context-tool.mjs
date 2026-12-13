// The `context` tool: the model manages its own context notes.
//
// What it may change: only the notes this tool owns (`deeper-ptc:context:*`). Everything else in the
// context — the host's system prompt, this plugin's runtime parts (task card, project cards, mode
// state, reminders), the conversation — is read-only, because the code that owns those segments
// would not know about a model's edit.
//
// What it costs: a note is one conversation message. Appending one writes after the current history,
// so the provider's cached prefix is untouched (`cacheInvalidated: 0`). Dropping, restoring and
// replacing a note change bytes the model already read, so the provider must encode that message and
// everything after it again; the tool reports that estimate with its basis, and `replace` refuses
// without confirm:true so the model cannot pay that price by accident.
//
// Delivery: writes only change the folded state (lib/context/context-notes.mjs). The request right
// after them (agent/pre-step, the documented window for adjusting history) brings the note messages
// in line with that state: append a missing note, replace a changed or dropped one. Deferring the
// rewrite is what keeps an in-flight request's surface stable.
//
// Compaction: an unpinned note is dropped by the next compaction (the fold marks it inactive), a
// pinned one is delivered again after it. `compact` asks the host's compaction service for one now;
// a host without that service gets an explicit "unavailable" answer rather than a fake success.
import { randomUUID } from 'node:crypto';
import { registerProjection, sessionRecords } from '../core/layer.mjs';
import { blankContext, canonicalName, contextRecord, CONTEXT_EVENT, CONTEXT_KEY, droppedMessage, earlierMessage, foldContext, isOwnName, MAX_NOTE_CHARS, MAX_NOTES, noteMessage, NOTE_KIND, NOTE_PREFIX, parseContext, shortName, STATE_VERSION } from './context-notes.mjs';
import { liveParts } from './context-parts.mjs';

export const CONTEXT_TOOL = 'context';
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
/** Rough prose/code density. The estimate says so in `cacheEstimate`; CJK is nearer 1.5. */
export const CHARS_PER_TOKEN = 4;

const OP_NAMES = ['list', 'append', 'drop', 'restore', 'pin', 'unpin', 'replace', 'compact'];

/** The tool definition, minus the runtime that `execute` needs. */
export const contextTool = {
  name: CONTEXT_TOOL,
  // Deeper PTC's own tool: its full schema stays in the run_code SDK instead of the compact catalog.
  resident: true,
  description: [
    'See and manage the model’s own context notes in this conversation.',
    'list shows every named segment with its source, characters and whether this tool may remove it.',
    'append adds a note that stays across turns; it is appended at the end, so it is the only write that never invalidates the provider’s cached prefix (cacheInvalidated: 0).',
    'drop removes one of this tool’s notes and restore brings it back; pin keeps a note through compaction and unpin lets compaction drop it; replace rewrites a note and needs confirm:true.',
    'compact asks the host to condense the history now (it runs when this turn ends).',
    'Only notes this tool owns (names starting with deeper-ptc:context:) can be changed; the system prompt, other plugins’ segments and the conversation are read-only.',
    'Every write except append reports cacheInvalidated, the estimated tokens of cached prefix the provider must encode again, with its basis in cacheEstimate.',
  ].join(' '),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['op'],
    properties: {
      op: { type: 'string', enum: OP_NAMES, description: 'list, append, drop, restore, pin, unpin, replace or compact.' },
      name: { type: 'string', description: 'The note name. append takes a short label (stored under deeper-ptc:context:); the other note ops take the short or the full own name. Ignored by list and compact.' },
      text: { type: 'string', description: `append and replace: the note text, at most ${MAX_NOTE_CHARS} characters; it is delivered verbatim.` },
      confirm: { type: 'boolean', description: 'replace only: true rewrites the note in place and pays the cache cost. Without it the tool refuses with the estimated cost.' },
      offset: { type: 'number', description: `list: index of the first row, default 0.` },
      limit: { type: 'number', description: `list: rows per page, default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}.` },
    },
  },
  output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
};

/** The registered definition: the static tool plus this conversation's runtime. */
export function contextToolDefinition(runtime) {
  return { ...contextTool, execute: (args, exec) => runtime.execute(args, exec) };
}

// ---------------------------------------------------------------------------------------------------
// Reading the conversation
// ---------------------------------------------------------------------------------------------------

const visibleRows = session => (session?.surface?.nodes ?? []).map(seq => {
  let event;
  try { event = session.eventAt(seq); } catch { return undefined; }
  return event === undefined ? undefined : { seq, event };
}).filter(row => row !== undefined);

/** The message the host will send for one event, when it can render one. */
function rendered(session, event) {
  let message = event?.data;
  try { if (typeof session?.deriveEventMessage === 'function') message = session.deriveEventMessage(event) ?? message; } catch { /* keep the raw data */ }
  return message;
}

/** The text a person would read for one event; JSON text is the fallback for non-message events. */
export function messageText(session, event) {
  const message = rendered(session, event);
  const content = message?.content;
  if (Array.isArray(content) && content.every(block => typeof block?.text === 'string')) return content.map(block => block.text).join('');
  try { return JSON.stringify(message ?? null) ?? ''; } catch { return ''; }
}

/**
 * What a rewrite at `seq` invalidates: that message and every message after it, because a provider's
 * prompt cache is a prefix. Characters are the honest unit; the token figure is a stated conversion.
 */
export function estimateInvalidation(session, seq) {
  const rows = visibleRows(session);
  const start = rows.findIndex(row => row.seq === seq);
  if (start < 0) return { chars: 0, tokens: 0, basis: 'No visible message changes, so nothing in the cached prefix is re-encoded.' };
  let chars = 0;
  for (const row of rows.slice(start)) chars += messageText(session, row.event).length;
  const tokens = Math.ceil(chars / CHARS_PER_TOKEN);
  const after = rows.length - start - 1;
  return {
    chars, tokens,
    basis: `Rewriting a message the model already read means the provider encodes that message and the ${after} message(s) after it again: ${chars} visible characters ≈ ${tokens} tokens at ~${CHARS_PER_TOKEN} characters per token (CJK is nearer 1.5, so the token figure is a floor for non-ASCII text).`,
  };
}

// ---------------------------------------------------------------------------------------------------
// Delivery: the note messages the model reads
// ---------------------------------------------------------------------------------------------------

const noteData = (name, text) => ({ role: 'user', id: randomUUID(), content: [{ type: 'text', text }], source: { kind: NOTE_KIND, name } });

/**
 * What the visible notes should become: append the missing active notes, replace the ones whose
 * message no longer matches the state (dropped, restored, rewritten, compacted), and leave the rest.
 */
export function planNotes(session, state = blankContext()) {
  const carriers = new Map();
  for (const row of visibleRows(session)) {
    const source = row.event?.data?.source;
    if (source?.kind !== NOTE_KIND || typeof source.name !== 'string') continue;
    const rows = carriers.get(source.name) ?? [];
    rows.push({ ...row, text: messageText(session, row.event) });
    carriers.set(source.name, rows);
  }
  const changes = [];
  const appends = [];
  for (const note of state.notes ?? []) {
    const wanted = note.active ? noteMessage(note.name, note.text) : droppedMessage(note.name, { compacted: note.compacted === true });
    const rows = carriers.get(note.name) ?? [];
    if (!rows.length) {
      if (note.active) appends.push(note);
      continue;
    }
    const newest = rows[rows.length - 1];
    if (newest.text !== wanted) changes.push({ name: note.name, seq: newest.seq, text: wanted });
    const mark = earlierMessage(note.name);
    for (const older of rows.slice(0, -1)) if (older.text !== mark) changes.push({ name: note.name, seq: older.seq, text: mark });
  }
  changes.sort((left, right) => left.seq - right.seq);
  return { changes, appends };
}

function applyPlan(session, plan) {
  if (!plan.changes.length && !plan.appends.length) return 0;
  const batch = plan.changes.map(change => ['user/message', noteData(change.name, change.text),
    { surfaceOp: { op: 'replace', startSeq: change.seq, endSeq: change.seq }, sourceEventSeqs: [change.seq] }]);
  for (const note of plan.appends) batch.push(['user/message', noteData(note.name, noteMessage(note.name, note.text)), { surfaceOp: 'append' }]);
  session.append(batch);
  return batch.length;
}

/** Bring the visible note messages in line with the folded state; returns what it did. */
export function reconcileNotes(session, state = blankContext()) {
  // No notes, no message to look for: a conversation that never used the tool pays one array check
  // per step, not a scan of its whole surface.
  if (!state.notes?.length) return { changes: [], appends: [] };
  const plan = planNotes(session, state);
  applyPlan(session, plan);
  return plan;
}

/** The cache cost a plan pays, from its earliest rewritten message. */
export function planCost(session, plan) {
  if (!plan.changes.length) return { cacheInvalidated: 0, cacheInvalidatedChars: 0,
    cacheEstimate: 'No message in the visible history changes, so nothing in the cached prefix is re-encoded.' };
  const seq = plan.changes[0].seq;
  const cost = estimateInvalidation(session, seq);
  return { cacheInvalidated: cost.tokens, cacheInvalidatedChars: cost.chars, cacheEstimate: cost.basis };
}

// ---------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------

const ownRow = note => ({ name: note.name, source: 'context', chars: note.text.length, removable: true,
  pinned: note.pinned === true, active: note.active === true, ...note.compacted === true ? { compacted: true } : {} });

/**
 * Every segment this conversation can name: the tool's own notes, the plugin's runtime parts (task
 * card, project cards, ...), the host's system prompt, and one aggregate for the rest of the history.
 * Only the own notes are removable; the rest is listed so the model can see what it cannot touch.
 */
export function listRows({ agent, session, state, warn }) {
  const rows = visibleRows(session);
  const parts = [];
  try {
    for (const part of liveParts({ agent }, warn)) {
      parts.push({ name: part.name, source: part.name.startsWith('deeper-ptc:') ? 'plugin' : 'host',
        chars: part.text.length, removable: false, pinned: false, active: true });
    }
  } catch (error) { warn?.('runtime parts are unreadable', error); }
  let visibleChars = 0;
  let noteChars = 0;
  let systemChars = 0;
  let system;
  for (const row of rows) {
    const chars = messageText(session, row.event).length;
    visibleChars += chars;
    if (row.event?.type === 'system/message') { system = row; systemChars += chars; continue; }
    if (row.event?.data?.source?.kind === NOTE_KIND) noteChars += chars;
  }
  const host = [];
  if (system) host.push({ name: 'host:system-prompt', source: 'host', chars: systemChars, removable: false, pinned: false, active: true });
  // The parts ride inside the module state records, so the aggregate is what is left once they and
  // the notes' own messages are counted; it is a remainder, never a second count.
  const rest = Math.max(0, visibleChars - systemChars - parts.reduce((sum, part) => sum + part.chars, 0) - noteChars);
  if (rest > 0) host.push({ name: 'conversation', source: 'conversation', chars: rest, removable: false, pinned: false, active: true });
  return { rows: [...(state.notes ?? []).map(ownRow), ...parts, ...host], visibleChars };
}

function clamp(value, min, max, fallback) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.trunc(number))) : fallback;
}

// ---------------------------------------------------------------------------------------------------
// The operations
// ---------------------------------------------------------------------------------------------------

const textOf = value => {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > MAX_NOTE_CHARS) throw new Error(`context: a note is at most ${MAX_NOTE_CHARS} characters; split it, or keep the rest in a file and note where it is.`);
  return text;
};

const ownNames = state => state.notes.length ? state.notes.map(note => shortName(note.name)).join(', ') : 'none yet';

/**
 * The note one op names, or a refusal that says why. Host and other plugins' segments are refused by
 * name, before the alias rule, so `drop task-card` cannot silently create a new note.
 */
function requireOwn(api, session, state, rawName, op) {
  const raw = String(rawName ?? '').trim();
  if (!raw) throw new Error(`context ${op}: name is required (own notes: ${ownNames(state)}).`);
  if (!isOwnName(raw)) {
    const other = listRows({ agent: api.agent, session, state, warn: api.warn }).rows
      .find(row => row.source !== 'context' && (row.name === raw || shortName(row.name) === raw));
    if (other) {
      throw new Error(`context ${op}: "${raw}" is a ${other.source} segment, not one of this tool's notes. The system prompt, other plugins' segments and the conversation are read-only; only names starting with ${NOTE_PREFIX} can be changed (own notes: ${ownNames(state)}).`);
    }
    const alias = canonicalName(raw);
    const note = alias && state.notes.find(row => row.name === alias);
    if (note) return note;
    throw new Error(`context ${op}: no note named "${raw}". This tool's own notes start with ${NOTE_PREFIX}; own notes: ${ownNames(state)}.`);
  }
  const note = state.notes.find(row => row.name === raw);
  if (!note) throw new Error(`context ${op}: no note named "${raw}" (own notes: ${ownNames(state)}).`);
  return note;
}

export function createRuntime(ctx, { projection, record }) {
  const warn = (what, error) => {
    try { ctx.logger?.warn?.('Deeper PTC: %s (%s)', what, error?.message ?? error); } catch { /* logging must never fail a tool */ }
  };
  const stateOf = session => {
    try { return projection.stateOf(session) ?? blankContext(); } catch (error) { warn('context notes are unreadable', error); return blankContext(); }
  };
  const write = (session, op, name, text) => {
    try { record(session, CONTEXT_EVENT, contextRecord(op, name, text)); }
    catch (error) { throw new Error(`context: the note was not saved (${error?.message ?? error})`); }
  };
  const stepState = (state, op, name, text) => foldContext(state, { type: CONTEXT_EVENT, data: contextRecord(op, name, text) });
  return { ctx, stateOf, warn, execute: (args, exec) => run(args, exec, { ctx, stateOf, write, stepState, warn }) };
}

async function run(args, exec, api) {
  const session = exec?.agent?.session;
  if (!session) throw new Error('context: this conversation has no session');
  const state = api.stateOf(session);
  const base = { agent: exec.agent, session, state, warn: api.warn };
  switch (String(args?.op ?? '')) {
    case 'list': return list(args, base);
    case 'append': return append(args, base, api);
    case 'drop': return simple('drop', args, base, api, note => note.active, note => ({ active: false }));
    case 'restore': return simple('restore', args, base, api, note => !note.active, note => ({ active: true }));
    case 'pin':
    case 'unpin': return pin(args, base, api);
    case 'replace': return replace(args, base, api);
    case 'compact': return compact(exec, api);
    default:
      throw new Error(`context: unknown op "${args?.op ?? ''}"; use one of ${OP_NAMES.join(', ')}.`);
  }
}

function list(args, base) {
  const offset = clamp(args?.offset, 0, 1_000_000, 0);
  const limit = clamp(args?.limit, 1, MAX_LIMIT, DEFAULT_LIMIT);
  const { rows, visibleChars } = listRows(base);
  const page = rows.slice(offset, offset + limit);
  return { ok: true, op: 'list', total: rows.length, offset, limit, next: offset + page.length < rows.length ? offset + page.length : null,
    visibleChars, segments: page,
    cacheInvalidated: 0, cacheInvalidatedChars: 0, cacheEstimate: 'Read-only: no conversation message changes.' };
}

function append(args, base, api) {
  const text = textOf(args?.text);
  if (text === undefined) throw new Error('context append: text is required');
  const { state, session } = base;
  // An explicitly bad label is an error, not a silent rename: the model must be able to find the
  // note again by the name it chose.
  const name = canonicalName(args?.name === undefined ? uniqueLabel(state) : args.name);
  if (!name) throw new Error('context append: name must be a short label, not punctuation only');
  const existing = state.notes.find(note => note.name === name);
  if (existing) {
    throw new Error(`context append: the note "${shortName(name)}" already exists (${existing.active ? 'active' : 'dropped'}). ` +
      'Use replace with confirm:true to rewrite it (that costs cached prefix), restore if it was dropped, or append a note under a new name (free).');
  }
  if (state.notes.length >= MAX_NOTES) throw new Error(`context append: this conversation already keeps ${MAX_NOTES} notes; drop one first.`);
  api.write(session, 'append', name, text);
  const plan = planNotes(session, api.stepState(state, 'append', name, text));
  const cost = planCost(session, plan);
  return { ok: true, op: 'append', name, chars: text.length, pinned: false, active: true,
    pendingDelivery: plan.appends.length, rewrites: plan.changes.length,
    ...cost,
    // A note that also replaced a stale carrier is the only append that can cost anything; say so
    // instead of claiming zero.
    ...cost.cacheInvalidated === 0 ? { cacheEstimate: 'Appended as one new message after this tool result: the note is written at the end of the conversation, so the provider’s cached prefix is untouched.' } : {},
  };
}

/** drop and restore differ only in the direction; both write one record and report the rewrite cost. */
function simple(op, args, base, api, changes, patch) {
  const note = requireOwn({ agent: base.agent, warn: api.warn }, base.session, base.state, args?.name, op);
  const next = patch(note);
  const changed = changes(note);
  if (changed) api.write(base.session, op, note.name);
  const state = changed ? api.stepState(base.state, op, note.name) : base.state;
  const plan = planNotes(base.session, state);
  const result = { ok: true, op, name: note.name, changed, ...next, ...planCost(base.session, plan),
    rewrites: plan.changes.length, pendingDelivery: plan.appends.length };
  if (op === 'drop' && changed) result.reclaimedChars = note.text.length;
  if (!changed) result.cacheEstimate = 'Nothing changes: the note is already in that state, so no message is rewritten.';
  return result;
}

function pin(args, base, api) {
  const op = args?.op === 'pin' ? 'pin' : 'unpin';
  const note = requireOwn({ agent: base.agent, warn: api.warn }, base.session, base.state, args?.name, op);
  const pinned = op === 'pin';
  const changed = note.pinned !== pinned;
  if (changed) api.write(base.session, op, note.name);
  return { ok: true, op, name: note.name, pinned, changed,
    cacheInvalidated: 0, cacheInvalidatedChars: 0,
    cacheEstimate: pinned
      ? 'Bookkeeping only: the note stays through the next compaction and is delivered again after it; no message bytes change now, so the cached prefix stays.'
      : 'Bookkeeping only: the note follows the next compaction like any other history; no message bytes change now, so the cached prefix stays.' };
}

function replace(args, base, api) {
  const note = requireOwn({ agent: base.agent, warn: api.warn }, base.session, base.state, args?.name, 'replace');
  const text = textOf(args?.text);
  if (text === undefined) throw new Error('context replace: text is required');
  const next = api.stepState(base.state, 'replace', note.name, text);
  const cost = planCost(base.session, planNotes(base.session, next));
  if (args?.confirm !== true) {
    const price = cost.cacheInvalidated === 0
      ? 'it is not delivered yet, so no cached prefix is affected'
      : `it replaces a message the model already read, so the provider must encode the cached prefix again (${cost.cacheInvalidated} tokens, ${cost.cacheInvalidatedChars} characters)`;
    throw new Error(`context replace: confirming "${shortName(note.name)}" is required because ${price}. ` +
      'Pass confirm:true to pay that cost, or append a note under a new name instead (cacheInvalidated: 0).');
  }
  api.write(base.session, 'replace', note.name, text);
  return { ok: true, op: 'replace', name: note.name, chars: text.length, active: true, ...cost,
    rewrites: planNotes(base.session, next).changes.length };
}

async function compact(exec, api) {
  const unavailable = reason => ({ ok: false, op: 'compact', available: false, reason,
    cacheInvalidated: 0, cacheInvalidatedChars: 0,
    cacheEstimate: 'Nothing is rewritten by this call; the host’s compaction replaces old history with a summary and starts a new cache series of its own.' });
  const compaction = api.ctx.get?.('compaction');
  if (typeof compaction?.compactNow !== 'function') {
    return unavailable('This host mounts no compaction service (ctx.compaction), so the context tool cannot ask for one. Nothing was compacted. The runtime still compacts on its own as the context grows; pinned notes survive that, unpinned notes are dropped with the history it replaces.');
  }
  const agent = exec?.agent;
  if (typeof agent?.whenIdle !== 'function' || typeof agent?.runMaintenance !== 'function') {
    return unavailable('This host’s agent cannot run an idle compaction from a tool call, so nothing was compacted. The runtime compacts on its own as the context grows; pinned notes survive that, unpinned notes are dropped with the history it replaces.');
  }
  // A tool call runs inside a turn: the host refuses a manual compaction while the agent is active
  // (ManualCompactionError "busy"), so this waits for the idle moment after the turn and only then
  // asks. The promise outlives the tool result, and nothing waits on the model for it.
  const job = (async () => {
    await agent.whenIdle();
    return agent.runMaintenance(signal => compaction.compactNow(agent, signal));
  })();
  job.catch(error => api.warn('the requested compaction failed', error));
  return { ok: true, op: 'compact', scheduled: true, runs: 'when this turn ends',
    cacheInvalidated: 0, cacheInvalidatedChars: 0,
    cacheEstimate: 'The compaction itself replaces older history with a summary and starts a new cache series; the host reports the tokens it freed. This call only schedules it, so it rewrites nothing now.',
    note: 'Pinned notes are delivered again after the compaction; unpinned notes are dropped with the history it replaces.' };
}

function uniqueLabel(state) {
  const taken = new Set(state.notes.map(note => shortName(note.name)));
  for (let index = state.notes.length + 1; ; index += 1) {
    const label = `note-${index}`;
    if (!taken.has(label)) return label;
  }
}

// ---------------------------------------------------------------------------------------------------
// Installation
// ---------------------------------------------------------------------------------------------------

/**
 * Register the projection, the tool and the delivery step.
 * @param options - `record`: the plugin-record writer (tests inject one); `projection`: skip the
 *   registration and use this one.
 */
export async function installContextTool(ctx, options = {}) {
  const record = options.record ?? await sessionRecords();
  const projection = options.projection ?? await registerProjection(ctx, {
    key: CONTEXT_KEY, stateVersion: STATE_VERSION, stateSchema: { parse: parseContext },
    init: blankContext, apply: foldContext,
    wire: { viewSchema: { parse: parseContext }, view: state => state, summary: false },
  });
  const runtime = createRuntime(ctx, { projection, record });
  ctx.effect(() => ctx.tools.register(contextToolDefinition(runtime)), 'Deeper PTC: context tool');
  // The documented place to adjust history: the request after a write, before the provider is called.
  ctx.on('agent/pre-step', async (payload, next) => {
    const session = payload?.agent?.session;
    if (session) {
      try { reconcileNotes(session, runtime.stateOf(session)); }
      catch (error) { runtime.warn('the context notes were not brought up to date', error); }
    }
    return next();
  });
  return runtime;
}
