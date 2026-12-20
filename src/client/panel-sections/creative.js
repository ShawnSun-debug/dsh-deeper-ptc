// Deep creative mode and the virtual DSH card, arranged by panel-sections.js.
export function createCreativeSection(deps) {
  const { React, h, commandCode, stripCode, commandError, commandResult, commandFailure, SkillSwitch, projectionValue, HOST, PLUGIN } = deps;
  // Deep creative mode in one place: the switch, and the virtual DSH with a status card the panel
  // keeps current by itself (lib/virtual-dsh.mjs). Nothing here reaches the chat or the model.
  function CreativeSection({ runCreative, runVirtual, useProjection, t }) {
    const state = projectionValue(useProjection, 'deepPtcCreative');
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState(null);
    // A subagent conversation gets no switch; the layer also refuses the command there.
    if (state?.subagent === true || typeof runCreative !== 'function') return null;
    const on = state?.on === true;
    async function toggle(next) {
      if (busy) return;
      setBusy(true);
      setMessage(null);
      try {
        const outcome = await runCreative({ action: next ? 'on' : 'off' });
        const failure = commandFailure(outcome);
        if (failure !== undefined) throw new Error(failure);
        const result = commandResult(outcome);
        if (result?.kind === 'error') throw new Error(result.text);
      } catch (error) { setMessage(String(error?.message ?? error).slice(0, 180)); }
      finally { setBusy(false); }
    }
    return h('section', { className: 'dpt-side-section dpt-side-creative', 'aria-label': t('creativeSwitch'), 'data-on': on ? '' : undefined },
      h('div', { className: 'dpt-side-label' }, h('span', { title: t('creativeHint') }, t('creativeSwitch')),
        h(SkillSwitch, { on, label: t('creativeSwitch'), disabled: busy, onChange: next => { void toggle(next); } })),
      message ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, message) : null,
      on && typeof runVirtual === 'function' ? h(VirtualDshCard, { runVirtual, useProjection, t }) : null);
  }

  const VIRTUAL_BUSY = ['preparing', 'installing', 'adding package', 'starting', 'restarting', 'stopping'];

  function VirtualDshCard({ runVirtual, useProjection, t }) {
    // The server pushes every change through this projection, whoever started the virtual DSH; the
    // command answer only fills in until the first push arrives.
    const pushed = projectionValue(useProjection, 'deepPtcVirtual')?.status;
    const [answered, setStatus] = React.useState({ state: 'unknown' });
    const status = pushed && pushed.state !== 'unknown' ? pushed : answered;
    const [pending, setPending] = React.useState(false);
    const wantOpen = React.useRef(false);
    const call = React.useCallback(async payload => {
      let result;
      try { result = await runVirtual(payload); } catch (error) { setStatus({ state: 'failed', error: String(error?.message ?? error) }); return; }
      const text = commandResult(result)?.text;
      if (commandCode(text) === 'virtual') { try { setStatus(JSON.parse(stripCode(text))); return; } catch { /* below */ } }
      setStatus({ state: 'failed', error: commandError(result, t) ?? stripCode(text) });
    }, [runVirtual, t]);
    // One status call subscribes this conversation; later changes arrive as pushes.
    React.useEffect(() => { void call({ op: 'status' }); }, [call]);
    const open = React.useCallback(() => {
      if (!status.url) return;
      try { HOST.ctx?.get?.('sidebarRight')?.openTab('browser', { params: { url: status.url } }); }
      catch (error) { console.warn(`[${PLUGIN}] virtual DSH did not open:`, error); }
    }, [status.url]);
    // A start from this card opens the sidebar once the virtual DSH is ready.
    React.useEffect(() => { if (status.state === 'running' && wantOpen.current) { wantOpen.current = false; open(); } }, [status.state, open]);
    const act = async payload => { setPending(true); try { await call(payload); } finally { setPending(false); } };
    const state = status.state ?? 'unknown';
    const running = state === 'running';
    const busy = pending || VIRTUAL_BUSY.includes(state);
    return h('div', { className: 'dpt-virtual', 'data-state': state, 'aria-label': t('virtualTitle') },
      h('div', { className: 'dpt-virtual-head' },
        h('span', { className: 'dpt-virtual-dot', 'data-state': state, 'aria-hidden': 'true' }),
        h('span', { className: 'dpt-virtual-title', title: t('virtualHint') }, t('virtualTitle'))),
      state === 'failed' && status.error ? h('p', { className: 'dpt-virtual-error', role: 'alert' }, String(status.error).slice(0, 300)) : null,
      h('div', { className: 'dpt-side-buttons' },
        running ? h('button', { type: 'button', className: 'dpt-btn', 'data-primary': '', onClick: open }, t('virtualOpen'))
          : h('button', { type: 'button', className: 'dpt-btn', disabled: busy, title: t('virtualHint'), onClick: () => { wantOpen.current = true; void act({ op: 'start' }); } }, t('virtualStart')),
        running || (busy && state !== 'stopping') ? h('button', { type: 'button', className: 'dpt-btn', disabled: pending || state === 'stopping',
          onClick: () => { wantOpen.current = false; void act({ op: 'stop' }); } }, t('virtualStop')) : null));
  }

  return { CreativeSection };
}
