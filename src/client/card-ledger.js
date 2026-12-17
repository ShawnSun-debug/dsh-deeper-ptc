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

  /** The cards that wait for the user now, newest versions only, oldest first (waiting() on the server). */
  function waitingVersions(state, features) {
    const versions = state?.versions ?? [];
    const latest = new Map(versions.map(version => [version.id, version]));
    return [...latest.values()].filter(version => needsDecision(version) && shown(features, version) && owned(state, version)).sort((a, b) => a.rev - b.rev);
  }

  return { needsDecision, archivedFor, shown, waitingVersions };
}
