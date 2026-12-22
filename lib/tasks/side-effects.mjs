// Whether a run_code program that changes something outside the conversation must be refused now.
//
// The task card authorizes no work (none, pending, done, dropped, or a user message never filed),
// or the user paused execution (hold or stop). Nested tool calls are refused one by one by the
// gates; this covers code that never becomes a tool call (lib/environment/program-effects.mjs).
//
// A file of its own: a live update keeps modules of the previous version in memory, so a new name
// never joins task-gate.mjs (scripts/check-live-update.mjs).

import { refusalFor } from './task-gate.mjs';

/** @returns true when the program must be refused now. */
export function blocksSideEffects(state) {
  if (state === undefined || state === null) return false;
  if (state.hold || state.paused) return true;
  return refusalFor(state, { name: 'write' }) !== undefined;
}
