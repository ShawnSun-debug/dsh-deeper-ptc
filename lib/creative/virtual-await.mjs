import { summarize, waitIdle } from './virtual-turn.mjs';

/** Wait for the turn's state to settle after `before`, then summarize the events that are new. */
export async function awaitTurn(client, sessionId, before, waitSeconds = 300) {
  const seconds = Number.isFinite(waitSeconds) ? Math.min(Math.max(waitSeconds, 0), 1800) : 300;
  const waited = seconds > 0 ? await waitIdle(client, sessionId, seconds * 1000) : { reason: 'timeout', state: before };
  const page = await client.call('session/events', { request: { address: { kind: 'session', sessionId }, maxMessages: 200 } });
  return { session: sessionId, outcome: waited.reason, running: waited.state?.running ?? null,
    turn: summarize(page.records, { afterSeq: before.cursor ?? -1 }) };
}
