// The Deeper PTC side panel: the subagent list and the sections (panel-sections.js) in the order the user
// set by dragging or with the keyboard, remembered per browser. panel-host.js places it on screen.
export function createSidePanel({ React, h, tf, HOST, PLUGIN, formValue, featureTree, ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection, InterfaceSection, SharedBoardSection, projectionValue, readStored, writeStored }) {
  // ---------------------------------------------------------------------------------------------
  // The Deeper PTC panel. Subagent rows follow the official subagent catalog and timing projections;
  // a row opens the official subagent chat in the right sidebar.
  // ---------------------------------------------------------------------------------------------
  // A safety cap only: the panel lists every subagent and the list scrolls inside its section.
  const AGENT_ROWS = 200;

  function subagentRows(sessions, rootId, now) {
    const catalogOf = id => {
      const value = sessions?.projectionsBySession?.[id]?.values?.subagentCatalog ?? sessions?.byId?.[id]?.projectionValues?.subagentCatalog;
      return Array.isArray(value) ? value : [];
    };
    const rows = [];
    const seen = new Set([rootId]);
    const visit = (parentId, depth) => {
      if (depth > 2) return;
      for (const entry of catalogOf(parentId)) {
        if (rows.length >= AGENT_ROWS) return;
        if (typeof entry?.id !== 'string' || seen.has(entry.id)) continue;
        seen.add(entry.id);
        const summary = sessions?.byId?.[entry.id];
        const timing = summary?.projectionValues?.subagentTiming;
        const external = entry.mode === 'external';
        // The parent's catalog refreshes only when the official dropdown opens; the session list carries
        // each session's live running flag.
        const running = !external && (entry.activity === 'running' || summary?.running === true);
        const completed = !external && entry.activity === 'inactive' && timing?.lastTurnCompleted === true;
        const duration = timing === undefined || external ? undefined : timing.active === undefined ? timing.settledMs
          : timing.settledMs + Math.max(0, (running ? now : timing.active.through) - timing.active.since);
        rows.push({ id: entry.id, parentId, mode: entry.mode, depth,
          label: entry.label ?? summary?.title ?? summary?.displayTitle ?? entry.id,
          state: external ? 'external' : running ? 'running' : completed ? 'completed' : 'idle',
          duration: Number.isFinite(duration) ? duration : undefined });
        visit(entry.id, depth + 1);
      }
    };
    visit(rootId, 0);
    return rows;
  }

  // The panel, capsule and working indicator all show the same subagent rows. A fraction of a
  // second old is indistinguishable on screen and saves a full catalog walk on each streamed update.
  function useSubagentRows(sessions, sessionId, now, enabled = true) {
    const rowsRef = React.useRef({ at: 0, rows: [] });
    if (enabled && now - rowsRef.current.at >= 400) rowsRef.current = { at: now, rows: subagentRows(sessions, sessionId, now) };
    return enabled ? rowsRef.current.rows : [];
  }

  function formatDuration(ms, t) {
    const total = Math.floor(Math.max(0, ms) / 1000);
    const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
    if (h > 0) return tf(t, 'durationHours', { h, m });
    if (total >= 60) return tf(t, 'durationMinutes', { m: Math.floor(total / 60), s });
    return tf(t, 'durationSeconds', { s });
  }

  function openSubagent(row) {
    const sidebar = HOST.ctx?.get?.('sidebarRight');
    if (typeof sidebar?.openResource === 'function') {
      const query = new URLSearchParams({ parent: row.parentId, mode: row.mode ?? 'unknown' });
      sidebar.openResource(`dsh-resource://subagentchat/session/${encodeURIComponent(row.id)}?${query}`, { kind: 'subagentchat', preferNewPane: true });
      return;
    }
    const workspace = HOST.ctx?.get?.('uiWorkspace');
    if (typeof workspace?.openSession === 'function') {
      workspace.openSession({ parentSessionId: row.parentId, childSessionId: row.id, mode: row.mode });
    }
  }

  function DeepPtcPanel({ sessionId, useSessions, useProjection, useJobs, watchJobs, reset, reply, runProject, runVirtual, runCreative, runSleep, form, inline, hostSections, t }) {
    const sessions = typeof useSessions === 'function' ? useSessions(state => state) : undefined;
    const preset = projectionValue(useProjection, 'agentPreset');
    const activity = projectionValue(useProjection, 'deepPtcActivity');
    const [now, setNow] = React.useState(() => Date.now());
    const deep = preset === 'deeper-ptc';
    const cachedRows = useSubagentRows(sessions, sessionId, now, deep);
    // The host's own panel lists the subagents; ours lists them only when it does not.
    const rows = deep && !hostSections?.has('subagents') ? cachedRows : [];
    const running = rows.filter(row => row.state === 'running').length;
    React.useEffect(() => {
      if (running === 0) return undefined;
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }, [running > 0]);
    const stateText = row => row.state === 'running' ? t('agentRunning') : row.state === 'completed' ? t('agentCompleted') : row.state === 'external' ? t('agentExternal') : t('agentIdle');
    // The feature tree (features.js): a section shows only while its feature takes effect.
    const features = featureTree(key => formValue(form, key));
    // A section whose feature is off says so where it is, instead of a blank that reads as missing.
    const disabled = label => hostSections && deep
      ? h('section', { className: 'dpt-side-section', 'aria-label': t(label) },
        h('div', { className: 'dpt-side-label' }, t(label), h('span', { className: 'dpt-side-hint' }, t('panelFeatureOff'))))
      : null;
    return h('div', { className: 'dpt-panel', 'data-inline': inline ? '' : undefined, 'aria-label': t('sideTitle') },
      h('div', { className: 'dpt-side-body' },
        !deep ? h('section', { className: 'dpt-side-section' }, h('p', { className: 'dpt-side-note' }, t('sideOtherMode'))) : null,
        h(SortableSections, { t, sections: [
        { key: 'environment', label: t('environment'), node: form ? h(EnvironmentSection, { form, t }) : null },
        { key: 'sleep', label: t('sleepSection'), node: deep && features.effective('deepSleep') && typeof runSleep === 'function'
          ? h(DeepSleepSection, { sessionId, useProjection, runSleep, compact: !!hostSections, t }) : disabled('sleepSection') },
        { key: 'creative', label: t('creativeSwitch'), node: deep && features.effective('creativeMode') ? h(CreativeSection, { runCreative, runVirtual, useProjection, t }) : disabled('creativeSwitch') },
        { key: 'project', label: t('projectTab'), node: deep && features.effective('projectCards') ? h(ProjectSection, { sessionId, useProjection, reply, runProject, form, t }) : disabled('projectTab') },
        { key: 'board', label: t('boardTitle'), node: deep && features.effective('sharedBoard') ? h(SharedBoardSection, { sessionId, form, t }) : disabled('boardTitle') },
        // Always present in Deeper PTC, one line while empty: a first subagent fills the section instead
        // of inserting it and pushing the sections below down.
        { key: 'agents', label: t('agentsTitle'), node: deep ? h('section', { className: 'dpt-side-section dpt-side-agents', 'aria-label': t('agentsTitle'), 'data-compact': rows.length ? undefined : '' },
          h('div', { className: 'dpt-side-label' }, h('span', null, t('agentsTitle')),
            h('span', { className: 'dpt-side-hint' }, rows.length === 0 ? t('sideNone')
              : [running ? tf(t, 'jobsRunningCount', { count: running }) : '', tf(t, 'agentsCount', { count: rows.length })].filter(Boolean).join(' · '))),
          rows.length ? h('ol', { className: 'dpt-agents-list' }, ...rows.map(row =>
            h('li', { key: row.id }, h('button', { type: 'button', className: 'dpt-agent', 'data-state': row.state,
              'aria-label': `${row.label} · ${stateText(row)}`, style: { '--dpt-depth': row.depth },
              disabled: row.state === 'external', title: t('agentOpen'), onClick: () => openSubagent(row) },
              h('span', { className: 'dpt-agent-dot', 'aria-hidden': 'true' }),
              h('span', { className: 'dpt-agent-name', title: row.label }, row.label),
              row.duration !== undefined ? h('span', { className: 'dpt-agent-duration' }, formatDuration(row.duration, t)) : null)))) : null) : null },
        { key: 'jobs', label: t('jobsTitle'), node: deep ? (typeof useJobs === 'function' && typeof watchJobs === 'function'
          ? h(LiveBackgroundJobs, { key: `jobs:${sessionId}`, sessionId, useJobs, watchJobs, t })
          : h(BackgroundJobs, { key: `jobs:${sessionId}`, jobs: sessions?.jobsBySession?.[sessionId], t })) : null },
        { key: 'outputs', label: t('outputsTitle'), node: deep ? h(OutputsSection, { sessionId, outputs: activity?.outputs, t }) : null },
        { key: 'tools', label: t('toolsSection'), node: deep && typeof reset === 'function' ? h(ToolStateControls, { sessionId, useProjection, reset, t }) : null },
        { key: 'interface', label: t('interfaceSection'), node: deep && form ? h(InterfaceSection, { form, t }) : null },
        ].filter(section => {
          if (!hostSections) return true;
          const owners = { agents: ['subagents'], jobs: ['background-jobs'], outputs: ['outputs', 'output-files', 'artifacts'] };
          return !owners[section.key]?.some(id => hostSections.has(id));
        }) })));
  }

  // The order of the side panel's sections, chosen by dragging their handles; kept per browser.
  const SECTION_ORDER_KEY = `${PLUGIN}:panel-order`;

  const SECTION_KEYS = ['environment', 'sleep', 'creative', 'project', 'board', 'agents', 'jobs', 'outputs', 'tools', 'interface'];

  function normalizeOrder(value) {
    const known = Array.isArray(value) ? value.filter((key, index) => SECTION_KEYS.includes(key) && value.indexOf(key) === index) : [];
    return [...known, ...SECTION_KEYS.filter(key => !known.includes(key))];
  }

  const SECTION_ORDER = {
    value: undefined, subs: new Set(),
    get() {
      if (this.value === undefined) {
        try {
          const saved = JSON.parse(readStored(SECTION_ORDER_KEY) ?? '[]');
          this.value = normalizeOrder(saved);
          if (Array.isArray(saved) && saved.some(key => !SECTION_KEYS.includes(key))) {
            writeStored(SECTION_ORDER_KEY, JSON.stringify(this.value));
          }
        } catch { this.value = [...SECTION_KEYS]; }
      }
      return this.value;
    },
    set(next) { this.value = normalizeOrder(next); writeStored(SECTION_ORDER_KEY, JSON.stringify(this.value)); for (const listener of this.subs) listener(); },
    subscribe(listener) { this.subs.add(listener); return () => this.subs.delete(listener); },
  };

  // Move one section before another (or to the end), keeping hidden sections where they were.
  function moveSection(order, key, before) {
    const rest = order.filter(item => item !== key);
    const index = before === undefined ? rest.length : rest.indexOf(before);
    const at = index < 0 ? rest.length : index;
    return [...rest.slice(0, at), key, ...rest.slice(at)];
  }

  const COLLAPSED_SECTIONS_KEY = `${PLUGIN}:panel-collapsed-sections`;

  function normalizeCollapsed(value) {
    return Array.isArray(value) ? value.filter((key, index) => SECTION_KEYS.includes(key) && value.indexOf(key) === index) : [];
  }

  const COLLAPSED_SECTIONS = {
    value: undefined, subs: new Set(),
    get() {
      if (this.value === undefined) {
        try {
          this.value = normalizeCollapsed(JSON.parse(readStored(COLLAPSED_SECTIONS_KEY) ?? '[]'));
        } catch { this.value = []; }
      }
      return this.value;
    },
    toggle(key) {
      const current = this.get();
      this.value = current.includes(key) ? current.filter(item => item !== key) : [...current, key];
      writeStored(COLLAPSED_SECTIONS_KEY, JSON.stringify(this.value));
      for (const listener of this.subs) listener();
    },
    clear() {
      if (this.get().length === 0) return;
      this.value = [];
      writeStored(COLLAPSED_SECTIONS_KEY, '[]');
      for (const listener of this.subs) listener();
    },
    subscribe(listener) { this.subs.add(listener); return () => this.subs.delete(listener); },
  };

  const GripIcon = () => h('svg', { width: 10, height: 14, viewBox: '0 0 10 14', 'aria-hidden': 'true' },
    ...[2, 7, 12].flatMap(y => [h('circle', { key: `a${y}`, cx: 3, cy: y, r: 1.1, fill: 'currentColor' }), h('circle', { key: `b${y}`, cx: 7, cy: y, r: 1.1, fill: 'currentColor' })]));

  const ChevronIcon = () => h('svg', { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', 'aria-hidden': 'true' },
    h('path', { d: 'M2.5 3.75L5 6.25L7.5 3.75', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round' }));

  function isDefaultOrder(order) {
    return order.length === SECTION_KEYS.length && order.every((key, index) => key === SECTION_KEYS[index]);
  }

  function SortableSections({ sections, t }) {
    const order = React.useSyncExternalStore(listener => SECTION_ORDER.subscribe(listener), () => SECTION_ORDER.get(), () => SECTION_ORDER.get());
    const collapsed = React.useSyncExternalStore(listener => COLLAPSED_SECTIONS.subscribe(listener), () => COLLAPSED_SECTIONS.get(), () => COLLAPSED_SECTIONS.get());
    const [dragging, setDragging] = React.useState();
    const [drop, setDrop] = React.useState();
    const visible = sections.filter(section => section.node).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    const customized = !isDefaultOrder(order) || collapsed.length > 0;
    const after = key => visible[visible.findIndex(section => section.key === key) + 1]?.key;
    const shift = (key, step) => {
      const index = visible.findIndex(section => section.key === key);
      if (visible[index + step] === undefined) return;
      // Up: before the previous section. Down: before the section after the next one (or last).
      SECTION_ORDER.set(moveSection(order, key, step < 0 ? visible[index - 1].key : visible[index + 2]?.key));
    };
    const resetLayout = () => {
      SECTION_ORDER.set([...SECTION_KEYS]);
      COLLAPSED_SECTIONS.clear();
    };
    // Pointer dragging: the handle captures the pointer, the section under it becomes the drop
    // target, and its upper or lower half decides whether the dragged one lands before or after it.
    const locate = event => {
      const found = typeof document !== 'undefined' ? document.elementFromPoint?.(event.clientX, event.clientY)?.closest?.('.dpt-sortable') : undefined;
      const key = found?.getAttribute?.('data-key');
      if (!key) return undefined;
      const box = found.getBoundingClientRect?.();
      const lower = box ? event.clientY > box.top + box.height / 2 : false;
      return { key, side: lower ? 'after' : 'before' };
    };
    const finish = () => { setDragging(undefined); setDrop(undefined); };
    return h(React.Fragment, null,
      ...visible.map((section, index) => {
        const isCollapsed = collapsed.includes(section.key);
        return h('div', { key: section.key, className: 'dpt-sortable', 'data-key': section.key,
          'data-collapsed': isCollapsed ? '' : undefined,
          'data-dragging': dragging === section.key ? '' : undefined,
          'data-drop': drop?.key === section.key && dragging !== section.key ? drop.side : undefined },
          h('button', { type: 'button', className: 'dpt-grip', 'aria-label': tf(t, 'panelMove', { name: section.label }), title: t('panelMoveHint'),
            onPointerDown: event => {
              if (event.button !== undefined && event.button !== 0) return;
              event.preventDefault?.();
              try { event.currentTarget?.setPointerCapture?.(event.pointerId); } catch { /* the drag still follows the pointer */ }
              setDragging(section.key);
            },
            onPointerMove: event => {
              if (dragging !== section.key) return;
              const next = locate(event);
              if (next?.key !== drop?.key || next?.side !== drop?.side) setDrop(next);
            },
            onPointerUp: event => {
              if (dragging !== section.key) return;
              const target = locate(event) ?? drop;
              if (target && target.key !== section.key) {
                SECTION_ORDER.set(moveSection(order, section.key, target.side === 'after' ? after(target.key) : target.key));
              }
              finish();
            },
            onPointerCancel: finish,
            onKeyDown: event => {
              if (event.key === 'ArrowUp' && index > 0) { event.preventDefault(); shift(section.key, -1); }
              else if (event.key === 'ArrowDown' && index < visible.length - 1) { event.preventDefault(); shift(section.key, 1); }
            } }, h(GripIcon)),
          h('button', { type: 'button', className: 'dpt-fold-btn', 'aria-expanded': !isCollapsed,
            'aria-label': tf(t, isCollapsed ? 'panelExpand' : 'panelCollapse', { name: section.label }),
            title: tf(t, isCollapsed ? 'panelExpand' : 'panelCollapse', { name: section.label }),
            onClick: () => COLLAPSED_SECTIONS.toggle(section.key) }, h(ChevronIcon)),
          section.node);
      }),
      customized ? h('div', { className: 'dpt-panel-foot' },
        h('button', { type: 'button', className: 'dpt-link', title: t('panelResetLayoutHint'), onClick: resetLayout }, t('panelResetLayout'))) : null);
  }

  return { subagentRows, useSubagentRows, DeepPtcPanel };
}
