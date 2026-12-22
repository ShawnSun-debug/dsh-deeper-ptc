// Deep sleep mode of one session, arranged by panel-sections.js.
export function createSleepSection(deps) {
  const { React, h, tf, SkillSwitch, commandFailure, commandResult, projectionValue } = deps;
  // Deep sleep mode: the same switch and label row as Deep creative mode. Turning it on only arms the
  // mode; the model asks the batch and the user's confirmation starts the run.
  function DeepSleepSection({ sessionId, useProjection, runSleep, compact, t }) {
    const state = projectionValue(useProjection, 'deepPtcSleep');
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState();
    const wait = state?.wait;
    const waiting = Array.isArray(wait?.names) && wait.names.length > 0;
    const [now, setNow] = React.useState(() => Date.now());
    React.useEffect(() => {
      if (!waiting) return undefined;
      setNow(Date.now());
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }, [waiting, wait?.at]);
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
    // The description stays the same whatever the phase, except while the run waits for running
    // work: then it names what it waits for and for how long.
    let note;
    if (waiting) {
      const seconds = Math.max(0, Math.floor((now - (wait.at ?? now)) / 1000));
      const time = seconds < 60 ? tf(t, 'sleepWaitSeconds', { seconds })
        : tf(t, 'sleepWaitMinutes', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
      note = tf(t, 'sleepWaiting', { names: wait.names.join(', '), time });
    } else {
      note = t(compact ? (state?.phase === 'running' ? 'sleepRunning' : 'sleepNeedsConfirmation') : 'sleepHintOff');
    }
    return h('section', { className: 'dpt-side-section dpt-side-sleep', 'aria-label': t('sleepSection'), 'data-on': on ? '' : undefined },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('sleepSection')),
        h(SkillSwitch, { on, label: t('sleepSection'), disabled: busy || !ready, onChange: next => { void toggle(next); } })),
      h('p', { className: 'dpt-side-note', 'data-wait': waiting ? '' : undefined, title: compact ? t('sleepHintOff') : undefined }, note),
      message ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, message) : null);
  }

  return { DeepSleepSection };
}
