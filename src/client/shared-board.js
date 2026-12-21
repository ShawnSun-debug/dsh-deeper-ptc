// The shared board section of the Deeper PTC side panel. Ticket data is workspace-level and read from
// the plugin's own route; the look follows upstream's team-progress board (stats, filter pills, items,
// tone colours, an expandable detail and timeline) adapted to this fork's ticket model.
export function createSharedBoard({ React, h, tf }) {
  const API = '/deeper-ptc/board';
  const FILTERS = ['all', 'open', 'claimed', 'done'];
  const STATUS_TONE = { open: 'accent', claimed: 'warn', done: 'ok' };
  const EVENT_KEYS = { created: 'boardEventCreated', claimed: 'boardEventClaimed', updated: 'boardEventUpdated',
    released: 'boardEventReleased', completed: 'boardEventCompleted', reopened: 'boardEventReopened' };
  const ERROR_KEYS = { 'no shared board for this conversation': 'boardNoWorkspace', 'shared board is off': 'boardOff',
    'shared board read failed': 'boardUnreadable', 'invalid sessionId': 'boardInvalidSession' };

  function when(at, t) {
    const time = Date.parse(at);
    if (!Number.isFinite(time)) return '';
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 60) return t('boardJustNow');
    if (seconds < 3600) return tf(t, 'boardMinutesAgo', { n: Math.round(seconds / 60) });
    if (seconds < 86400) return tf(t, 'boardHoursAgo', { n: Math.round(seconds / 3600) });
    return new Date(time).toLocaleString();
  }

  function actorName(actor, sessionId, t) {
    if (!actor) return '—';
    if (actor.sessionId === sessionId) return t('boardYou');
    return actor.title || (typeof actor.sessionId === 'string' ? actor.sessionId.slice(0, 10) : '—');
  }

  function SharedBoardSection({ sessionId, t }) {
    const [snapshot, setSnapshot] = React.useState({ loading: true, data: undefined, error: '' });
    const [filter, setFilter] = React.useState('all');
    const [expanded, setExpanded] = React.useState(() => new Set());
    const request = React.useRef(0);
    const load = React.useCallback(async (quiet = false) => {
      if (typeof fetch !== 'function') return;
      const ticket = ++request.current;
      if (!quiet) setSnapshot(previous => ({ ...previous, loading: true, error: '' }));
      try {
        const response = await fetch(`${API}?sessionId=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
        const data = await response.json().catch(() => undefined);
        if (!response.ok || data?.ok !== true || !Array.isArray(data.tickets)) {
          throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${response.status}`);
        }
        if (ticket !== request.current) return;
        setSnapshot({ loading: false, data, error: '' });
      } catch (error) {
        if (ticket !== request.current) return;
        setSnapshot(previous => ({ loading: false, data: previous.data, error: String(error?.message ?? error) }));
      }
    }, [sessionId]);

    React.useEffect(() => {
      if (!sessionId || typeof fetch !== 'function') return undefined;
      let alive = true;
      const run = quiet => { if (alive) void load(quiet); };
      run(false);
      const timer = setInterval(() => run(true), 5000);
      const onFocus = () => run(true);
      let adding = false;
      try { if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') { window.addEventListener('focus', onFocus); adding = true; } } catch { /* no window events */ }
      return () => {
        alive = false;
        request.current += 1;
        clearInterval(timer);
        if (adding) { try { window.removeEventListener('focus', onFocus); } catch { /* gone */ } }
      };
    }, [sessionId, load]);

    const data = snapshot.data;
    const counts = data?.counts ?? { all: 0, open: 0, claimed: 0, done: 0 };
    const tickets = Array.isArray(data?.tickets) ? data.tickets : [];
    const shown = filter === 'all' ? tickets : tickets.filter(ticket => ticket.status === filter);
    const toggle = id => setExpanded(previous => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

    return h('section', { className: 'dpt-side-section dpt-board', 'aria-label': t('boardTitle'), 'data-loading': snapshot.loading ? '' : undefined, 'data-empty': data && counts.all === 0 ? '' : undefined },
      h('div', { className: 'dpt-side-label' },
        h('span', { title: t('boardIntro') }, t('boardTitle')),
        h('span', { className: 'dpt-side-tail' },
          h('span', { className: 'dpt-side-hint' }, counts.all ? tf(t, 'boardCountHint', { count: counts.all }) : t('sideNone')),
          h('button', { type: 'button', className: 'dpt-link', 'aria-label': t('boardRefresh'), title: t('boardRefresh'),
            onClick: () => { void load(false); } }, t('boardRefresh')))),
      h('div', { className: 'dpt-board-stats', role: 'tablist', 'aria-label': t('boardTitle') },
        ...FILTERS.map(key => h('button', { key, type: 'button', role: 'tab', className: 'dpt-board-stat',
          'aria-selected': filter === key, 'data-tone': key === 'all' ? undefined : STATUS_TONE[key],
          onClick: () => setFilter(key) },
          h('span', { className: 'dpt-board-stat-value' }, String(counts[key] ?? 0)),
          h('span', { className: 'dpt-board-stat-label' }, t('boardFilter_' + key))))),
      snapshot.error ? h('p', { className: 'dpt-side-note dpt-board-error', role: 'alert' },
        `${t('boardLoadFailed')}: ${t(ERROR_KEYS[snapshot.error] ?? 'boardLoadFailed')}`) : null,
      !data && snapshot.loading ? h('p', { className: 'dpt-side-note' }, t('boardLoading')) : null,
      data && shown.length === 0 ? h('p', { className: 'dpt-board-empty' }, counts.all === 0 ? t('boardEmpty') : t('boardEmptyFilter')) : null,
      shown.length > 0 ? h('ul', { className: 'dpt-board-items' }, ...shown.map(ticket => {
        const open = expanded.has(ticket.id);
        const events = Array.isArray(ticket.events) ? ticket.events : [];
        const field = (label, text) => text === undefined || text === '' ? null : h('div', { className: 'dpt-board-field' },
          h('h4', null, t(label)), h('p', null, text));
        return h('li', { key: ticket.id, className: 'dpt-board-item', 'data-status': ticket.status },
          h('button', { type: 'button', className: 'dpt-board-item-head', 'aria-expanded': open, onClick: () => toggle(ticket.id) },
            h('span', { className: 'dpt-board-id' }, ticket.id),
            h('span', { className: 'dpt-board-item-title' }, ticket.title),
            h('span', { className: 'dpt-board-status', 'data-tone': STATUS_TONE[ticket.status] }, t('boardStatus_' + ticket.status))),
          h('div', { className: 'dpt-board-item-meta' },
            h('span', null, tf(t, 'boardAuthor', { name: actorName(ticket.author, sessionId, t) })),
            ticket.assignee ? h('span', null, tf(t, 'boardAssignee', { name: actorName(ticket.assignee, sessionId, t) })) : null,
            h('span', null, tf(t, 'boardUpdated', { when: when(ticket.updatedAt, t) }))),
          open ? h('div', { className: 'dpt-board-detail' },
            field('boardBackground', ticket.background),
            field('boardAsk', ticket.ask),
            field('boardAcceptance', ticket.acceptance),
            h('div', { className: 'dpt-board-field' }, h('h4', null, t('boardTimeline')),
              h('ol', { className: 'dpt-board-timeline' }, ...events.map((event, index) => h('li', { key: index },
                h('span', { className: 'dpt-board-event' }, t(EVENT_KEYS[event.type] ?? 'boardEventUpdated')),
                ' · ', actorName(event.by, sessionId, t), ' · ', when(event.at, t),
                event.text ? h(React.Fragment, null, ' ', h('span', { className: 'dpt-board-event-text' }, event.text)) : null))))) : null);
      })) : null,
      !data && !snapshot.loading && !snapshot.error ? h('p', { className: 'dpt-side-note' }, t('boardEmpty')) : null);
  }

  return { SharedBoardSection };
}
