// The `context` tool's own notes: reminders the model keeps in its conversation.
//
// A note is one appended conversation message, not a systemPrompt.section: a section lives in the
// system prompt, and changing one re-sends that whole cached prefix (lib/context/prompt-baseline.mjs
// exists to avoid exactly that). A message can be appended for free and replaced later at a price,
// which is what lib/context/context-tool.mjs reports as `cacheInvalidated`.
//
// The state is folded from plugin records (like the tool state and the task card), so every
// conversation owns its own notes and a restart replays the model's decisions instead of trusting
// memory. The delivered messages are the context; this state says which message carries which note.
//
// Compaction ends a note's life unless the model pinned it (or a person used the side panel): the
// checkpoint already replaced that history, so a note that survived silently would grow the
// conversation forever. A pinned note is re-appended after the compaction instead.
import { escapeClose } from './context-diff.mjs';

export const CONTEXT_EVENT = 'plugin:dsh-deeper-ptc/context-notes';
export const CONTEXT_KEY = 'deepPtcContextNotes';
export const STATE_VERSION = 1;
/** Every note this tool owns carries this prefix; everything else in the context is read-only. */
export const NOTE_PREFIX = 'deeper-ptc:context:';
/** The source kind of a delivered note, so its message can be found again from the surface. */
export const NOTE_KIND = 'deeper-ptc-context-note';
/** One note is a reminder, not a document: the cap keeps one tool call from flooding the context. */
export const MAX_NOTE_CHARS = 4_000;
export const MAX_NOTES = 24;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const seqOf = (state, event) => Number.isSafeInteger(event?.seq) ? event.seq : (state.at ?? 0) + 1;

/** The short form the model reads in messages; the full name is what the tool takes. */
export const shortName = name => String(name).startsWith(NOTE_PREFIX) ? String(name).slice(NOTE_PREFIX.length) : String(name);

export const isOwnName = name => typeof name === 'string' && name.startsWith(NOTE_PREFIX) && name.length > NOTE_PREFIX.length;

/**
 * The canonical own name for one argument: `plan` and `deeper-ptc:context:plan` name the same note.
 * A caller that passes another plugin's name gets that name back untouched, so lookups can tell the
 * difference and refuse it with the right reason.
 * @returns the own name, or undefined for an empty (or prefix-only) name.
 */
export function canonicalName(raw) {
  const name = String(raw ?? '').trim();
  if (!name) return undefined;
  if (name.startsWith(NOTE_PREFIX)) return isOwnName(name) ? name : undefined;
  const label = name.replace(/\s+/gu, '-').replace(/^[:#.\s-]+|[:#.\s-]+$/gu, '');
  return label ? NOTE_PREFIX + label.slice(0, 64) : undefined;
}

export function blankContext() {
  return { v: STATE_VERSION, notes: [], at: 0, compactedAt: 0 };
}

/** One plugin record, as written by the tool. */
export const contextRecord = (op, name, text) => ({ v: STATE_VERSION, op, name, ...text === undefined ? {} : { text } });

/**
 * Fold one session event into the conversation's notes.
 * Defensive on purpose: a record this version did not write, or a state from another shape, changes
 * nothing (a projection that throws is disabled for the whole session).
 */
export function foldContext(state, event) {
  if (!isRecord(state) || state.v !== STATE_VERSION) return blankContext();
  const at = seqOf(state, event);
  if (event?.type === 'compaction/end' && event.data?.error === undefined) {
    const notes = state.notes.map(note => note.active && !note.pinned ? { ...note, active: false, compacted: true, at } : note);
    return { ...state, at, compactedAt: at, notes };
  }
  if (event?.type !== CONTEXT_EVENT || !isRecord(event.data)) return state;
  const record = event.data;
  if (record.v !== STATE_VERSION || typeof record.op !== 'string' || !isOwnName(record.name)) return state;
  const text = typeof record.text === 'string' ? record.text.slice(0, MAX_NOTE_CHARS) : undefined;
  const index = state.notes.findIndex(note => note.name === record.name);
  const update = change => ({ ...state, at, notes: state.notes.map((note, position) => position === index ? { ...change, at } : note) });
  switch (record.op) {
    case 'append':
      if (text === undefined) return state;
      if (index >= 0) return update({ ...state.notes[index], text, active: true, compacted: false });
      if (state.notes.length >= MAX_NOTES) return state;
      return { ...state, at, notes: [...state.notes, { name: record.name, text, pinned: false, active: true, compacted: false, at }] };
    case 'replace':
      if (index < 0 || text === undefined) return state;
      return update({ ...state.notes[index], text, active: true, compacted: false });
    case 'drop':
      if (index < 0) return state;
      return update({ ...state.notes[index], active: false, compacted: false });
    case 'restore':
      if (index < 0) return state;
      return update({ ...state.notes[index], active: true, compacted: false });
    case 'pin':
    case 'unpin':
      if (index < 0) return state;
      return update({ ...state.notes[index], pinned: record.op === 'pin' });
    default:
      return state;
  }
}

/** The wire parser: a state the client can render, or an error that disables the projection. */
export function parseContext(value) {
  if (!isRecord(value) || value.v !== STATE_VERSION || !Array.isArray(value.notes)) throw new Error('Invalid context notes state');
  return value;
}

const frame = body => `<system-reminder>\n${escapeClose(body)}\n</system-reminder>`;

/** What the model reads for one active note. */
export function noteMessage(name, text) {
  return frame(`Context note "${shortName(name)}" (kept by the model for this conversation; the context tool manages it):\n\n${text}`);
}

/** The one-line marker that stands where a note was dropped, by the model or by compaction. */
export function droppedMessage(name, { compacted = false } = {}) {
  return frame(`Context note "${shortName(name)}" ${compacted ? 'was dropped at a compaction' : 'was removed by the model'}; it no longer applies.`);
}

/** An older visible copy of a note that has since been delivered again. */
export function earlierMessage(name) {
  return frame(`An earlier copy of context note "${shortName(name)}" stood here; the current copy follows later.`);
}
