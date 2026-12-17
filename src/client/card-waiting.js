export function createCardWaiting() {
  const waitsFor = card => (card.kind ?? 'card') === 'card' ? (card.actions?.length ?? 0) > 0 : true;
  const isWaiting = version => (version.phase === 'open' && !version.result && waitsFor(version)) || version.phase === 'stopping';
  const owned = (state, version) => !state.delegated || version.posted >= (state.own ?? 0);
  function archivedReason(state, version, latest) {
    if (version === undefined) return 'unknown';
    if (version.phase === 'unanswered') return 'unanswered';
    if (latest.get(version.id)?.rev !== version.rev) return 'superseded';
    if (version.phase === 'dismissed') return 'dismissed';
    if (version.turn !== state.turn && !isWaiting(version)) return 'earlier-turn';
    if (version.phase === 'stopping') return 'running';
    if (version.phase !== 'open') return 'settled';
    return undefined;
  }
  return { waitsFor, isWaiting, owned, archivedReason };
}
