import { CARD_KIND } from '../interaction/bodies.mjs';
import { DISMISSED } from '../interaction/ledger-state.mjs';

/**
 * The chat node a new card joins. Display cards posted back to back in one turn, with no reply text
 * between them, share the previous card's node, so the grid can pair them even when the model posted
 * them from separate calls. Cards that wait keep their own node at their own place.
 */
export function cardGroup(state, card, fallback) {
  const display = (card.kind ?? CARD_KIND) === CARD_KIND && !card.actions?.length;
  const prev = state.versions.at(-1);
  if (!display || prev === undefined || prev.turn !== state.turn) return fallback;
  if (prev.kind !== CARD_KIND || prev.actions?.length || prev.phase === DISMISSED) return fallback;
  if (!Number.isSafeInteger(prev.posted) || (state.textSeq ?? -1) > prev.posted) return fallback;
  return prev.anchor ?? fallback;
}

/** Post through the ledger store, joining a display card to the chat node before it. */
export async function postStored(store, session, id, body, extra = {}, rootCallId) {
  // The store's own path computes grouping and the fallback id inside its per-session post lock,
  // so two cards posted together get distinct ids and revisions.
  if (typeof store.postCard === 'function') return store.postCard(session, id, body, extra, rootCallId);
  const before = store.read(session);
  const group = cardGroup(before, body, rootCallId);
  return store.post(session, id ?? `${body.kind ?? CARD_KIND}-${before.seq + 1}`, body, { ...group ? { group } : {}, ...extra });
}
