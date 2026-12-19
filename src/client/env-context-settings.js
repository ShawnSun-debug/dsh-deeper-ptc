// Settings UI for pre-conversation environment context injection: master toggle, per-item switches,
// optional per-item overrides over the detected baseline, extra custom notes, live refresh and preview.
export function createEnvContextSettings({ React, h, tf, SkillSwitch, useFormValue }) {
  const ENV_CTX_API = '/deeper-ptc/env-context';
  const ITEMS = [
    { key: 'system', toggle: 'envContextSystem', custom: 'envContextSystemCustom', label: 'envCtxSystem', hint: 'envCtxSystemHint' },
    { key: 'hardware', toggle: 'envContextHardware', custom: 'envContextHardwareCustom', label: 'envCtxHardware', hint: 'envCtxHardwareHint' },
    { key: 'github', toggle: 'envContextGithub', custom: 'envContextGithubCustom', label: 'envCtxGithub', hint: 'envCtxGithubHint' },
    { key: 'npm', toggle: 'envContextNpm', custom: 'envContextNpmCustom', label: 'envCtxNpm', hint: 'envCtxNpmHint' },
  ];

  function EnvContextSettings({ form, t }) {
    const enabled = useFormValue(form, 'envContextEnabled') !== false;
    const writable = form?.getSnapshot?.()?.writable !== false && form !== undefined;
    const [detected, setDetected] = React.useState(null);
    const [probing, setProbing] = React.useState(false);
    const [probeError, setProbeError] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [saveState, setSaveState] = React.useState('');
    const [draft, setDraft] = React.useState({
      envContextSystemCustom: '',
      envContextHardwareCustom: '',
      envContextGithubCustom: '',
      envContextNpmCustom: '',
      envContextCustom: '',
    });
    const dirty = React.useRef(false);
    const formSnapshot = form?.getSnapshot?.()?.value;

    React.useEffect(() => {
      if (!formSnapshot || dirty.current) return;
      setDraft({
        envContextSystemCustom: String(formSnapshot.envContextSystemCustom ?? ''),
        envContextHardwareCustom: String(formSnapshot.envContextHardwareCustom ?? ''),
        envContextGithubCustom: String(formSnapshot.envContextGithubCustom ?? ''),
        envContextNpmCustom: String(formSnapshot.envContextNpmCustom ?? ''),
        envContextCustom: String(formSnapshot.envContextCustom ?? ''),
      });
    }, [formSnapshot?.envContextSystemCustom, formSnapshot?.envContextHardwareCustom, formSnapshot?.envContextGithubCustom, formSnapshot?.envContextNpmCustom, formSnapshot?.envContextCustom]);

    React.useEffect(() => {
      let live = true;
      if (typeof fetch !== 'function') return () => { live = false; };
      fetch(ENV_CTX_API).then(res => res.ok ? res.json() : Promise.reject(new Error('load'))).then(data => {
        if (live && data?.snapshot) setDetected(data);
      }).catch(() => { if (live) setProbeError(true); });
      return () => { live = false; };
    }, []);

    async function mutate(ops) {
      if (!writable) return false;
      const snap = form.getSnapshot();
      return await form.mutate(ops, snap.revision);
    }

    async function setSwitch(key, value) {
      setSaveState('');
      try {
        const ok = await mutate([{ op: 'set', path: [key], value }]);
        if (!ok) setSaveState('failed');
      } catch {
        setSaveState('failed');
      }
    }

    async function refresh() {
      if (typeof fetch !== 'function') return;
      setProbing(true);
      setProbeError(false);
      try {
        const res = await fetch(ENV_CTX_API + '/refresh', { method: 'POST' });
        if (!res.ok) throw new Error('refresh');
        const data = await res.json();
        if (data?.snapshot) setDetected(data);
      } catch {
        setProbeError(true);
      } finally {
        setProbing(false);
      }
    }

    async function saveText(event) {
      event.preventDefault();
      if (!writable) return;
      setSaving(true);
      setSaveState('');
      try {
        const ops = Object.entries(draft).map(([path, value]) => ({ op: 'set', path: [path], value: value.trim().slice(0, 2000) }));
        const ok = await mutate(ops);
        if (ok) {
          dirty.current = false;
          setSaveState('saved');
          void refresh();
        } else {
          setSaveState('failed');
        }
      } catch {
        setSaveState('failed');
      } finally {
        setSaving(false);
      }
    }

    const updateField = (key, value) => {
      dirty.current = true;
      setSaveState('');
      setDraft(prev => ({ ...prev, [key]: value }));
    };

    const snapshot = detected?.snapshot;
    const baselineOf = key => snapshot?.[key]?.summary || t('envCtxDetecting');
    const itemStates = {
      system: useFormValue(form, 'envContextSystem') !== false,
      hardware: useFormValue(form, 'envContextHardware') !== false,
      github: useFormValue(form, 'envContextGithub') !== false,
      npm: useFormValue(form, 'envContextNpm') !== false,
    };

    return h('form', { className: 'dpt-envctx', onSubmit: saveText },
      h('div', { className: 'dpt-side-section' },
        h('div', { className: 'dpt-side-label' },
          h('span', null, t('envCtxEnabled')),
          h(SkillSwitch, { on: enabled, label: t('envCtxEnabled'), disabled: !writable, onChange: value => { void setSwitch('envContextEnabled', value); } })),
        h('p', { className: 'dpt-side-note' }, t('envCtxHint'))),
      h('div', { className: 'dpt-envctx-bar' },
        h('button', { type: 'button', className: 'dpt-link', disabled: probing, onClick: () => { void refresh(); } }, t(probing ? 'envCtxRefreshing' : 'envCtxRefresh')),
        probeError ? h('span', { className: 'dpt-side-note', role: 'alert' }, t('envCtxProbeFailed')) : null),
      h('div', { className: 'dpt-envctx-items', 'data-disabled': !enabled ? '' : undefined },
        ...ITEMS.map(item => {
          const on = itemStates[item.key];
          return h('div', { key: item.key, className: 'dpt-envctx-item' },
            h('div', { className: 'dpt-side-label' },
              h('span', null, t(item.label)),
              h(SkillSwitch, { on, label: t(item.label), disabled: !writable || !enabled, onChange: value => { void setSwitch(item.toggle, value); } })),
            h('p', { className: 'dpt-side-note dpt-envctx-baseline' }, tf(t, 'envCtxBaseline', { value: baselineOf(item.key) })),
            h('input', {
              type: 'text',
              className: 'dpt-envctx-input',
              value: draft[item.custom],
              disabled: !writable || !enabled || !on,
              placeholder: t(item.hint),
              'aria-label': t(item.label) + ' ' + t('envCtxOverrideLabel'),
              onChange: event => updateField(item.custom, event.target.value),
            }));
        }),
        h('div', { className: 'dpt-envctx-item' },
          h('label', { className: 'dpt-side-label', htmlFor: 'dpt-envctx-custom' }, t('envCtxCustom')),
          h('textarea', {
            id: 'dpt-envctx-custom',
            className: 'dpt-envctx-textarea',
            rows: 3,
            value: draft.envContextCustom,
            disabled: !writable || !enabled,
            placeholder: t('envCtxCustomHint'),
            onChange: event => updateField('envContextCustom', event.target.value),
          }))),
      h('div', { className: 'dpt-envctx-actions' },
        h('button', { type: 'submit', disabled: !writable || saving, style: { padding: '6px 14px' } }, t(saving ? 'saving' : 'save')),
        saveState ? h('span', { className: 'dpt-side-note', role: saveState === 'failed' ? 'alert' : 'status' }, t(saveState)) : null),
      detected?.preview ? h('details', { className: 'dpt-envctx-preview' },
        h('summary', null, t('envCtxPreview')),
        h('pre', null, detected.preview)) : null);
  }

  return { EnvContextSettings };
}
