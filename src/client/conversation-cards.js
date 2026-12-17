export function createConversationCards({ React, h, tf, commandError, useCardReceipts, useFeatures, TaskConfirmCard, TaskAdjustCard, SleepConfirmCard, cardDrafts, CardBlock, initialValues, missingFor, TONE_ICON, CardIcon, svg, stroke, QuestionCard, DecisionCard, layoutSizes, needsDecision, archivedFor, shown, waitingVersions, guardedRun }) {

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

  function ConversationCards({ anchor, sessionId, useProjection, run, form, t }) {
    const versionKey = version => cardDrafts.ledgerKey(sessionId, version) ?? `${version.id}:${version.rev}`;
    const state = useProjection('deepPtcCards');
    const features = useFeatures(form);
    const [busy, setBusy] = React.useState(() => new Set());
    const versions = state?.versions ?? [];
    const latest = new Map(versions.map(version => [version.id, version]));
    const here = versions.filter(version => String(version.anchor ?? version.rev) === anchor && shown(features, version));
    // A card shown again in the same group keeps its place in the grid with its newest state.
    const newest = new Map(here.map(version => [version.id, version]));
    const mine = here.filter(version => newest.get(version.id) === version);
    const keys = mine.filter(version => needsDecision(version) && !archivedFor(state, version, latest))
      .map(version => 'card:' + version.id + ':' + version.rev);
    const ref = useCardReceipts(sessionId, typeof run === 'function' ? keys : []);
    const markPending = (id, pending) => setBusy(current => {
      if (current.has(id) === pending) return current;
      const next = new Set(current);
      if (pending) next.add(id); else next.delete(id);
      return next;
    });
    React.useEffect(() => {
      for (const version of versions) if (archivedFor(state, version, latest)) cardDrafts.clear(cardDrafts.ledgerKey(sessionId, version));
    }, [sessionId, state]);
    React.useEffect(() => {
      const active = new Set(versions.filter(version => !archivedFor(state, version, latest)).map(versionKey));
      setBusy(current => {
        if (!current.size) return current;
        const next = new Set([...current].filter(id => active.has(id)));
        return next.size === current.size ? current : next;
      });
    }, [sessionId, state]);
    if (!mine.length) return null;
    const guarded = version => async (action, extra) => guardedRun(version, action, extra, { run, t, pendingKey: versionKey(version), setPending: markPending });
    const sizes = layoutSizes(mine.filter(version => version.phase !== 'dismissed'));
    return h('section', { ref, className: 'dpt-cards', 'aria-label': t('cardLabel') },
      ...mine.map(version => {
        const archived = archivedFor(state, version, latest);
        if (version.phase === 'dismissed') return h(ClosedStub, { key: versionKey(version), card: version, t });
        const props = { key: versionKey(version), draftKey: archived ? undefined : cardDrafts.ledgerKey(sessionId, version),
          card: version, size: sizes.get(version), archived, pending: busy.has(versionKey(version)), t, run: guarded(version) };
        return h(viewOf(version), props);
      }));
  }

  /** One version, live, outside its place in the chat (the waiting dock). */
  function CardVersion({ version, sessionId, run, pending, t }) {
    return h(viewOf(version), { draftKey: cardDrafts.ledgerKey(sessionId, version), card: version, size: 'full', archived: undefined, pending, t, run });
  }

  return { ConversationCards, DecisionCard, layoutSizes, waitingVersions, CardVersion };
}
