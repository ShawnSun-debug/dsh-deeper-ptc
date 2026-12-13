// A single model-facing receipt for an explicit user decision. The host owns the source tag; an
// identical string typed into chat has no special authority.
//
// The receipt is one line of lossless JSON in its own content block, so the next request can read
// {id, rev, via, event, result} without the view text being rewritten around it.

import { buildMessage, CARD_SOURCE, steer } from './sources.mjs';

export const RESULT_TAG = '[Deep PTC result]';

/** The receipt of one decision: which card version, from which surface, with what outcome. */
export function cardResult(card, via, event, data = {}) {
  return { kind: card.kind ?? 'card', id: card.id, rev: card.rev, via, event,
    ...card.base !== undefined ? { taskVersion: card.base } : {},
    ...card.task !== undefined ? { taskVersion: card.task } : {}, ...data };
}

/** The receipt as message blocks: nothing when the view carries none. */
export function receiptBlocks(receipt) {
  return receipt ? [{ type: 'text', text: `${RESULT_TAG} ${JSON.stringify({ v: 1, ...receipt })}` }] : [];
}

/**
 * Deliver the model's view of a decision, with its receipt. An idle cancellation belongs in the next
 * model input: persist it on the session surface instead of opening a round just to say goodbye.
 */
export async function sendResult(agent, { text, summary, receipt }, source = CARD_SOURCE) {
  if (!agent) return false;
  const message = await buildMessage(text, { kind: source, form: 'notice', ...summary ? { summary } : {} }, receiptBlocks(receipt));
  const appendable = typeof agent.session?.append === 'function';
  const defer = receipt?.event === 'cancelled' && agent.status === 'idle' && appendable;
  if (!defer && steer(agent, message)) return true;
  if (!appendable) return false;
  await agent.session.append('user/message', message, { surfaceOp: 'append' });
  return true;
}
