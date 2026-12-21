// The task cards and the deep sleep confirmation as they render in the chat and in the waiting dock.
// Bodies come from lib/tasks/task-bodies.mjs and lib/sleep/sleep-body.mjs; every answer goes to the
// server through the card command, which records it and tells the model itself.
export function createTaskCards({ React, h, tf, commandError, cardDrafts }) {
  const SECTION_ORDER = ['goal', 'constraint', 'acceptance', 'context'];
  const stroke = { stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' };
  const TaskIcon = () => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    h('rect', { x: 3, y: 2.5, width: 10, height: 11, rx: 2, ...stroke }),
    h('path', { d: 'm5.5 6.5 1.2 1.2 2.3-2.4M5.5 10.5h5', ...stroke }));
  const MoonIcon = () => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    h('path', { d: 'M12.8 9.6A5.2 5.2 0 0 1 6.4 3.2a5.2 5.2 0 1 0 6.4 6.4Z', ...stroke }));

  /** Send one answer; resolves to an error text or undefined. */
  async function answer(run, answers, t) {
    try { return commandError(await run('answer', { answers }), t); } catch (error) { return String(error?.message ?? error); }
  }

  function Head({ card, icon, kicker, status, t }) {
    return h('header', { className: 'dpt-cc-head' },
      h('span', { className: 'dpt-cc-icon dpt-cq-icon' }, h(icon)),
      h('div', { className: 'dpt-cc-titles' },
        h('span', { className: 'dpt-cq-kicker' }, t(kicker)),
        h('span', { className: 'dpt-cc-title' }, card.title)),
      status ? h('span', { className: 'dpt-cc-pill', 'data-phase': status.phase, role: 'status' }, status.text) : null);
  }

  // A waiting card says so; a settled one names the decision; an archived one says why it is closed.
  function statusOf(card, archived, decided, t) {
    if (card.phase === 'answered' && decided) return { phase: 'stopped', text: decided };
    if (archived === 'unanswered') return { phase: 'archived', text: t('cardUnanswered') };
    if (archived === 'superseded') return { phase: 'archived', text: t('cardSuperseded') };
    if (archived !== undefined) return { phase: 'archived', text: t('questionUnanswered') };
    return { phase: 'question', text: t('questionWaiting') };
  }

  /** Task items grouped by section, each beside the words it quotes (or marked inferred). */
  function ItemGroups({ items, notes, onNote, editing, pending, t }) {
    return h('div', { className: 'dpt-tb-body' }, ...SECTION_ORDER.map(section => {
      const rows = items.filter(item => item.section === section);
      if (!rows.length) return null;
      return h('div', { key: section, className: 'dpt-tb-group' },
        h('span', { className: 'dpt-tb-group-label' }, t('taskSection_' + section)),
        h('ul', { className: 'dpt-tb-items' }, ...rows.map(item => h('li', { key: item.id, className: 'dpt-tb-item', 'data-status': item.status ?? (item.done ? 'done' : undefined) },
          h('span', { className: 'dpt-tb-id' }, item.id),
          h('div', { className: 'dpt-tb-main' },
            h('span', { className: 'dpt-tb-text' }, item.text),
            item.quote ? h('span', { className: 'dpt-tb-quote' }, tf(t, 'taskQuote', { quote: item.quote })) : null,
            item.done?.evidence ? h('span', { className: 'dpt-tb-quote' }, tf(t, 'taskEvidence', { evidence: item.done.evidence })) : null,
            editing ? h('input', { className: 'dpt-cc-input', disabled: pending, value: notes?.[item.id] ?? '', placeholder: t('taskItemNote'),
              'aria-label': tf(t, 'taskItemNoteFor', { id: item.id }), onChange: event => onNote(item.id, event.target.value) }) : null),
          item.inferred ? h('span', { className: 'dpt-tb-basis' }, t('taskInferred')) : null))));
    }));
  }

  function Foot({ message, note, children }) {
    return h(React.Fragment, null,
      message ? h('p', { className: 'dpt-cc-errors', role: 'alert' }, message) : null,
      h('footer', { className: 'dpt-cc-foot' }, note ? h('p', { className: 'dpt-cc-note' }, note) : h('span'),
        h('div', { className: 'dpt-cc-actions' }, children)));
  }
  const button = (label, onClick, { primary, danger, disabled } = {}) => h('button', { key: label, type: 'button', className: 'dpt-cc-btn',
    'data-primary': primary ? '' : undefined, 'data-danger': danger ? '' : undefined, disabled, onClick }, label);

  function useAnswerRun(run, t) {
    const [message, setMessage] = React.useState();
    const send = async answers => { setMessage(await answer(run, answers, t)); };
    return { message, setMessage, send };
  }

  function useRevision(run, t, draftKey, forced = false) {
    const { message, setMessage, send } = useAnswerRun(run, t);
    const [editing, setRevising] = cardDrafts.useField(draftKey, 'editing', false);
    const [note, setNote] = cardDrafts.useField(draftKey, 'note', '');
    const revising = forced || editing;
    const onChange = event => { setNote(event.target.value); setMessage(undefined); };
    const revise = extra => send({ decision: 'revise', ...(note.trim() ? { note } : {}), ...(extra ?? {}) });
    return { message, setMessage, send, revising, setRevising, note, onChange, revise };
  }

  function ReviseNote({ t, note, onChange, pending }) {
    return h('textarea', { className: 'dpt-cq-text', disabled: pending, value: note, placeholder: t('taskReviseNote'), 'aria-label': t('taskReviseNote'), onChange });
  }

  function reviseButtons({ t, pending, onBack, onSend, sendDisabled }) {
    return [
      onBack ? button(t('taskBack'), onBack, { disabled: pending }) : null,
      button(t('taskSendRevision'), onSend, { primary: true, disabled: sendDisabled }),
    ];
  }

  // ---- task-confirm -----------------------------------------------------------------------------
  function TaskConfirmCard({ card, archived, run, pending, t, draftKey }) {
    const live = archived === undefined;
    const refused = card.requiresHostShutdown === true;
    const { message, setMessage, send, revising, setRevising, note, onChange, revise } = useRevision(run, t, draftKey, refused);
    const [notes, setNotes] = cardDrafts.useField(draftKey, 'notes', {});
    const result = card.result?.answers;
    const decided = result?.decision === 'confirm' ? t('taskConfirmed') : result?.decision === 'revise' ? t('taskRevising') : undefined;
    const kicker = refused ? 'taskHostRefused' : card.mode === 'keep' ? 'taskKeepKicker' : card.mode === 'reconfirm' ? 'taskReconfirmKicker' : 'taskConfirmKicker';
    const hasRevision = note.trim() !== '' || Object.values(notes).some(text => text.trim() !== '');
    return h('section', { className: 'dpt-cc dpt-cq dpt-tb', 'data-family': 'task', 'data-answered': card.phase === 'answered' ? '' : undefined,
      'data-archived': live ? undefined : archived, 'aria-label': card.title },
      h(Head, { card, icon: TaskIcon, kicker, status: statusOf(card, archived, decided, t), t }),
      refused ? h('p', { className: 'dpt-tk-host-warning', role: live ? 'alert' : undefined }, t('taskHostWarning')) : null,
      card.note ? h('p', { className: 'dpt-cc-note dpt-tk-lead' }, card.note) : null,
      h(ItemGroups, { items: card.items ?? [], notes, editing: live && revising, pending, t,
        onNote: (id, text) => { setNotes(current => ({ ...current, [id]: text })); setMessage(undefined); } }),
      result?.decision === 'revise' ? h('p', { className: 'dpt-cq-answer' }, [result.note, ...Object.entries(result.notes ?? {}).map(([id, text]) => `${id}: ${text}`)].filter(Boolean).join('\n')) : null,
      live && revising ? h('div', { className: 'dpt-tk-revise' }, h(ReviseNote, { t, note, onChange, pending })) : null,
      live ? h(Foot, { message, note: t(revising ? 'taskReviseHint' : card.mode === 'keep' ? 'taskKeepHint' : 'taskConfirmHint') },
        revising
          ? reviseButtons({ t, pending, onBack: refused ? null : () => setRevising(false), onSend: () => { void revise({ notes }); }, sendDisabled: pending || !hasRevision })
          : [button(t('taskRevise'), () => setRevising(true), { disabled: pending }),
            button(t(card.mode === 'keep' ? 'taskKeep' : 'taskConfirm'), () => { void send({ decision: 'confirm' }); }, { primary: true, disabled: pending })])
        : null);
  }

  // ---- task-adjust ------------------------------------------------------------------------------
  function AdjustRow({ row, kept, onToggle, live, t }) {
    if (row.op === 'drop') return h('li', { className: 'dpt-tk-row', 'data-op': 'drop' },
      h('span', { className: 'dpt-tk-op' }, t('taskOp_drop')), h('span', { className: 'dpt-tk-after' }, t('taskDropText')),
      row.because ? h('span', { className: 'dpt-tb-quote' }, row.because) : null);
    return h('li', { className: 'dpt-tk-row', 'data-op': row.op, 'data-skipped': kept ? undefined : '' },
      h('label', { className: 'dpt-tk-pick' },
        h('input', { type: 'checkbox', checked: kept, disabled: !live, onChange: () => onToggle(row.key) }),
        h('span', { className: 'dpt-tk-op' }, t('taskOp_' + row.op)),
        row.id ? h('span', { className: 'dpt-tb-id' }, row.id) : row.section ? h('span', { className: 'dpt-tb-id' }, t('taskSection_' + row.section)) : null),
      h('div', { className: 'dpt-tk-pair' },
        row.before ? h('span', { className: 'dpt-tk-before' }, row.before) : null,
        row.after ? h('span', { className: 'dpt-tk-after' }, row.after) : null),
      row.because ? h('span', { className: 'dpt-tb-quote' }, row.because) : null);
  }

  function TaskAdjustCard({ card, archived, run, pending, t, draftKey }) {
    const live = archived === undefined;
    const result = card.result?.answers;
    const [skip, setSkip] = cardDrafts.useField(draftKey, 'skip', () => new Set(result?.skip ?? []));
    const [note, setNote] = cardDrafts.useField(draftKey, 'note', '');
    const { message, setMessage, send } = useAnswerRun(run, t);
    const rows = card.rows ?? [];
    const decided = result?.decision === 'apply' ? t('taskApplied') : result?.decision === 'reject' ? t('taskRejected') : undefined;
    const toggle = key => setSkip(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
    const kept = rows.filter(row => !skip.has(row.key)).length;
    return h('section', { className: 'dpt-cc dpt-cq dpt-tb', 'data-family': 'task', 'data-answered': card.phase === 'answered' ? '' : undefined,
      'data-archived': live ? undefined : archived, 'aria-label': card.title },
      h(Head, { card, icon: TaskIcon, kicker: card.blocked ? 'taskBlockedKicker' : 'taskAdjustKicker', status: statusOf(card, archived, decided, t), t }),
      card.reason ? h('p', { className: 'dpt-cc-note dpt-tk-lead' }, card.reason) : null,
      h('ul', { className: 'dpt-tk-rows' }, ...rows.map(row => h(AdjustRow, { key: row.key, row, kept: !skip.has(row.key), onToggle: toggle, live: live && !pending, t }))),
      result?.note ? h('p', { className: 'dpt-cq-answer' }, result.note) : null,
      live ? h('div', { className: 'dpt-tk-revise' },
        h('input', { className: 'dpt-cc-input', disabled: pending, value: note, placeholder: t('taskAdjustNote'), 'aria-label': t('taskAdjustNote'),
          onChange: event => { setNote(event.target.value); setMessage(undefined); } })) : null,
      live ? h(Foot, { message, note: t('taskAdjustHint') },
        button(t('taskReject'), () => { void send({ decision: 'reject', ...note.trim() ? { note } : {} }); }, { disabled: pending }),
        button(t(rows.length > 1 ? 'taskApplySelected' : 'taskApply'), () => { void send({ decision: 'apply', skip: [...skip], ...note.trim() ? { note } : {} }); },
          { primary: true, danger: rows.some(row => row.op === 'drop'), disabled: pending || kept === 0 }))
        : null);
  }

  // ---- sleep-confirm ----------------------------------------------------------------------------
  function SleepConfirmCard({ card, archived, run, pending, t, draftKey }) {
    const live = archived === undefined;
    const result = card.result?.answers;
    const [quota, setQuota] = cardDrafts.useField(draftKey, 'quota', card.quota !== undefined ? String(card.quota) : '');
    const [waitMinutes, setWaitMinutes] = cardDrafts.useField(draftKey, 'waitMinutes', card.waitMinutes !== undefined ? String(card.waitMinutes) : '');
    const { message, setMessage, send, revising, setRevising, note, onChange, revise } = useRevision(run, t, draftKey);
    const decided = result?.decision === 'start' ? t('sleepStarted') : result?.decision === 'revise' ? t('taskRevising') : undefined;
    const rows = [...card.rows ?? [], { label: t('sleepRounds'), value: String(card.rounds ?? '') }];
    return h('section', { className: 'dpt-cc dpt-cq', 'data-family': 'sleep', 'data-answered': card.phase === 'answered' ? '' : undefined,
      'data-archived': live ? undefined : archived, 'aria-label': card.title },
      h(Head, { card, icon: MoonIcon, kicker: 'sleepConfirmKicker', status: statusOf(card, archived, decided, t), t }),
      h('div', { className: 'dpt-cc-body' },
        h('dl', { className: 'dpt-cc-rows' }, ...rows.flatMap((row, index) => [h('dt', { key: 'k' + index }, row.label), h('dd', { key: 'v' + index }, row.value)])),
        h('p', { className: 'dpt-cc-note' }, t('sleepRulesText')),
        live ? h(React.Fragment, null,
          h('label', { className: 'dpt-tk-quota' }, h('span', null, t('sleepWaitLimit')),
            h('input', { className: 'dpt-cc-input', disabled: pending, type: 'number', min: 1, max: 120, step: 1, inputMode: 'numeric', value: waitMinutes, placeholder: '10',
              onChange: event => { setWaitMinutes(event.target.value); setMessage(undefined); } })),
          h('label', { className: 'dpt-tk-quota' }, h('span', null, t('sleepQuota')),
            h('input', { className: 'dpt-cc-input', disabled: pending, type: 'number', min: 20, max: 200, step: 1, inputMode: 'numeric', value: quota, placeholder: '20',
              onChange: event => { setQuota(event.target.value); setMessage(undefined); } })))
          : h(React.Fragment, null,
            result?.waitMinutes ? h('p', { className: 'dpt-cc-note' }, tf(t, 'sleepWaitLimitChosen', { count: result.waitMinutes })) : null,
            result?.quota ? h('p', { className: 'dpt-cc-note' }, tf(t, 'sleepQuotaChosen', { count: result.quota })) : null),
        live && revising ? h(ReviseNote, { t, note, onChange, pending }) : null,
        result?.note ? h('p', { className: 'dpt-cq-answer' }, result.note) : null),
      live ? h(Foot, { message, note: t(revising ? 'taskReviseHint' : 'sleepConfirmHint') },
        revising
          ? reviseButtons({ t, pending, onBack: () => setRevising(false), onSend: () => { void revise(); }, sendDisabled: pending })
          : [button(t('taskRevise'), () => setRevising(true), { disabled: pending }),
            button(t('sleepStart'), () => { void send({ decision: 'start', ...waitMinutes.trim() ? { waitMinutes: waitMinutes.trim() } : {}, ...quota.trim() ? { quota: quota.trim() } : {} }); }, { primary: true, disabled: pending })])
        : null);
  }

  return { TaskConfirmCard, TaskAdjustCard, SleepConfirmCard, ItemGroups, SECTION_ORDER };
}
