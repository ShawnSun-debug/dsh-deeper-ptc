// Stateful per-session repeated-denial escalation counter.
//
// Tracks repeated gate denials per `(session, code)` within a turn/interaction so runtime
// `DENIED[...]` notes can emit a hard-stop escalation directive instead of bloating static prompts.
import { isValidInteraction } from '../interaction/sources.mjs';

export const ESCALATION_THRESHOLD = 2;

const isSession = session => session !== null && typeof session === 'object';
const appended = event => event?.type === 'user/message' && (event.surfaceOp === undefined || event.surfaceOp === 'append');

/**
 * Create an isolated denial tracker backed by a WeakMap (safe against session GC leaks).
 * @param options - `{ threshold }`: denial count at or above which `note()` appends escalation text.
 */
export function createDenialTracker({ threshold = ESCALATION_THRESHOLD } = {}) {
  const limit = Number.isFinite(threshold) && threshold >= 1 ? Math.floor(threshold) : ESCALATION_THRESHOLD;
  const sessions = new WeakMap();

  function record(session, code) {
    if (!isSession(session)) return 1;
    let counts = sessions.get(session);
    if (!counts) {
      counts = new Map();
      sessions.set(session, counts);
    }
    const next = (counts.get(code) ?? 0) + 1;
    counts.set(code, next);
    return next;
  }

  function count(session, code) {
    if (!isSession(session)) return 0;
    return sessions.get(session)?.get(code) ?? 0;
  }

  function note(session, code, baseNote = '') {
    const n = record(session, code);
    if (n < limit) return baseNote;
    const escalation = `REPEATED_DENIAL #${n} (${code}): stop calling blocked tools immediately; execute next_allowed_calls or end this turn.`;
    return baseNote ? `${baseNote}; ${escalation}` : escalation;
  }

  function reset(session) {
    if (isSession(session)) sessions.delete(session);
  }

  function clear(session) {
    reset(session);
  }

  function bindLifecycle(ctx) {
    if (typeof ctx?.on !== 'function') return () => {};
    const offs = [
      ctx.on('session/event', (session, event) => {
        if (event?.type === 'turn/start' || (appended(event) && isValidInteraction(event?.data))) {
          reset(session);
        }
      }),
      ctx.on('session/disposed', session => {
        reset(session);
      }),
    ];
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      for (const off of offs) {
        if (typeof off === 'function') off();
      }
    };
  }

  return { record, count, note, reset, clear, bindLifecycle };
}

/** Shared singleton denial tracker. */
export const defaultDenialTracker = createDenialTracker();
