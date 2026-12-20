// Background jobs of one session, arranged by panel-sections.js.
export function createJobSections(deps) {
  const { React, h, tf } = deps;
  // Most jobs are commands that settle in well under a second (half of them in a real session took
  // under 0.5 s). Listing each one made the panel jump on every command, so the list holds only jobs
  // that run long enough to matter, keeps a finished row briefly in place, and leaves the counts to
  // the section header, which never changes height.
  const JOB_SHOW_AFTER = 1500;

  const JOB_LINGER = 4000;

  const JOB_ROWS = 4;

  const JOB_MEMORY = 40;

  const LIVE_JOB = new Set(['running', 'stopping']);

  const JOB_STATUS = new Map([
    ['running', 'jobRunning'], ['stopping', 'jobStopping'], ['completed', 'jobCompleted'],
    ['killed', 'jobKilled'], ['failed', 'jobFailed'], ['ended', 'jobEnded'],
  ]);

  /**
   * What one panel view knows about this session's jobs. The desktop roster drops a job the moment it
   * settles, and its timestamps come from another clock, so the view keeps its own record:
   *   jobs   the last row of every job seen (a live job that leaves the roster becomes `ended`);
   *   ended  when this view saw a live job stop running, on the view's clock;
   *   shown  the jobs that already had a row, which keep it until they leave.
   */

  function jobMemory() {
    return { jobs: new Map(), ended: new Map(), shown: new Set() };
  }

  function rememberJobs(memory, roster, now) {
    const incoming = new Set();
    for (const job of roster ?? []) {
      incoming.add(job.id);
      const before = memory.jobs.get(job.id);
      if (!LIVE_JOB.has(job.status) && before !== undefined && LIVE_JOB.has(before.status)) memory.ended.set(job.id, now);
      memory.jobs.set(job.id, job);
    }
    for (const [id, job] of memory.jobs) {
      if (incoming.has(id) || !LIVE_JOB.has(job.status)) continue;
      memory.jobs.set(id, { ...job, status: 'ended' });
      memory.ended.set(id, now);
    }
    const settled = [...memory.jobs.values()].filter(job => !LIVE_JOB.has(job.status));
    for (const job of settled.slice(0, Math.max(0, settled.length - JOB_MEMORY))) {
      memory.ended.delete(job.id); memory.jobs.delete(job.id); memory.shown.delete(job.id);
    }
    return [...memory.jobs.values()];
  }

  /** The jobs to list, in start order so rows keep their place, and the counts for the header. */

  function jobRows(memory, now) {
    const known = [...memory.jobs.values()].filter(job => JOB_STATUS.has(job.status));
    const live = known.filter(job => LIVE_JOB.has(job.status));
    const settled = known.filter(job => !LIVE_JOB.has(job.status));
    const endedAt = job => memory.ended.get(job.id) ?? job.finishedAt ?? 0;
    const lingering = job => memory.ended.has(job.id) && now - memory.ended.get(job.id) < JOB_LINGER;
    const long = job => job.status === 'stopping' || now - job.startedAt >= JOB_SHOW_AFTER;
    const shown = [...live.filter(job => memory.shown.has(job.id) || long(job)),
      ...settled.filter(job => memory.shown.has(job.id) && lingering(job))].sort((left, right) => left.startedAt - right.startedAt);
    const recent = [...settled].sort((left, right) => endedAt(right) - endedAt(left));
    // The clock runs while a job is live or a finished row is still in place.
    const ticking = live.length > 0 || settled.some(job => memory.shown.has(job.id) && lingering(job));
    return { live, settled, failed: settled.filter(job => job.status === 'failed').length, shown, recent, ticking };
  }

  function useClock(active, interval = 500) {
    const [now, setNow] = React.useState(() => Date.now());
    React.useEffect(() => {
      if (!active) return undefined;
      setNow(Date.now());
      const timer = setInterval(() => setNow(Date.now()), interval);
      return () => clearInterval(timer);
    }, [active, interval]);
    return now;
  }

  function BackgroundJobs({ jobs: roster, t }) {
    const [open, setOpen] = React.useState(false);
    const memory = React.useRef(null);
    memory.current ??= jobMemory();
    rememberJobs(memory.current, roster, Date.now());
    // A first look at the current time decides whether the clock needs to run at all.
    const now = useClock(jobRows(memory.current, Date.now()).ticking);
    const { live, settled, failed, shown, recent } = jobRows(memory.current, now);
    for (const job of shown) memory.current.shown.add(job.id);
    const row = job => {
      const label = String(job.label || job.kind || job.id).split('\n')[0];
      return h('li', { key: job.id, className: 'dpt-job', 'data-state': job.status },
        h('span', { className: 'dpt-agent-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'dpt-agent-name', title: job.label || label }, label),
        h('span', { className: 'dpt-agent-duration' }, t(JOB_STATUS.get(job.status))));
    };
    const title = t('jobsTitle');
    const counts = [live.length ? tf(t, 'jobsRunningCount', { count: live.length }) : '', settled.length ? tf(t, 'jobsDoneCount', { count: settled.length }) : '']
      .filter(Boolean).join(' · ');
    const visible = shown.slice(0, JOB_ROWS);
    return h('section', { className: 'dpt-side-section dpt-side-jobs', 'aria-label': title, 'data-compact': visible.length || open ? undefined : '' },
      h('div', { className: 'dpt-side-label' }, h('span', null, title),
        h('span', { className: 'dpt-side-tail' },
          failed ? h('span', { className: 'dpt-side-hint', 'data-tone': 'warn' }, tf(t, 'jobsFailedCount', { count: failed })) : null,
          settled.length ? h('button', { type: 'button', className: 'dpt-link dpt-side-count', 'aria-expanded': open, title: t(open ? 'jobsHideRecent' : 'jobsShowRecent'),
            onClick: () => setOpen(!open) }, counts)
            : h('span', { className: 'dpt-side-hint', title: counts ? undefined : t('jobsEmpty') }, counts || t('sideNone')))),
      visible.length ? h('ul', { className: 'dpt-jobs-list' }, ...visible.map(row),
        shown.length > visible.length ? h('li', { className: 'dpt-jobs-more' }, tf(t, 'jobsMore', { count: shown.length - visible.length })) : null) : null,
      open && recent.length ? h('ul', { className: 'dpt-jobs-list dpt-jobs-recent', 'aria-label': t('jobsShowRecent') }, ...recent.slice(0, 6).map(row)) : null);
  }

  // Desktop RCs expose the jobs roster through a dedicated service. Other hosts include it in sessions.
  function LiveBackgroundJobs({ sessionId, useJobs, watchJobs, t }) {
    const jobs = useJobs(state => state.rows[sessionId]);
    React.useEffect(() => watchJobs(sessionId), [sessionId, watchJobs]);
    return h(BackgroundJobs, { jobs, t });
  }

  return { BackgroundJobs, LiveBackgroundJobs };
}
