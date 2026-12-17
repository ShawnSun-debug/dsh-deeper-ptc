// Pure reading and delivery planning for the context tool: which messages a write invalidates
// (lib/context/context-tool.mjs turns the plan into op results and applies it).
import { blankContext, droppedMessage, earlierMessage, noteMessage, NOTE_KIND } from './context-notes.mjs';

/** Rough prose/code density. The estimate says so in `cacheEstimate`; CJK is nearer 1.5. */
export const CHARS_PER_TOKEN = 4;

export const visibleRows = session => (session?.surface?.nodes ?? []).map(seq => {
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

/** The cache cost a plan pays, from its earliest rewritten message. */
export function planCost(session, plan) {
  if (!plan.changes.length) return { cacheInvalidated: 0, cacheInvalidatedChars: 0,
    cacheEstimate: 'No message in the visible history changes, so nothing in the cached prefix is re-encoded.' };
  const seq = plan.changes[0].seq;
  const cost = estimateInvalidation(session, seq);
  return { cacheInvalidated: cost.tokens, cacheInvalidatedChars: cost.chars, cacheEstimate: cost.basis };
}
