export function createConversationCards({ React, h, tf, commandError, useCardReceipts, useFeatures, TaskConfirmCard, TaskAdjustCard, SleepConfirmCard, cardDrafts, CardBlock, initialValues, missingFor, TONE_ICON, CardIcon, svg, stroke, QuestionCard, DecisionCard, layoutSizes, needsDecision, indexOfLedger, shown, waitingVersions }) {

  const ARCHIVE_LABEL = { superseded: 'cardSuperseded', 'earlier-turn': 'cardArchived', unanswered: 'cardUnanswered' };
  const closeButton = (t, disabled, onClick) => h('button', { type: 'button', className: 'dpt-cc-close', disabled, 'aria-label': t('cardDismiss'), title: t('cardDismiss'), onClick },
    svg(14, [h('path', { key: 1, d: 'm4.5 4.5 7 7m0-7-7 7', ...stroke })]));

  function CardHead({ card, t, badge, onClose, pending }) {
    return h('header', { className: 'dpt-cc-head' },
      h('span', { className: 'dpt-cc-icon' }, h(CardIcon, { name: card.icon ?? TONE_ICON[card.tone] ?? 'info' })),
      h('div', { className: 'dpt-cc-titles' },
        h('span', { className: 'dpt-cc-title' }, card.title),
        card.subtitle ? h('span', { className: 'dpt-cc-sub' }, card.subtitle) : null),
      badge ? h('span', { className: 'dpt-cc-pill', 'data-phase': badge.phase, role: 'status' }, badge.text) : null,
      onClose ? closeButton(t, pending, onClose) : null);
  }

  // A card a finished task closed says which task ended and how, so the line never reads as a
  // question nobody answered.
  const closedStub = (card, t) => card.dismissed?.reason === 'task-ended'
    ? tf(t, 'cardClosedStubReason', { title: card.title, reason: [t('cardDismissTaskEnded'), card.dismissed.status].filter(Boolean).join(' · ') })
    : tf(t, 'cardClosedStub', { title: card.title });

  // A closed card collapses to one line in the history and can be read again.
  function ClosedStub({ card, t }) {
    const [open, setOpen] = React.useState(false);
    const label = closedStub(card, t);
    if (open) return h('div', { className: 'dpt-cc-stub-open' },
      h('button', { type: 'button', className: 'dpt-cc-stub', 'aria-expanded': true, onClick: () => setOpen(false) }, label),
      h(CardView, { card, archived: 'dismissed', t }));
    return h('button', { type: 'button', className: 'dpt-cc-stub', 'aria-expanded': false, onClick: () => setOpen(true) }, label);
  }

  function CardView({ card, size = card.size, archived, run, pending, t, draftKey }) {
    const blocks = Array.isArray(card.blocks) ? card.blocks
      : Array.isArray(card.lines) && card.lines.length > 0 ? [{ type: 'rows', items: card.lines }] : [];
    const actions = Array.isArray(card.actions) ? card.actions : [];
    const [values, setValues] = cardDrafts.useField(draftKey, 'values', () => initialValues(card));
    const [message, setMessage] = React.useState();
    const live = archived === undefined;
    const errors = Array.isArray(card.result?.errors) ? card.result.errors : [];
    const setValue = (name, value) => { setValues(current => ({ ...current, [name]: value })); setMessage(undefined); };
    async function press(action) {
      setMessage(undefined);
      const result = await run('act', { key: action.id, values });
      const error = commandError(result, t);
      if (error !== undefined) setMessage(error);
    }
    // Settled or archived: say what happened, quietly, in the corner.
    const badge = card.phase === 'stopping' ? { phase: 'stopping', text: t('cardStopping') }
      : card.phase === 'failed' ? { phase: 'failed', text: t('cardFailed') }
      : card.result?.label && card.phase !== 'open' ? { phase: 'stopped', text: tf(t, 'cardChose', { action: card.result.label }) }
      : ARCHIVE_LABEL[archived] ? { phase: 'archived', text: t(ARCHIVE_LABEL[archived]) } : undefined;
    return h('section', { className: 'dpt-cc', 'data-tone': card.tone && card.tone !== 'info' ? card.tone : undefined,
      'data-size': size === 'half' || size === 'third' ? size : undefined, 'data-archived': live ? undefined : archived, 'aria-label': card.title },
      h(CardHead, { card, t, badge, pending, onClose: live ? () => { void run('dismiss'); } : undefined }),
      blocks.length > 0 ? h('div', { className: 'dpt-cc-body' }, ...blocks.map((block, index) =>
        h(CardBlock, { key: index, block, t, values, setValue, disabled: pending || !live, actions }))) : null,
      errors.length > 0 ? h('ul', { className: 'dpt-cc-errors' }, ...errors.map((error, index) => h('li', { key: index }, error))) : null,
      card.result?.jobId ? h('p', { className: 'dpt-cc-note', role: 'status' }, `${t('jobs')} · ${card.result.jobId}`) : null,
      message ? h('p', { className: 'dpt-cc-errors', role: 'alert' }, message) : null,
      card.note || (live && actions.length > 0) ? h('footer', { className: 'dpt-cc-foot' },
        card.note ? h('p', { className: 'dpt-cc-note' }, card.note) : null,
        live && actions.length > 0 ? h('div', { className: 'dpt-cc-actions' }, ...actions.map(action => {
          const missing = missingFor(action, values);
          return h('button', { key: action.id, type: 'button', className: 'dpt-cc-btn',
            'data-primary': action.style === 'primary' ? '' : undefined, 'data-danger': action.style === 'danger' ? '' : undefined,
            disabled: pending || missing.length > 0, 'aria-busy': pending,
            title: missing.length > 0 ? tf(t, 'cardNeeds', { names: missing.join(', ') }) : undefined,
            onClick: () => { void press(action); } }, action.label ?? t('cardStopDefault'));
        })) : null) : null);
  }

  // Each turn draws the card versions posted in it; only the newest version in the latest turn is live.
  // Every pending card shows where it was posted, at once: no card waits hidden behind another, so a
  // decision left open further up (or by an interrupted turn) never holds the next one back.
  const KIND_VIEWS = { question: QuestionCard, 'task-ask': QuestionCard, 'task-confirm': TaskConfirmCard, 'task-adjust': TaskAdjustCard, 'sleep-confirm': SleepConfirmCard };
  const viewOf = version => KIND_VIEWS[version.kind] ?? CardView;

  function useLedgerIndex(state, sessionId) {
    const index = state?.sessionId && state.sessionId !== sessionId ? undefined : indexOfLedger(state);
    React.useEffect(() => {
      if (!sessionId || !index || index.cleaned.has(sessionId)) return;
      index.cleaned.add(sessionId);
      for (const row of index.archived.keys()) {
        const id = cardDrafts.ledgerKey(sessionId, row);
        cardDrafts.clear(id);
        cardDrafts.release(id);
      }
    }, [sessionId, index]);
    return index;
  }

  function ConversationCards({ anchor, sessionId, useProjection, run, form, t }) {
    const versionKey = version => cardDrafts.ledgerKey(sessionId, version) ?? version.id + ':' + version.rev;
    const index = useLedgerIndex(useProjection('deepPtcCards'), sessionId);
    const features = useFeatures(form);
    const here = (index?.anchors.get(anchor) ?? []).filter(version => shown(features, version));
    // A card shown again in the same group keeps its place in the grid with its newest state.
    const newest = new Map(here.map(version => [version.id, version]));
    const mine = here.filter(version => newest.get(version.id) === version);
    const keys = mine.filter(version => needsDecision(version) && !index.archived.has(version))
      .map(version => 'card:' + version.id + ':' + version.rev);
    const ref = useCardReceipts(sessionId, typeof run === 'function' ? keys : []);
    if (!mine.length) return null;
    const sizes = layoutSizes(mine.filter(version => version.phase !== 'dismissed'));
    return h('section', { ref, className: 'dpt-cards', 'aria-label': t('cardLabel') },
      ...mine.map(version => version.phase === 'dismissed'
        ? h(ClosedStub, { key: versionKey(version), card: version, t })
        : h(CardVersion, { key: versionKey(version), sessionId, version, size: sizes.get(version),
          archived: index.archived.get(version), run, t })));
  }

  // Both surfaces use the same synchronous lock, including across unmounts.
  function CardVersion({ version, sessionId, run, t, archived, size }) {
    const id = archived ? undefined : cardDrafts.ledgerKey(sessionId, version);
    const pending = cardDrafts.usePending(id);
    const guarded = async (action, extra) => {
      if (!cardDrafts.begin(id)) return { ok: false, error: { message: 'unavailable' } };
      let result;
      try { result = await run(version.id, action, { rev: version.rev, ...extra }); }
      catch (error) { result = { ok: false, error }; }
      if (!result?.ok || commandError(result, t) !== undefined) cardDrafts.release(id);
      return result;
    };
    return h(viewOf(version), { draftKey: id, card: version, size, archived,
      pending: !archived && pending, t, run: guarded });
  }

  return { ConversationCards, DecisionCard, layoutSizes, waitingVersions, useLedgerIndex, CardVersion };
}
