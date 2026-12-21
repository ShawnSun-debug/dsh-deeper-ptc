// Tool state and the execution environment of one session, arranged by panel-sections.js.
export function createToolSections(deps) {
  const { React, h, tf, commandText, commandFailure, commandResult, useSettingsForm, allowedEnvironments, effectiveEnvironment, envLabel, shellLabel } = deps;
  function ToolStateControls({ sessionId, useProjection, reset, t }) {
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState(null);
    const generation = React.useRef(0);
    React.useEffect(() => { generation.current++; setBusy(false); setMessage(null); return () => { generation.current++; }; }, [sessionId]);
    let preset, state;
    try {
      if (typeof useProjection !== 'function') return null;
      preset = useProjection('agentPreset');
      state = useProjection('deepPtcTools');
    } catch { return null; }
    if (preset !== 'deeper-ptc') return null;
    // The failure list needs the tool-state projection; the reset command does not.
    const failed = state && typeof state === 'object' ? state.report?.tools ?? [] : [];
    async function reload() {
      const current = generation.current;
      setBusy(true); setMessage(null);
      try {
        const outcome = await reset();
        if (current !== generation.current) return;
        const failure = commandFailure(outcome);
        if (failure !== undefined) throw new Error(failure);
        const result = commandResult(outcome);
        if (result === undefined) {
          setMessage({ key: 'toolResetFailed', reason: 'toolResetUnavailable' });
          return;
        }
        if (result?.kind !== 'success') throw new Error(result?.text);
        setMessage({ key: 'toolResetDone' });
      } catch (error) {
        if (current === generation.current) {
          const detail = String(error?.message ?? error ?? '').slice(0, 220);
          setMessage({ key: 'toolResetFailed', detail });
        }
      }
      finally { if (current === generation.current) setBusy(false); }
    }
    return h('section', { className: 'dpt-side-section dpt-side-tools', 'aria-label': t('toolsSection'), 'data-compact': failed.length || message ? undefined : '' },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('toolsSection')),
        h('span', { className: 'dpt-side-tail' },
          h('span', { className: 'dpt-side-hint', 'data-tone': failed.length ? 'warn' : 'ok' }, failed.length ? `${t('toolFailures')} ${failed.length}` : t('toolsOk')),
          h('button', { type: 'button', className: 'dpt-link', onClick: reload, disabled: busy, title: t('toolResetHint'), 'aria-label': t('toolReset'), 'aria-busy': busy },
            busy ? t('toolResetBusy') : t('toolResetShort')))),
      failed.length ? h('div', { className: 'dpt-tool-failures', role: 'status' },
        h('p', null, t('toolFailureHint')),
        h('ul', null, ...failed.map(row => h('li', { key: row.name }, h('code', null, row.name), ` — ${row.provider}`)))) : null,
      message ? h('p', { className: 'dpt-side-note', role: 'status', 'data-tone': message.key === 'toolResetDone' ? 'ok' : 'error' },
        [t(message.key), message.reason ? t(message.reason) : commandText(message.detail, t)].filter(Boolean).join(' ')) : null);
  }

  function EnvironmentSection({ form, t }) {
    const state = useSettingsForm(form);
    const [saving, setSaving] = React.useState(false);
    const [message, setMessage] = React.useState(null);
    const [distribution, setDistribution] = React.useState(undefined);
    const [bashPath, setBashPath] = React.useState(undefined);
    if (!form || state.status === 'unavailable') return null;
    if (state.status !== 'ready' || !state.value) return h('section', { className: 'dpt-side-section' }, h('p', { className: 'dpt-side-note' }, t('loading')));
    const value = state.value;
    const platform = value.hostPlatform;
    const environment = value.environment ?? 'auto';
    const editingBash = platform === 'win32' && (environment === 'bash' || bashPath !== undefined);
    const bashDraft = bashPath ?? value.shellExecutable ?? '';
    const effective = effectiveEnvironment(environment, platform, value.hostArch);
    const choices = (Array.isArray(value.shellChoices) ? value.shellChoices : []).filter(item => item && typeof item.id === 'string');
    const disabled = !state.writable || saving;
    const savedDistribution = value.wslDistribution ?? '';
    const draft = distribution ?? savedDistribution;
    async function save(ops, label) {
      setSaving(true); setMessage(null);
      try {
        const ok = await form.mutate(ops, form.getSnapshot().revision);
        if (!ok) throw new Error('rejected');
        setMessage({ tone: 'ok', label });
        return true;
      } catch {
        setMessage({ tone: 'error' });
        return false;
      } finally { setSaving(false); }
    }
    function choose(next) {
      if (platform === 'win32' && next === 'bash') {
        if (environment !== 'bash') setBashPath('');
        setMessage(null);
        return;
      }
      setBashPath(undefined);
      if (next === environment) return;
      const family = effectiveEnvironment(next, platform, value.hostArch);
      const current = choices.find(item => item.id === value.shellExecutable);
      const ops = [{ op: 'set', path: ['environment'], value: next }];
      // A shell picked for another family would not apply; fall back to the official lookup.
      if (value.shellExecutable && current?.family !== family) ops.push({ op: 'set', path: ['shellExecutable'], value: '' });
      void save(ops, next === 'auto' ? { key: 'envAuto' } : envLabel(next, t));
    }
    async function saveDistribution(event) {
      event?.preventDefault?.();
      const next = draft.trim();
      if (next === savedDistribution) { setDistribution(undefined); return; }
      if (await save([{ op: 'set', path: ['wslDistribution'], value: next }], next ? `WSL (${next})` : 'WSL')) setDistribution(undefined);
    }
    async function saveBash(event) {
      event.preventDefault();
      const next = bashDraft.trim();
      if (!next || (environment === 'bash' && next === value.shellExecutable)) return;
      if (await save([{ op: 'set', path: ['environment'], value: 'bash' },
        { op: 'set', path: ['shellExecutable'], value: next }], 'Bash')) setBashPath(undefined);
    }
    const familyChoices = choices.filter(item => item.family === effective);
    let note;
    if (message?.tone === 'error') note = t('envFailed');
    else if (message) {
      const label = message.label;
      const env = typeof label === 'string' ? label : label.key ? t(label.key) : shellLabel(label.shell, t);
      note = tf(t, 'envSaved', { env });
    } else if (!state.writable) note = t('readOnly');
    else if (environment === 'auto') note = tf(t, 'envAutoNow', { env: envLabel(effective, t) });
    const envOptions = allowedEnvironments(platform, value.hostArch);
    return h('section', { className: 'dpt-side-section', 'aria-label': t('environment') },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('environment')), h('span', { className: 'dpt-side-hint', title: t('envThisSession') }, t('envForNew'))),
      h('div', { className: 'dpt-seg dpt-env-seg', 'data-count': envOptions.length, role: 'radiogroup', 'aria-label': t('environment') },
        ...envOptions.map(option => h('button', { key: option, type: 'button', role: 'radio', className: 'dpt-seg-btn',
          'aria-checked': option === (editingBash ? 'bash' : environment), disabled,
          title: t(platform === 'win32' && option === 'bash' ? 'windowsBash' : option),
          onClick: () => choose(option) }, envLabel(option, t)))),
      editingBash ? h(React.Fragment, null,
        h('form', { className: 'dpt-field', onSubmit: saveBash },
          h('input', { className: 'dpt-input', value: bashDraft, disabled, placeholder: t('bashPath'), 'aria-label': t('bashPath'),
            onChange: event => { setBashPath(event.target.value); setMessage(null); } }),
          (environment !== 'bash' || bashDraft.trim() !== value.shellExecutable)
            ? h('button', { type: 'submit', className: 'dpt-btn', disabled: disabled || !bashDraft.trim() }, t('save')) : null),
        h('p', { className: 'dpt-side-note' }, t('bashPathHint'))) : null,
      !editingBash && effective === 'wsl' ? h('form', { className: 'dpt-field', onSubmit: saveDistribution },
        h('input', { className: 'dpt-input', value: draft, disabled, placeholder: t('envDefaultDistribution'), 'aria-label': t('distribution'),
          title: t('distributionHint'), onChange: event => { setDistribution(event.target.value); setMessage(null); } }),
        draft.trim() !== savedDistribution ? h('button', { type: 'submit', className: 'dpt-btn', disabled }, t('save')) : null) : null,
      !editingBash && effective !== 'wsl' && familyChoices.length > 0 ? h('div', { className: 'dpt-field' },
        h('select', { className: 'dpt-select', value: value.shellExecutable ?? '', disabled, 'aria-label': t('shell'), title: t('shellHint'),
          onChange: event => { const item = familyChoices.find(choice => choice.id === event.target.value);
            void save([{ op: 'set', path: ['shellExecutable'], value: event.target.value }], item ? { shell: item.label } : { key: 'shellAuto' }); } },
        h('option', { value: '' }, t('shellAuto')), ...familyChoices.map(item => h('option', { key: item.id, value: item.id }, shellLabel(item.label, t))))) : null,
      note ? h('p', { className: 'dpt-side-note', role: 'status', 'data-tone': message?.tone }, note) : null);
  }

  return { ToolStateControls, EnvironmentSection };
}
