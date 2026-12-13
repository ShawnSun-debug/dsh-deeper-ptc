// Posting a card for a session, for the callers that have no tool call to post from: the virtual
// DSH approval (lib/creative/virtual-approval.mjs). Such a caller used to reach into
// ledgerRuntime.store.post itself, which skipped the chat-node grouping every other card gets.
import { ledgerRuntime } from '../interaction/ledger.mjs';
import { CARD_KIND } from '../interaction/bodies.mjs';
import { cardGroup } from './card-tools.mjs';

export async function postSessionCard(session, id, body, { runtime = ledgerRuntime, rootCallId, extra = {} } = {}) {
  const store = runtime.store;
  if (store === undefined) throw new Error('Cards are not ready yet; try again in a moment');
  const kind = body.kind ?? CARD_KIND;
  const before = store.read(session);
  const group = cardGroup(before, body, rootCallId);
  const { state, version } = await store.post(session, id ?? `${kind}-${before.seq + 1}`, body, { ...group ? { group } : {}, ...extra });
  return { state, version };
}
