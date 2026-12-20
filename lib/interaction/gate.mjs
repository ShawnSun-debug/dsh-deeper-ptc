// The gate before every model step: while a card waits for the user, the model is not called.
//
// A waiting card ends in one of two ways only: the user answers or operates it, or the user writes in
// the chat. Nothing else continues the work: a finished job, a subagent report, a schedule, a Deeper PTC
// reminder or a continuation round still arrives and stays in the conversation, but the step that
// would read it waits here. This is the only waiting mechanism: a card posted inside run_code returns
// at once, and the step after it waits like any other.
//
// When the user acts, the step goes ahead with everything that arrived, in this order: the user's
// interactions first, then the other messages in the order they came, then Deeper PTC notices that were
// queued behind the user (lib/interaction/outbox.mjs). A batch that arrives without a wait is ordered the
// same way, so the user's message never sits behind a job notice. Messages that arrived while the step
// waited are claimed into this same step, so the model never takes a step without the user's decision.
//
// A step is never rejected: on DSH 0.2.2 a rejected step loses the messages it claimed. Stopping or
// closing the conversation ends the wait without calling the model.
//
// Long work started from run_code (lib/interaction/busy.mjs) holds the step the same way, until its
// result arrives or the user writes; it never refuses a tool.
//
// A lasting hold (the user asked to wait: lib/tasks/execution-control.mjs) holds only a turn that
// would open without the user: its first step waits until the user writes, answers a card or resumes.
// A job result, a member report or a session-auto-resume message stays in the conversation meanwhile.
// Later steps of a turn the user opened go on (the model answers them; tools are gated elsewhere).
//
// While a card waits, tools that change something are refused too: they can only run in the program
// that posted the card, and that program must not act before the user decides (#84).

import { isValidInteraction } from './sources.mjs';
import { isMutating } from './mutating.mjs';
import { LEDGER_EVENT } from './ledger-state.mjs';
import { ownsOnlyRunningCard } from './card-execution.mjs';
import { formatDenial } from '../tasks/task-denials.mjs';

/** How often a held step looks again; inbox insertions and card records wake it at once. */
export const HOLD_POLL_MS = 1000;
export const CARD_WAITS = formatDenial({
  code: 'CARD_WAITS',
  phase: 'waiting-card',
  blockedTool: '(mutating-tool)',
  nextAllowed: 'end turn and wait for the user card answer or chat reply',
  note: 'a card waits for the user; finish this program and do not change files, run commands, or delegate work',
});

const safe = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

/** A valid interaction already in the agent's inbox, and where it sits. */
function arrived(agent) {
  const inbox = agent?.inbox;
  if (safe(() => inbox.nextStep.some(isValidInteraction), false)) return 'next-step';
  if (safe(() => inbox.nextTurn.some(isValidInteraction), false)) return 'next-turn';
  return undefined;
}

/** Claim what arrived while the step waited, up to and including the first valid interaction. */
function claimArrived(agent, turn) {
  const inbox = agent.inbox;
  const out = [];
  try {
    if (arrived(agent) === 'next-step' || inbox.nextStep.length) out.push(...inbox.claim('next-step', turn));
    while (!out.some(isValidInteraction) && inbox.nextTurn.length && arrived(agent) === 'next-turn') out.push(...inbox.claim('next-turn', turn));
  } catch { /* an inbox without claim leaves the messages for the next step */ }
  return out;
}

/** Valid interactions first, the rest after, each in its own arrival order. */
const userFirst = messages => [...messages.filter(isValidInteraction), ...messages.filter(message => !isValidInteraction(message))];

/**
 * @param options - `{ awaiting(session), busy(session), held(session), applies(session), outbox, pollMs }`:
 *   whether something waits for the user, whether work the step waits for still runs, whether the user
 *   asked for a lasting hold, whether the gate covers this conversation (Deeper PTC conversations), and
 *   the notice queue.
 */
export function installGate(ctx, { awaiting, busy = () => false, held = () => false, applies, outbox, pollMs = HOLD_POLL_MS, tracker }) {
  const holders = new Map();
  let disposed = false;
  const wakeAll = () => { for (const set of holders.values()) for (const wake of set) wake(); };
  ctx.effect?.(() => () => { disposed = true; wakeAll(); });
  ctx.on('agent/inbox/inserted', ({ agent }) => { for (const wake of holders.get(agent?.id) ?? []) wake(); });
  ctx.on('session/event', (_session, event) => { if (event?.type === LEDGER_EVENT) wakeAll(); });

  const hold = (agent, session, signal, opening) => new Promise(resolve => {
    const set = holders.get(agent.id) ?? new Set();
    holders.set(agent.id, set);
    let timer;
    const done = reason => {
      clearInterval(timer);
      set.delete(check);
      if (set.size === 0 && holders.get(agent.id) === set) holders.delete(agent.id);
      signal?.removeEventListener?.('abort', check);
      resolve(reason);
    };
    function check() {
      if (disposed) return done('disposed');
      if (signal?.aborted) return done('aborted');
      if (arrived(agent)) return done('user');
      if (!safe(() => awaiting(session), false) && !safe(() => busy(session), false)
        && !(opening && safe(() => held(session), false))) return done('settled');
    }
    set.add(check);
    signal?.addEventListener?.('abort', check, { once: true });
    // Ref'd while the step is held so the event loop keeps the pending promise alive.
    timer = setInterval(check, pollMs);
    check();
  });

  ctx.on('agent/pre-step', async (payload, next) => {
    const agent = payload?.agent, session = agent?.session;
    if (!session || disposed || !safe(() => applies(session), false)) return next();
    let messages = payload.messages ?? [];
    // The first step of a turn (the host reports `step`; without it, a step that brings input opens one).
    const opening = payload.step === undefined ? messages.length > 0 : payload.step === 1;
    const waits = !messages.some(isValidInteraction) && (safe(() => awaiting(session), false) || safe(() => busy(session), false)
      || (opening && safe(() => held(session), false)));
    if (waits) {
      const reason = await hold(agent, session, payload.signal, opening);
      if (reason === 'aborted' || reason === 'disposed') return next();
      ctx.logger?.debug?.('Deeper PTC: a step waited for the user (%s)', reason);
      messages = [...messages, ...claimArrived(agent, payload.turn)];
    }
    const valid = messages.some(isValidInteraction);
    const queued = valid || !safe(() => awaiting(session), false) ? outbox.drain(session.id, valid) : [];
    // The same batch can carry a job notice in front of the user's chat without ever waiting for a card.
    const firstNotice = messages.findIndex(message => !isValidInteraction(message));
    const reorder = valid && firstNotice >= 0 && messages.slice(firstNotice + 1).some(isValidInteraction);
    if (!waits && !reorder && queued.length === 0) return next();
    const ordered = [...(waits || valid ? userFirst(messages) : messages), ...queued];
    payload.messages = ordered;
    const decision = await next();
    if (decision?.kind !== 'enter' || !Array.isArray(decision.messages)) return decision;
    const ours = new Set(ordered);
    const claimedIds = new Set(ordered.map(message => message?.id).filter(Boolean));
    // The host builds its decision from the messages it claimed itself; ours replace those, and what
    // the other listeners added (the runtime context, skill gestures) keeps its place after them.
    const rest = decision.messages.filter(message => !ours.has(message) && !(message?.id && claimedIds.has(message.id)));
    return { ...decision, messages: [...ordered, ...rest] };
  }, { prepend: true });

  ctx.on('tools/pre-execute', (exec, next) => {
    const session = exec.agent?.session;
    if (!session || !isMutating(exec.name, exec.arguments) || !safe(() => applies(session), false)) return next();
    if (!safe(() => awaiting(session), true)) return next();
    if (safe(() => ownsOnlyRunningCard(exec, session), false)) return next();
    const escalation = tracker ? safe(() => tracker.note(session, 'CARD_WAITS', ''), '') : '';
    return { kind: 'deny', reason: escalation ? `${CARD_WAITS}\n${escalation}` : CARD_WAITS };
  });
}
