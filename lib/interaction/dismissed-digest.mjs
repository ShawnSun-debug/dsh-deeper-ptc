// The model's card digest, plus the cards a finished task closed. A closed card no longer waits, but
// the model still has to know which of its cards went away and why: filtering it out of the digest
// makes the card vanish from `cards` as if it had never been posted.

import { DISMISSED, latestVersions, ledgerDigest } from './ledger-state.mjs';

/**
 * `ledgerDigest()` unchanged, followed by one row per card a finished task closed:
 * `{ id, title, reason, status }`. A row without `rev`/`phase` is closed, not live.
 */
export function ledgerDigestWithClosed(state) {
  const closed = [...latestVersions(state).values()]
    .filter(version => version.phase === DISMISSED && version.dismissed?.reason === 'task-ended')
    .map(version => ({ id: version.id, title: version.title, reason: version.dismissed.reason, status: version.dismissed.status }));
  return closed.length === 0 ? ledgerDigest(state) : [...ledgerDigest(state), ...closed];
}
