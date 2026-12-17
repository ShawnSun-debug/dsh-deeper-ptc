// Posting a card for a session, for the callers that have no tool call to post from: the virtual
// DSH approval (lib/creative/virtual-approval.mjs). Such a caller used to reach into
// ledgerRuntime.store.post itself, which skipped the chat-node grouping every other card gets.
import { ledgerRuntime } from '../interaction/ledger.mjs';
import { postStored } from './card-post.mjs';

export async function postSessionCard(session, id, body, { runtime = ledgerRuntime, rootCallId, extra = {} } = {}) {
  const store = runtime.store;
  if (store === undefined) throw new Error('Cards are not ready yet; try again in a moment');
  return postStored(store, session, id, body, extra, rootCallId);
}
