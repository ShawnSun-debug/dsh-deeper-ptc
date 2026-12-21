// Settings UI for pre-conversation environment context injection: master toggle, per-item switches,
// optional per-item overrides over the detected baseline, extra custom notes, live refresh and preview.
const ENV_CONTEXT_ITEMS = [
  { key: 'system', toggle: 'envContextSystem', custom: 'envContextSystemCustom', label: 'envCtxSystem', hint: 'envCtxSystemHint' },
  { key: 'hardware', toggle: 'envContextHardware', custom: 'envContextHardwareCustom', label: 'envCtxHardware', hint: 'envCtxHardwareHint' },
  { key: 'github', toggle: 'envContextGithub', custom: 'envContextGithubCustom', label: 'envCtxGithub', hint: 'envCtxGithubHint' },
  { key: 'npm', toggle: 'envContextNpm', custom: 'envContextNpmCustom', label: 'envCtxNpm', hint: 'envCtxNpmHint' },
];
const ENV_CONTEXT_LABELS = { system: '系统', hardware: '硬件', github: 'GitHub', npm: 'npm' };
const ENV_CONTEXT_HEADING = '## 运行环境基准（对话前注入）';

function clipOverride(value) {
  return typeof value === 'string' ? value.trim().slice(0, 2000) : '';
}

export function renderClientPreview(snapshot, state, draft, t) {
  if (!state?.enabled) return t('envCtxPreviewDisabled');
  const lines = [];
  for (const item of ENV_CONTEXT_ITEMS) {
    if (!state?.[item.key]) continue;
    const source = snapshot?.[item.key];
    const baseline = item.key === 'hardware'
      ? (source?.displaySummary || source?.summary || '')
      : (source?.summary || '');
    const value = clipOverride(draft?.[item.custom]) || baseline;
    if (value) lines.push(`- ${ENV_CONTEXT_LABELS[item.key]}：${value}`);
  }
  const custom = clipOverride(draft?.envContextCustom);
  if (custom) {
    const indented = custom.includes('\n') ? `\n${custom.split(/\r?\n/u).map(line => `  ${line}`).join('\n')}` : '';
    lines.push(`- 自定义：${indented || custom}`);
  }
  if (lines.length === 0) return t('envCtxPreviewEmpty');
  return [ENV_CONTEXT_HEADING, ...lines].join('\n');
}

export function createEnvContextSettings({ React, h, tf, SkillSwitch, useFormValue }) {
  const ENV_CTX_API = '/deeper-ptc/env-context';

  function EnvContextSettings({ form, t }) {
    const enabled = useFormValue(form, 'envContextEnabled') !== false;
    const writable = form?.getSnapshot?.()?.writable !== false && form !== undefined;
    const [detected, setDetected] = React.useState(null);
    const [probing, setProbing] = React.useState(false);
    const [probeError, setProbeError] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [saveState, setSaveState] = React.useState('');
    const [dirty, setDirty] = React.useState(false);
    const [openOverrides, setOpenOverrides] = React.useState(() => new Set());
    const [draft, setDraft] = React.useState({
      envContextSystemCustom: '',
      envContextHardwareCustom: '',
      envContextGithubCustom: '',
      envContextNpmCustom: '',
      envContextCustom: '',
    });
    const dirtyRef = React.useRef(false);
    const markDirty = value => {
      dirtyRef.current = value;
      setDirty(value);
    };
    const toggleOverride = key => setOpenOverrides(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
    const formSnapshot = form?.getSnapshot?.()?.value;

    React.useEffect(() => {
      if (!formSnapshot || dirtyRef.current) return;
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
        if (!ok) setSaveState('saveFailed');
      } catch {
        setSaveState('saveFailed');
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
          markDirty(false);
          setSaveState('envCtxSaved');
          void refresh();
        } else {
          setSaveState('saveFailed');
        }
      } catch {
        setSaveState('saveFailed');
      } finally {
        setSaving(false);
      }
    }

    const updateField = (key, value) => {
      markDirty(true);
      setSaveState('');
      setDraft(prev => ({ ...prev, [key]: value }));
    };

    const snapshot = detected?.snapshot;
    const baselineOf = key => {
      if (key === 'hardware') return snapshot?.hardware?.displaySummary || snapshot?.hardware?.summary || t('envCtxDetecting');
      return snapshot?.[key]?.summary || t('envCtxDetecting');
    };
    const itemStates = {
      system: useFormValue(form, 'envContextSystem') !== false,
      hardware: useFormValue(form, 'envContextHardware') !== false,
      github: useFormValue(form, 'envContextGithub') !== false,
      npm: useFormValue(form, 'envContextNpm') !== false,
    };
    const preview = renderClientPreview(snapshot, { enabled, ...itemStates }, draft, t);
    const hasCustomNotes = draft.envContextCustom.trim() !== '';

    return h('form', { className: 'dpt-envctx', onSubmit: saveText },
      h('div', { className: 'dpt-side-section' },
        h('div', { className: 'dpt-side-label' },
          h('span', null, t('envCtxEnabled')),
          h('span', { className: 'dpt-envctx-head-tools' },
            h('button', { type: 'button', className: 'dpt-link', disabled: probing, onClick: () => { void refresh(); } }, t(probing ? 'envCtxRefreshing' : 'envCtxRefresh')),
            h(SkillSwitch, { on: enabled, label: t('envCtxEnabled'), disabled: !writable, onChange: value => { void setSwitch('envContextEnabled', value); } }))),
        h('p', { className: 'dpt-side-note' }, t('envCtxHint')),
        probeError ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, t('envCtxProbeFailed')) : null),
      h('div', { className: 'dpt-envctx-items', 'data-disabled': !enabled ? '' : undefined },
        ...ENV_CONTEXT_ITEMS.map(item => {
          const on = itemStates[item.key];
          const hasOverride = draft[item.custom] !== '';
          const clearable = writable && hasOverride;
          const expanded = openOverrides.has(item.key) || hasOverride;
          return h('div', { key: item.key, className: 'dpt-envctx-item', 'data-overridden': hasOverride ? '' : undefined },
            h('div', { className: 'dpt-side-label' },
              h('span', { className: 'dpt-envctx-title' }, t(item.label),
                hasOverride ? h('span', { className: 'dpt-badge-mini' }, t('envCtxOverridden')) : null),
              h('span', { className: 'dpt-envctx-head-tools' },
                h('button', { type: 'button', className: 'dpt-link dpt-envctx-toggle', 'aria-expanded': expanded,
                  disabled: !enabled || !on, onClick: () => toggleOverride(item.key) },
                t(expanded ? 'envCtxHideCustom' : 'envCtxCustomize')),
                h(SkillSwitch, { on, label: t(item.label), disabled: !writable || !enabled, onChange: value => { void setSwitch(item.toggle, value); } }))),
            h('p', { className: 'dpt-side-note dpt-envctx-baseline' }, tf(t, 'envCtxBaseline', { value: baselineOf(item.key) })),
            expanded ? h('div', { className: 'dpt-envctx-row' },
              h('input', {
                type: 'text',
                className: 'dpt-envctx-input',
                value: draft[item.custom],
                disabled: !writable || !enabled || !on,
                placeholder: t(item.hint),
                'aria-label': t(item.label) + ' ' + t('envCtxOverrideLabel'),
                onChange: event => updateField(item.custom, event.target.value),
              }),
              clearable ? h('button', {
                type: 'button',
                className: 'dpt-envctx-clear',
                onClick: () => updateField(item.custom, ''),
              }, t('envCtxClear')) : null) : null);
        }),
        h('details', { className: 'dpt-envctx-custom-box', open: hasCustomNotes || undefined },
          h('summary', null, t('envCtxCustom'), hasCustomNotes ? h('span', { className: 'dpt-badge-mini' }, t('envCtxOverridden')) : null),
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
        h('button', { type: 'submit', className: 'dpt-btn dpt-btn-primary', disabled: !writable || saving }, t(saving ? 'saving' : 'save')),
        dirty ? h('span', { className: 'dpt-side-note', role: 'status', 'data-tone': 'warn' }, t('envCtxUnsaved')) : null,
        saveState ? h('span', { className: 'dpt-side-note', role: saveState === 'saveFailed' ? 'alert' : 'status', 'data-tone': saveState === 'saveFailed' ? 'error' : 'ok' }, t(saveState)) : null),
      detected ? h('details', { className: 'dpt-envctx-preview' },
        h('summary', null, t('envCtxPreview')),
        h('pre', null, preview)) : null);
  }

  return { EnvContextSettings };
}
