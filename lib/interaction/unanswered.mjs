// A user who writes in the chat instead of answering a card ends that card: it is settled as
// unanswered and can no longer be acted on. The message itself carries what the user wants, so the
// model re-asks from it instead of treating the old card as answered (2.7.8).
//
// Every card kind settles through the one card command (via=message), so each kind's own handler runs;
// outside waiting sources (project proposals) settle through their own hook.
//
// The revisions a message locks are also told to the model on the next request
// (lib/context/card-interruption.mjs), with the user's own words, so it re-asks them on fresh cards.

import { isUserChat } from './sources.mjs';
import { CARD_COMMAND, ledgerRuntime, waitingCards } from './ledger.mjs';
import { forgetInterruption, installCardInterruption, noteInterruption } from '../context/card-interruption.mjs';

const appended = event => event?.type === 'user/message' && (event.surfaceOp === undefined || event.surfaceOp === 'append');
// What the user typed; whatever else the message carries (images, attachments) is not their words.
const said = message => {
  const content = message?.content;
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text).join('\n') : '';
};

/**
 * @param options - `{ applies(session) }`: whether this conversation is one the cards cover;
 *   `{ runtime }`: the ledger runtime the waiting cards are read from.
 */
export function installUnanswered(ctx, { applies, runtime = ledgerRuntime }) {
  ctx.effect(() => ctx.on('session/event', (session, event) => {
    if (!session) return;
    // The note lasts one step: the response to the interruption is the model's own.
    if (event?.type === 'assistant/message') { forgetInterruption(session); return; }
    if (!appended(event) || !isUserChat(event.data)) return;
    let covered = false;
    try { covered = applies(session); } catch { covered = false; }
    if (!covered) return;
    // Recorded synchronously, before the settle: the gate may wake the step that reads this part
    // while the settle below still runs. Only open revisions: one whose action still runs settles by
    // its own outcome (the ledger refuses to mark it), so naming it would re-ask a live decision.
    const cards = waitingCards(session, runtime).filter(card => card.phase === 'open');
    if (cards.length) noteInterruption(session, cards, said(event.data));
    // The session's append guard is still held while session/event callbacks run.
    queueMicrotask(() => { void settle(ctx, session, runtime).catch(error => warn(ctx, error)); });
  }));
  ctx.inject?.(['systemPrompt'], child => installCardInterruption(child));
}

export async function settle(ctx, session, runtime = ledgerRuntime) {
  const agent = service(ctx, 'agents')?.get?.(session.id);
  const commands = service(ctx, 'commands');
  if (agent === undefined || typeof commands?.execute !== 'function') return;
  for (const card of waitingCards(session, runtime)) {
    const line = '/' + CARD_COMMAND + ' ' + JSON.stringify({ id: card.id, rev: card.rev, action: 'unanswer', sessionId: session.id, via: 'message' });
    try { await commands.execute(agent, line, [], new AbortController().signal); } catch (error) { warn(ctx, error); }
  }
  for (const source of runtime.sources) {
    try { await source.unanswer?.(ctx, agent, session); } catch (error) { warn(ctx, error); }
  }
}

function service(ctx, name) {
  try { return ctx.get?.(name); } catch { return undefined; }
}

function warn(ctx, error) {
  try { ctx.logger?.warn?.('Deeper PTC: a card the user wrote past was not settled (%s)', error?.message ?? error); } catch { /* no logger */ }
}
