// Question cards and the shared decision card.
export function createCardQuestions({ React, h, tf, commandError, cardDrafts, ChoiceBlock, present, svg, stroke }) {
  // ---- Question cards ---------------------------------------------------------------------------
  const QuestionIcon = () => svg(16, [h('circle', { key: 1, cx: 8, cy: 8, r: 6, ...stroke }),
    h('path', { key: 2, d: 'M6.3 6.4a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.4M8 11.3v.1', ...stroke })]);

  function initialAnswers(card) {
    if (card.result?.answers) return card.result.answers;
    const answers = {};
    if (card.review) return answers;
    for (const question of card.questions ?? []) if (question.recommended !== undefined) answers[question.id] = question.recommended;
    return answers;
  }

  const CUSTOM = Symbol('custom answer');
  function QuestionField({ question, value, setValue, disabled, answered, review, t }) {
    if (question.type === 'text') {
      if (answered) return h('p', { className: 'dpt-cq-answer' }, value || '—');
      return h('textarea', { className: 'dpt-cq-text', rows: 2, value: value ?? '', placeholder: question.placeholder, disabled,
        'aria-label': question.prompt, onChange: event => setValue(event.target.value) });
    }
    const block = { name: question.id, options: question.options, multiple: question.type === 'multi' };
    if (answered) {
      if (value?.custom !== undefined) return h('p', { className: 'dpt-cq-answer' }, value.custom);
      // An answered question shows only what was chosen.
      const picked = new Set(Array.isArray(value) ? value : value === undefined ? [] : [value]);
      return h('div', { className: 'dpt-cc-tags' }, ...question.options.filter(option => picked.has(option.value))
        .map(option => h('span', { key: option.value, className: 'dpt-cc-tag', 'data-tone': 'success' }, option.label)));
    }
    // Every option question ends with 「其他」: the options may not cover what the user means, and a
    // written answer reaches the model exactly like a chosen one.
    const custom = value?.custom !== undefined;
    const options = [...block.options, { value: CUSTOM, label: t('reviewOther') }];
    return h(React.Fragment, null,
      h(ChoiceBlock, { block: { ...block, options }, value: custom ? CUSTOM : value, disabled,
        setValue: next => {
          if (next === CUSTOM || (Array.isArray(next) && next.includes(CUSTOM) && !custom)) setValue({ custom: value?.custom ?? '' });
          else setValue(Array.isArray(next) ? next.filter(v => v !== CUSTOM) : next);
        } }),
      custom ? h('textarea', { className: 'dpt-cq-text', autoFocus: true, rows: 2, value: value.custom, maxLength: 1000, disabled,
        placeholder: t(review ? 'reviewRewriteHint' : 'questionOtherHint'), 'aria-label': question.prompt,
        onChange: e => setValue({ custom: e.target.value }) }) : null);
  }

  function QuestionCard({ card, archived, run, pending, t, onAnswer, kicker, children, draftKey }) {
    const [draft, setAnswers] = cardDrafts.useField(draftKey, 'answers', () => initialAnswers(card));
    const answers = card.result?.answers ?? draft;
    const [message, setMessage] = React.useState();
    const live = archived === undefined;
    const answered = card.phase === 'answered';
    const questions = live && card.review ? card.questions.slice(0, 1) : card.questions ?? [];
    const missing = questions.filter(question => question.optional !== true && !present(answers[question.id]?.custom?.trim() ?? answers[question.id]));
    async function submit(event) {
      event?.preventDefault?.();
      setMessage(undefined);
      if (!live || pending || missing.length) return;
      if (onAnswer) {
        try { setMessage(await onAnswer(answers.decision)); } catch (error) { setMessage(String(error?.message ?? error)); }
        return;
      }
      const error = commandError(await run('answer', { answers }), t);
      if (error !== undefined) setMessage(error);
    }
    // A briefing card's answer is recorded at once but reaches the model only when the whole batch is
    // answered, so it says "recorded" rather than "sent".
    const status = answered ? { phase: 'stopped', text: t(card.briefing ? 'questionRecorded' : 'questionAnswered') }
      : live ? { phase: 'question', text: t('questionWaiting') } : { phase: 'archived', text: t('questionUnanswered') };
    // A briefing card names the batch and its place in it, so the user knows how many are still open.
    const heading = card.briefing && Number.isSafeInteger(card.seriesIndex) && Number.isSafeInteger(card.seriesTotal)
      ? tf(t, 'questionBatch', { index: card.seriesIndex, total: card.seriesTotal })
      : t(kicker ?? (card.kind === 'task-ask' ? 'taskAskKicker' : card.review === 'brief' ? 'briefClarify' : card.review === 'project' ? 'projectClarify' : 'questionKicker'));
    // The confirmation card of an unattended run shows the settings it will follow as a short table.
    const summary = Array.isArray(card.summary) && card.summary.length > 0
      ? h('dl', { className: 'dpt-cc-rows dpt-cq-summary' }, ...card.summary.flatMap((row, index) => [
        h('dt', { key: `k${index}` }, row.label), h('dd', { key: `v${index}` }, row.value ?? '')]))
      : null;
    return h('form', { className: 'dpt-cc dpt-cq', 'data-answered': answered ? '' : undefined, 'data-archived': live ? undefined : archived,
      'data-family': card.review === 'project' ? 'project' : card.review === 'brief' || card.kind === 'task-ask' ? 'task' : undefined,
      'aria-label': card.title, onSubmit: event => { void submit(event); } },
      h('header', { className: 'dpt-cc-head' },
        h('span', { className: 'dpt-cc-icon dpt-cq-icon' }, h(QuestionIcon)),
        h('div', { className: 'dpt-cc-titles' },
          h('span', { className: 'dpt-cq-kicker' }, heading),
          h('span', { className: 'dpt-cc-title' }, card.title),
          card.subtitle ? h('span', { className: 'dpt-cc-sub' }, card.subtitle) : null),
        h('span', { className: 'dpt-cc-pill', 'data-phase': status.phase, role: 'status' }, status.text)),
      summary,
      h('ol', { className: 'dpt-cq-list' }, ...questions.map((question, index) => h('li', { key: question.id, className: 'dpt-cq-item' },
        card.title === question.prompt && onAnswer ? null : h('p', { className: 'dpt-cq-prompt' }, h('span', { className: 'dpt-cq-num' }, index + 1), question.prompt,
          question.group ? h('span', { className: 'dpt-cq-group' }, t('taskGroup_' + question.group)) : null,
          question.optional ? h('span', { className: 'dpt-cq-optional' }, t('questionOptional')) : null),
        children,
        h(QuestionField, { question, value: answers[question.id], answered, disabled: pending || !live, review: card.review, t,
          setValue: value => { setAnswers(current => ({ ...current, [question.id]: value })); setMessage(undefined); } })))),
      message ? h('p', { className: 'dpt-cc-errors', role: 'alert' }, message) : null,
      live ? h('footer', { className: 'dpt-cc-foot' },
        h('p', { className: 'dpt-cc-note' }, missing.length > 0 ? tf(t, 'questionRemaining', { count: missing.length }) : t('questionReady')),
        h('div', { className: 'dpt-cc-actions' },
          h('button', { type: 'submit', className: 'dpt-cc-btn', 'data-primary': '', disabled: pending || missing.length > 0, 'aria-busy': pending }, t('questionSubmit')))) : null);
  }

  function DecisionCard({ kind, title, text, review, selected, children, onDecide, outcome, feedback, allowYes = true, t, draftKey }) {
    const [busy, setBusy] = React.useState(false);
    const variants = review?.options;
    const candidates = variants?.map(option => ({ value: option.value, label: option.label,
      hint: [option.text !== option.label ? option.text : '', option.hint].filter(Boolean).join(' · ') })) ??
      [{ value: 'yes', label: text }];
    const question = { id: 'decision', type: 'single', prompt: review?.question ?? title,
      options: [...(allowYes ? candidates : []), { value: 'no', label: t('reviewSkip') }] };
    const value = outcome === 'returned' ? { custom: feedback } : outcome === 'declined' ? 'no' : selected ?? 'yes';
    const card = { title: question.prompt, review: kind, questions: [question], phase: outcome ? 'answered' : 'open',
      ...(outcome ? { result: { answers: { decision: value } } } : {}) };
    async function submit(answer) {
      setBusy(true);
      try { return await onDecide(answer); } finally { setBusy(false); }
    }
    return h(QuestionCard, { card, draftKey, archived: outcome, kicker: kind === 'brief' ? 'briefTitle' : 'projectTab',
      onAnswer: submit, pending: busy, t }, children);
  }

  return { QuestionCard, DecisionCard };
}
