// Deep sleep mode of one session, arranged by panel-sections.js.
export function createSleepSection(deps) {
  const { React, h, SkillSwitch, commandFailure, commandResult, projectionValue } = deps;
  // One conversation's environment, subagents, jobs, outputs, SSH and tool state.
  // Deep sleep mode: the same switch and label row as Deep creative mode. Turning it on only arms the
  // mode; the model asks the batch and the user's confirmation starts the run.
  function DeepSleepSection({ sessionId, useProjection, runSleep, compact, t }) {
    const state = projectionValue(useProjection, 'deepPtcSleep');
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState();
    const on = state?.on === true;
    const ready = typeof runSleep === 'function';
    async function toggle(next) {
      if (!ready) return;
      setBusy(true);
      setMessage(undefined);
      try {
        const outcome = await runSleep({ action: next ? 'on' : 'off' });
        const failure = commandFailure(outcome);
        if (failure !== undefined) throw new Error(failure);
        const result = commandResult(outcome);
        if (result?.kind === 'error') throw new Error(result.text);
      } catch (error) {
        setMessage(String(error?.message ?? error).slice(0, 180));
      } finally {
        setBusy(false);
      }
    }
    // The description stays the same whatever the phase: progress belongs to the conversation's own
    // cards, not to the sidebar.
    return h('section', { className: 'dpt-side-section dpt-side-sleep', 'aria-label': t('sleepSection'), 'data-on': on ? '' : undefined },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('sleepSection')),
        h(SkillSwitch, { on, label: t('sleepSection'), disabled: busy || !ready, onChange: next => { void toggle(next); } })),
      h('p', { className: 'dpt-side-note', title: compact ? t('sleepHintOff') : undefined },
        t(compact ? (state?.phase === 'running' ? 'sleepRunning' : 'sleepNeedsConfirmation') : 'sleepHintOff')),
      message ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, message) : null);
  }

  return { DeepSleepSection };
}
