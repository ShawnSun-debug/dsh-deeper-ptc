// The revisions a chat message locked. Writing instead of answering settles every waiting card as
// unanswered (lib/interaction/unanswered.mjs); the request right after that message tells the model
// which revisions it locked, in the user's own words, so it re-asks them on fresh cards instead of
// reading the message as an answer to the card.
//
// The note lasts one step: the first assistant message after the interruption clears it. A part that
// stayed would keep a settled decision on the model's mind for the rest of the conversation.

import { registerPart } from './context-parts.mjs';

export const INTERRUPTION_PART = 'deeper-ptc:card-interruption';
// Last of the state parts: what the user just wrote past comes before anything the model plans.
const ORDER = 129;
// The user's words stay verbatim up to this length; a longer message is cut, never paraphrased.
const MAX_SAID = 600;

/** session → `{ cards, said }`: the revisions the user's message locked and the message itself. */
const interruptions = new WeakMap();

export function noteInterruption(session, cards, said) {
  if (!session || typeof session !== 'object' || !Array.isArray(cards) || cards.length === 0) return;
  interruptions.set(session, {
    cards: cards.map(({ id, rev, kind }) => ({ id, rev, kind })),
    said: typeof said === 'string' ? said.trim().slice(0, MAX_SAID) : '',
  });
}

export function forgetInterruption(session) {
  if (session && typeof session === 'object') interruptions.delete(session);
}

function interruptionText(session) {
  const row = session && typeof session === 'object' ? interruptions.get(session) : undefined;
  if (row === undefined) return '';
  return `The user wrote in the chat instead of answering. These revisions are locked as unanswered: ${JSON.stringify(row.cards)}.`
    + (row.said === '' ? '' : ` Their message, verbatim: ${JSON.stringify(row.said)}.`)
    + ' The message is context only, never a confirmation: a choice typed in the chat does not answer the card.'
    + ' Respect a stop or a pause at once; otherwise answer what they wrote and re-ask every pending decision on a fresh card, the same id at a new revision, before acting on it.';
}

/** Register the part; `ctx` must already hold the host's systemPrompt (index.mjs installs parts that way). */
export function installCardInterruption(ctx) {
  return registerPart(ctx, { name: INTERRUPTION_PART, title: 'Chat interrupted a decision', order: ORDER, interpolate: false,
    text: ({ agent }) => interruptionText(agent?.session) });
}
