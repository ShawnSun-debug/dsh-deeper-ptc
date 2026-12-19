// The client's copy of the card ledger rules: waiting, ownership, archiving and feature visibility.
export function createCardLedger({ cardWaiting, FEATURE_OF_KIND }) {
  const { isWaiting: needsDecision, owned, archivedReason } = cardWaiting;

  function archivedFor(state, version, latest) {
    return !owned(state, version) ? 'subagent' : archivedReason(state, version, latest);
  }

  /** Whether a version shows now: its feature takes effect. Question cards from older releases name their review. */
  function shown(features, version) {
    if (version.review === 'project') return features.effective('projectCards');
    if (version.review === 'brief') return true;
    return features.effective(FEATURE_OF_KIND[version.kind ?? 'card'] ?? 'conversationCards');
  }

  // Every mounted anchor receives the same immutable projection. Index it once.
  const indexes = new WeakMap();
  function indexOfLedger(state) {
    if (!state || typeof state !== 'object') return undefined;
    if (indexes.has(state)) return indexes.get(state);
    const versions = state.versions ?? [];
    const latest = new Map();
    for (const version of versions) {
      const known = latest.get(version.id);
      if (!known || version.rev > known.rev) latest.set(version.id, version);
    }
    const anchors = new Map();
    const archived = new Map();
    for (const version of versions) {
      const anchor = String(version.anchor ?? version.rev);
      if (!anchors.has(anchor)) anchors.set(anchor, []);
      anchors.get(anchor).push(version);
      const reason = archivedFor(state, version, latest);
      if (reason) archived.set(version, reason);
    }
    const waiting = [...latest.values()]
      .filter(version => needsDecision(version) && owned(state, version))
      .sort((a, b) => a.rev - b.rev);
    const index = { anchors, archived, waiting, cleaned: new Set() };
    indexes.set(state, index);
    return index;
  }

  /** The cards that wait for the user now, newest versions only, oldest first (waiting() on the server). */
  function waitingVersions(state, features) {
    return (indexOfLedger(state)?.waiting ?? []).filter(version => shown(features, version));
  }

  return { needsDecision, archivedFor, shown, waitingVersions, indexOfLedger };
}
