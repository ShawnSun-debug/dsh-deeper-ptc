// Continuation: a confirmed task keeps running by itself, in normal mode and in deep sleep alike.
//
// After a turn ends, the next round starts with a [Deeper PTC · continue] notice when all of these hold:
//   - the turn ended normally (not stopped by the user, not an error);
//   - the conversation is idle (nothing queued that opens the next turn anyway);
//   - the task card is confirmed (the user has not written since) and not closed;
//   - nothing waits for the user (no card, no project proposal) and no long operation runs;
//   - in deep sleep, nothing this conversation started still runs (background jobs, subagents);
//   - the round cap is not reached, the user did not stop the run, and no hold lasts (the user asked
//     to wait: lib/tasks/execution-control.mjs; answering a card is not enough to lift it, #93).
// The difference between the modes is in what the model does with a new question: in normal mode it
// asks (and the conversation waits), in deep sleep it decides within the card (lib/sleep).
// Subagents continue their confirmed card too (decision 21); deep sleep never covers them, so their
// rounds always ask when something new is unclear (their parent, or the user they are talking to).

import { CHANNELS, noticeMessage } from '../interaction/sources.mjs';
import { currentVersion, openChecks, taskStatus } from './task-state.mjs';

export const DEFAULT_CAP = 256;
// A queued message or a finished job opens the next turn on its own: wait a moment before deciding.
const IDLE_MS = 700;
// While deep sleep waits for a running job or subagent, check again this often.
const WAIT_RECHECK_MS = 3000;
// Deep sleep stops waiting after this long and continues, naming what is still running.
const WAIT_CAP_MS = 10 * 60 * 1000;

const ENDED_BADLY = new Set(['aborted', 'error']);

const itemName = item => {
  const text = String(item?.text ?? '').replace(/\s+/gu, ' ').trim();
  return text ? `${item.id} (${text.length > 80 ? `${text.slice(0, 79)}…` : text})` : item.id;
};

function roundText(state, cap, sleeping, lead) {
  const version = currentVersion(state);
  const open = openChecks(state);
  const leadLines = [...lead ? [lead] : []];
  const roundLine = `Round ${state.rounds + 1}/${cap}. Task card v${version.v} is confirmed and not finished.`;
  if (!sleeping) {
    const ids = open.map(item => item.id);
    return [...leadLines, roundLine, ids.length ? `Open: ${ids.join(' ')}. Continue with the next one.` : 'Every check is marked done: verify the whole result and call task action=complete.',
      'If something new is unclear, ask the user on a card; the conversation waits for their answer.'].join(' ');
  }
  const checks = version.items.filter(item => item.section === 'goal' || item.section === 'acceptance');
  const done = Math.max(0, checks.length - open.length);
  const shown = open.slice(0, 8).map(itemName);
  const more = open.length > shown.length ? ` (+${open.length - shown.length} more)` : '';
  const body = open.length
    ? [`Open: ${shown.join(' · ')}${more}.`, 'Progress check: review the last round\'s evidence, do the next unfinished item, verify it before recording task action=progress, and change approach after two failures on the same step.']
    : ['Every check is marked done: verify the whole result and call task action=complete.'];
  return [...leadLines, `${roundLine} Checks: ${done}/${checks.length} done.`, ...body,
    'Deep sleep: decide anything new yourself within the card\'s goals and constraints, and note the decision; do not ask.'].join(' ');
}

/**
 * @param options - `{ read(session), applies(session), blocked(session), capOf(session), sleeping(session), pendingWork(session), onWait(session, names), enabled() }`:
 *   the task state, whether the conversation is covered, whether something waits or runs, the round
 *   cap, whether deep sleep runs, the names of running background jobs or subagents (deep sleep
 *   waits for them, up to `waitCapMs`; `onWait` reports the wait for the status the user sees), and the
 *   settings switch.
 */
export function installContinuation(ctx, { read, applies, blocked, capOf = () => DEFAULT_CAP, sleeping = () => false, pendingWork = () => [], onWait = () => {}, enabled = () => true, idleMs = IDLE_MS, recheckMs = WAIT_RECHECK_MS, waitCapMs = WAIT_CAP_MS }) {
  const pending = new Map();
  const waitSince = new Map();
  let disposed = false;
  function cancel(id) {
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
    waitSince.delete(id);
  }
  ctx.effect?.(() => () => {
    disposed = true;
    for (const id of pending.keys()) cancel(id);
  });
  const agentOf = id => { try { return ctx.get?.('agents')?.get?.(id); } catch { return undefined; } };

  function later(session, delay, lead) {
    const row = pending.get(session.id);
    if (row !== undefined) {
      clearTimeout(row.timer);
      pending.delete(session.id);
    }
    const ticket = {};
    ticket.timer = setTimeout(() => {
      maybeContinue(session, ticket, lead)
        .catch(error => ctx.logger?.warn?.('Deeper PTC: the next round did not start (%s)', error?.message ?? error))
        .finally(() => { if (pending.get(session.id) === ticket) pending.delete(session.id); });
    }, delay);
    ticket.timer.unref?.();
    pending.set(session.id, ticket);
    return ticket;
  }

  async function runningWork(session) {
    try {
      const work = await pendingWork(session);
      if (Array.isArray(work)) return work;
      return work === true ? ['background work'] : [];
    } catch { return []; }
  }

  function reportWait(session, names) {
    try { onWait(session, names); } catch { /* a failed wait report never stops the round */ }
  }

  function waitCapFor(session) {
    let value;
    try { value = typeof waitCapMs === 'function' ? waitCapMs(session) : waitCapMs; } catch { value = undefined; }
    return Number.isFinite(value) && value >= 0 ? value : WAIT_CAP_MS;
  }

  /** Start the next round when every condition holds; true when a round was handed to the agent. */
  async function maybeContinue(session, ticket, lead) {
    if (!enabled() || !applies(session)) return false;
    const agent = agentOf(session.id);
    if (agent === undefined || agent.status === 'running' || agent.inbox?.hasPending) return false;
    const state = read(session);
    if (taskStatus(state) !== 'confirmed' || state.paused || state.hold || blocked(session)) return false;
    const cap = capOf(session);
    if (state.rounds >= cap) return false;
    const deepSleeping = sleeping(session);
    let waited = '';
    if (deepSleeping) {
      const work = await runningWork(session);
      if (work.length) {
        reportWait(session, work);
        const since = waitSince.get(session.id) ?? performance.now();
        waitSince.set(session.id, since);
        const elapsed = performance.now() - since;
        if (elapsed < waitCapFor(session)) {
          // Deep sleep waits for the jobs and subagents this conversation started instead of
          // starting a round that would duplicate their work. A finished job or subagent report
          // also opens a turn, whose end checks again.
          if (!disposed && (ticket === undefined || pending.get(session.id) === ticket)) later(session, recheckMs, lead);
          return false;
        }
        waitSince.delete(session.id);
        reportWait(session, []);
        waited = `Waited ${Math.max(1, Math.round(elapsed / 60000))} min for work that is still running: ${work.join(', ')}. Do not duplicate it; check its status first.`;
      } else {
        waitSince.delete(session.id);
        reportWait(session, []);
      }
    }
    const message = await noticeMessage(CHANNELS.continue, roundText(state, cap, deepSleeping, [lead, waited].filter(Boolean).join(' ')), `继续 · 第 ${state.rounds + 1} 轮`);
    // Building a host message can load modules. A new turn, a hold or an answer may have come meanwhile.
    if (disposed || (ticket && pending.get(session.id) !== ticket)) return false;
    const current = read(session);
    if (!enabled() || !applies(session) || agentOf(session.id) !== agent || agent.status === 'running'
      || agent.inbox?.hasPending || blocked(session) || current.paused || current.hold || taskStatus(current) !== 'confirmed'
      || current.rounds !== state.rounds || current.rev !== state.rev || current.rounds >= capOf(session)) return false;
    if (typeof agent.followup === 'function') agent.followup(message);
    else if (typeof agent.steer === 'function') agent.steer(message);
    else return false;
    return true;
  }

  ctx.on('session/disposed', session => cancel(session.id));
  ctx.on('session/event', (session, event) => {
    if (disposed || !session || !['turn/start', 'turn/end'].includes(event?.type)) return;
    // The session's append guard is still held inside the event callback: clear the wait after it.
    if (event.type === 'turn/start') queueMicrotask(() => { if (!disposed) reportWait(session, []); });
    cancel(session.id);
    if (event.type === 'turn/start' || ENDED_BADLY.has(event.data?.reason?.kind)) return;
    later(session, idleMs);
  });
  return { maybeContinue };
}
