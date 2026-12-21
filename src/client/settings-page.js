// Settings → Deeper PTC: the plugin manager card, and the settings page's three modules (basic, skills,
// cards) with their sections: environment card, notices, appearance, capsule and panel placement,
// diagnostics, the skill list and the card switches.
export function createSettingsPage({ React, h, tf, appearancePlugin, getEffects, getEffectsChoice, subscribeEffects, toggleEffects, diagnostics, SkillSwitch, SoundSettings, EnvContextSettings, useFormValue, useFeatures, allowedEnvironments, effectiveEnvironment, shellLabel, PLACEMENTS, LOCATIONS, BETTER, PANEL, usePanel, useCompactComposer, resolvePlacement }) {
  function Card({ view, form, t }) {
    const subscribe = React.useCallback(listener => form.subscribe(listener), [form]);
    const read = React.useCallback(() => form.getSnapshot(), [form]);
    const state = React.useSyncExternalStore(subscribe, read, read);
    const [environment, setEnvironment] = React.useState('auto');
    const [distribution, setDistribution] = React.useState('');
    const [shellExecutable, setShellExecutable] = React.useState('');
    const [saving, setSaving] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const [failed, setFailed] = React.useState(false);
    const draftRevision = React.useRef();
    const dirty = React.useRef(false);
    React.useEffect(() => {
      if (!state.value || dirty.current) return;
      setEnvironment(state.value.environment);
      setDistribution(state.value.wslDistribution ?? '');
      setShellExecutable(state.value.shellExecutable ?? '');
      draftRevision.current = state.revision;
    }, [state.value, state.revision]);
    if (view === 'summary') return t('summary');
    if (state.status === 'unavailable' || (state.status === 'ready' && !state.value)) {
      return h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, t('settingsUnavailable'));
    }
    if (state.status !== 'ready') return h('p', null, t('loading'));
    const platform = state.value.hostPlatform;
    const allowed = allowedEnvironments(platform, state.value.hostArch);
    const windowsBash = platform === 'win32' && environment === 'bash';
    const disabled = !state.writable || saving;
    const changed = () => {
      if (!dirty.current) draftRevision.current = state.revision;
      dirty.current = true;
      setMessage('');
    };
    async function save(event) {
      event.preventDefault();
      setSaving(true); setMessage(''); setFailed(false);
      try {
        const ok = await form.mutate([
          { op: 'set', path: ['environment'], value: environment },
          { op: 'set', path: ['wslDistribution'], value: distribution.trim() },
          { op: 'set', path: ['shellExecutable'], value: windowsBash ? shellExecutable.trim() : shellExecutable },
        ], draftRevision.current);
        if (!ok) throw new Error('Configuration was rejected');
        dirty.current = false;
        const latest = form.getSnapshot();
        draftRevision.current = latest.revision;
        setEnvironment(latest.value?.environment ?? environment);
        setDistribution(latest.value?.wslDistribution ?? distribution.trim());
        setShellExecutable(latest.value?.shellExecutable ?? shellExecutable);
        setMessage('saved');
      } catch {
        draftRevision.current = form.getSnapshot().revision;
        setFailed(true); setMessage('failed');
      } finally { setSaving(false); }
    }
    const effective = effectiveEnvironment(environment, state.value.hostPlatform, state.value.hostArch);
    const choices = (Array.isArray(state.value.shellChoices) ? state.value.shellChoices : [])
      .filter(item => item && item.family === effective && typeof item.id === 'string');
    const showShell = effective !== 'wsl' && choices.length > 0;
    return h('form', { onSubmit: save, className: 'dpt-form-grid' },
      h('label', { htmlFor: 'deeper-ptc-environment', className: 'dpt-form-label' }, t('environment')),
      h('select', { id: 'deeper-ptc-environment', value: environment, disabled, className: 'dpt-form-control',
        onChange: event => {
          changed();
          const next = event.target.value;
          if (platform === 'win32' && (environment === 'bash' || next === 'bash')) setShellExecutable('');
          setEnvironment(next);
        } },
      ...['auto', 'fl-bash', 'wsl', 'powershell', 'zsh', 'bash'].map(value =>
        h('option', { key: value, value, disabled: !allowed.includes(value) }, t(platform === 'win32' && value === 'bash' ? 'windowsBash' : value)))),
      environment === 'wsl' ? h(React.Fragment, null,
        h('label', { htmlFor: 'deeper-ptc-distribution', className: 'dpt-form-label' }, t('distribution')),
        h('input', { id: 'deeper-ptc-distribution', value: distribution, disabled, className: 'dpt-form-control',
          onChange: event => { changed(); setDistribution(event.target.value); } }),
        h('p', { className: 'dpt-side-note' }, t('distributionHint')), h('p', { className: 'dpt-side-note' }, t('wslHint'))) : null,
      windowsBash ? h(React.Fragment, null,
        h('label', { htmlFor: 'deeper-ptc-shell', className: 'dpt-form-label' }, t('bashPath')),
        h('input', { id: 'deeper-ptc-shell', value: shellExecutable, disabled, className: 'dpt-form-control', required: true,
          onChange: event => { changed(); setShellExecutable(event.target.value); } }),
        h('p', { className: 'dpt-side-note' }, t('bashPathHint'))) : showShell ? h(React.Fragment, null,
        h('label', { htmlFor: 'deeper-ptc-shell', className: 'dpt-form-label' }, t('shell')),
        h('select', { id: 'deeper-ptc-shell', value: shellExecutable, disabled, className: 'dpt-form-control',
          onChange: event => { changed(); setShellExecutable(event.target.value); } },
        h('option', { value: '' }, t('shellAuto')),
        ...choices.map(item => h('option', { key: item.id, value: item.id }, shellLabel(item.label, t)))),
        h('p', { className: 'dpt-side-note' }, t('shellHint'))) : null,
      h('p', { className: 'dpt-side-note' }, t('sessions')),
      !state.writable ? h('p', { className: 'dpt-side-note', role: 'status' }, t('readOnly')) : null,
      message ? h('p', { className: 'dpt-side-note', role: failed ? 'alert' : 'status', 'data-tone': failed ? 'error' : 'ok' }, t(message)) : null,
      h('div', { className: 'dpt-form-actions' },
        h('button', { type: 'submit', className: 'dpt-btn dpt-btn-primary', disabled: disabled || (windowsBash && !shellExecutable.trim()) }, t(saving ? 'saving' : 'save'))),
    );
  }

  function VisualEffectsSection({ t }) {
    const enabled = React.useSyncExternalStore(subscribeEffects, getEffects, getEffects);
    const choice = React.useSyncExternalStore(subscribeEffects, getEffectsChoice, getEffectsChoice);
    const appearance = choice === undefined ? appearancePlugin() : undefined;
    const label = t('visualEffects');
    return h('section', { className: 'dpt-side-section dpt-side-effects', 'aria-label': label },
      h('div', { className: 'dpt-side-label' }, h('span', null, label),
        h(SkillSwitch, { on: enabled, label, onChange: toggleEffects })),
      h('p', { className: 'dpt-side-note' }, appearance ? tf(t, 'visualEffectsAuto', { name: appearance }) : t('visualEffectsHint')));
  }

  // One switch row shared by the basic and cards modules. It owns its write and its error line, so a
  // rejected save never hides the rest of the panel.
  function ToggleRow({ form, t, setting, labelKey, hintKey, on: shown, locked = false }) {
    const stored = useFormValue(form, setting) !== false;
    const on = shown ?? stored;
    const [failed, setFailed] = React.useState(false);
    const writable = form?.getSnapshot?.()?.writable !== false && form !== undefined;
    async function set(value) {
      if (!writable) return;
      setFailed(false);
      try {
        const ok = await form.mutate([{ op: 'set', path: [setting], value }], form.getSnapshot().revision);
        if (!ok) setFailed(true);
      } catch { setFailed(true); }
    }
    return h('div', { className: 'dpt-side-section' },
      h('div', { className: 'dpt-side-label' }, h('span', null, t(labelKey)),
        h(SkillSwitch, { on, label: t(labelKey), disabled: !writable || locked, onChange: value => { void set(value); } })),
      h('p', { className: 'dpt-side-note' }, t(hintKey)),
      failed ? h('p', { className: 'dpt-side-note', role: 'alert' }, t('saveFailed')) : null);
  }

  // The popup choice only exists on the desktop host, which is also where notifyHost is native.
  function NotifyPopupRow({ form, t }) {
    const native = useFormValue(form, 'notifyHost') === 'native';
    const popup = useFormValue(form, 'notifyPopup') ?? 'always';
    const [failed, setFailed] = React.useState(false);
    const writable = form?.getSnapshot?.()?.writable !== false && form !== undefined;
    if (!native) return null;
    async function set(value) {
      if (!writable) return;
      setFailed(false);
      try {
        const ok = await form.mutate([{ op: 'set', path: ['notifyPopup'], value }], form.getSnapshot().revision);
        if (!ok) setFailed(true);
      } catch { setFailed(true); }
    }
    return h('div', { className: 'dpt-side-section' },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('noticePopup'))),
      h('div', { className: 'dpt-seg', role: 'radiogroup', 'aria-label': t('noticePopup') }, ...['always', 'away', 'off'].map(value =>
        h('button', { key: value, type: 'button', role: 'radio', className: 'dpt-seg-btn', 'aria-checked': popup === value, disabled: !writable,
          onClick: () => { void set(value); } }, t('noticePopup_' + value)))),
      h('p', { className: 'dpt-side-note' }, t('noticePopupHint')),
      failed ? h('p', { className: 'dpt-side-note', role: 'alert' }, t('saveFailed')) : null);
  }

  // The feature tree (features.js). A feature whose parent is off is greyed and has no effect, but keeps
  // the user's own choice, which returns when the parent is turned back on.
  const FEATURE_LABELS = {
    conversationCards: ['cardsSwitch', 'cardsSwitchHint'], questionCards: ['questionSwitch', 'questionSwitchHint'],
    taskSystem: ['taskSwitch', 'taskSwitchHint'], deepSleep: ['sleepSwitch', 'sleepSwitchHint'],
    projectProposals: ['proposalSwitch', 'proposalSwitchHint'], mobileCards: ['mobileSwitch', 'mobileSwitchHint'],
    noticeAnswers: ['noticeAnswerSwitch', 'noticeAnswerSwitchHint'], projectCards: ['projectSwitch', 'projectSwitchHint'],
    sharedBoard: ['boardSwitch', 'boardSwitchHint'],
    creativeMode: ['creativeModeSwitch', 'creativeModeSwitchHint'], virtualDsh: ['virtualSwitch', 'virtualSwitchHint'],
    sounds: ['soundsSwitch', 'soundsSwitchHint'], notifySound: ['noticeSound', 'noticeSoundHint'], notifyDone: ['noticeDone', 'noticeDoneHint'],
  };
  function FeatureRow({ form, t, name, depth = 0 }) {
    const features = useFeatures(form);
    const [labelKey, hintKey] = FEATURE_LABELS[name];
    const blocked = features.blockedBy(name);
    return h('div', { className: 'dpt-feature', 'data-depth': depth || undefined, 'data-blocked': blocked ? '' : undefined },
      h(ToggleRow, { form, t, setting: name, labelKey, hintKey, on: features.own(name), locked: blocked !== undefined }),
      blocked ? h('span', { className: 'dpt-feature-blocked' }, tf(t, 'featureBlocked', { parent: t(FEATURE_LABELS[blocked][0]) })) : null);
  }
  const rows = (form, t, list) => list.map(([name, depth]) => h(FeatureRow, { key: name, form, t, name, depth }));

  function CardsSettingsSection({ form, t }) {
    return h(React.Fragment, null,
      h('section', { className: 'dpt-settings-card', 'aria-label': t('featureGroupConversation') },
        h('h3', null, t('featureGroupConversation')),
        h('div', { className: 'dpt-feature-tree' },
          ...rows(form, t, [['conversationCards', 0], ['questionCards', 1], ['taskSystem', 2], ['deepSleep', 3],
            ['projectProposals', 1], ['mobileCards', 1], ['noticeAnswers', 1]]))),
      h('section', { className: 'dpt-settings-card', 'aria-label': t('featureGroupProject') },
        h('h3', null, t('featureGroupProject')),
        h('div', { className: 'dpt-feature-tree' },
          ...rows(form, t, [['projectCards', 0], ['sharedBoard', 1]]))));
  }

  const PLACEMENT_LABELS = { auto: 'placementAuto', dock: 'placementDock', toolbar: 'placementToolbar', hidden: 'placementHidden' };

  function CapsulePlacementSection({ t }) {
    usePanel();
    const compact = useCompactComposer();
    const label = t('capsulePlacement');
    const note = PANEL.placement === 'auto'
      ? `${tf(t, 'placementAutoNow', { place: t(PLACEMENT_LABELS[resolvePlacement(compact)]) })}${t('placementHint')}`
      : t('placementHint');
    return h('section', { className: 'dpt-side-section', 'aria-label': label },
      h('div', { className: 'dpt-side-label' }, h('span', null, label)),
      h('div', { className: 'dpt-seg', role: 'radiogroup', 'aria-label': label },
        ...PLACEMENTS.map(option => h('button', { key: option, type: 'button', role: 'radio', className: 'dpt-seg-btn',
          'aria-checked': option === PANEL.placement, onClick: () => PANEL.setPlacement(option) }, t(PLACEMENT_LABELS[option])))),
      h('p', { className: 'dpt-side-note' }, note));
  }

  const LOCATION_LABELS = { beside: 'locationBeside', sidebar: 'locationSidebar' };

  function PanelLocationSection({ t }) {
    usePanel();
    const label = t('panelLocation');
    return h('section', { className: 'dpt-side-section', 'aria-label': label },
      h('div', { className: 'dpt-side-label' }, h('span', null, label)),
      h('div', { className: 'dpt-seg', role: 'radiogroup', 'aria-label': label },
        ...LOCATIONS.map(option => h('button', { key: option, type: 'button', role: 'radio', className: 'dpt-seg-btn',
          'aria-checked': option === PANEL.location, onClick: () => PANEL.setLocation(option) }, t(LOCATION_LABELS[option])))),
      h('p', { className: 'dpt-side-note' }, `${t('locationHint')}${BETTER.service ? t('locationBetter') : ''}`));
  }

  function DiagnosticsSection({ t }) {
    const [text, setText] = React.useState('');
    const [copied, setCopied] = React.useState(false);
    async function copy() {
      const value = diagnostics();
      setText(value);
      try { await navigator.clipboard?.writeText(value); setCopied(true); } catch { setCopied(false); }
    }
    return h('section', { className: 'dpt-settings-card', 'aria-label': t('diagTitle') },
      h('h3', null, t('diagTitle')),
      h('div', { className: 'dpt-settings-row' }, h('p', { className: 'dpt-side-note' }, t('diagHint')),
        h('button', { type: 'button', className: 'dpt-btn', onClick: () => { void copy(); } }, copied ? t('diagCopied') : t('diagCopy'))),
      text ? h('pre', { className: 'dpt-diag' }, text) : null);
  }

  // The Deeper PTC settings page: the environment form, the effects switch and diagnostics.
  // Skill manager: every skill the plugin and DSH can load, with one "model visible" switch each.
  // The list comes from the plugin's own route, so it also works before any conversation exists.
  const SKILLS_API = '/deeper-ptc/skills';

  function skillSourceLabel(source, t) {
    const value = String(source ?? '');
    if (value === 'plugin') return t('skillSourcePlugin');
    if (value === 'bundled') return t('skillSourceBundled');
    if (value.startsWith('project')) return t('skillSourceProject');
    if (value.startsWith('user')) return t('skillSourceUser');
    return t('skillSourceOther');
  }

  function skillSourceGroup(source) {
    const value = String(source ?? '');
    if (value === 'plugin' || value === 'bundled') return value;
    if (value.startsWith('project')) return 'project';
    if (value.startsWith('user')) return 'user';
    return 'other';
  }

  function SkillsSettingsSection({ t }) {
    const [rows, setRows] = React.useState(null);
    const [origin, setOrigin] = React.useState('builtin');
    const [error, setError] = React.useState(null);
    const [busy, setBusy] = React.useState('');
    const [query, setQuery] = React.useState('');
    const [sourceFilter, setSourceFilter] = React.useState('all');
    const featureLabel = name => FEATURE_LABELS[name] ? t(FEATURE_LABELS[name][0]) : String(name ?? '');
    const errorText = item => !item ? '' : item.key === 'skillsManagedBy' ? tf(t, 'skillsManagedBy', { feature: featureLabel(item.feature) })
      : item.key === 'skillsStoreUnreadable' ? tf(t, 'skillsStoreUnreadable', { file: item.file || 'skills.json' }) : t(item.key);
    React.useEffect(() => {
      let live = true;
      if (typeof fetch !== 'function') { setError({ key: 'skillsFailed' }); setRows([]); return undefined; }
      fetch(SKILLS_API + '/list').then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) { const failure = new Error('list failed'); failure.body = body; throw failure; }
        return body;
      }).then(value => {
        if (!live) return;
        setRows(Array.isArray(value?.skills) ? value.skills : []);
        setOrigin(typeof value?.origin === 'string' ? value.origin : 'builtin');
      }).catch(failure => {
        if (!live) return;
        const body = failure?.body;
        setError(body?.error === 'store-unreadable' ? { key: 'skillsStoreUnreadable', file: body.file ?? '' } : { key: 'skillsFailed' });
        setRows([]);
      });
      return () => { live = false; };
    }, []);
    async function toggle(row) {
      if (row.locked === true) return;
      setBusy(row.name);
      setError(null);
      try {
        const response = await fetch(SKILLS_API + '/set', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: row.name, hidden: row.hidden !== true }) });
        let body = {};
        try { body = await response.json(); } catch { /* a non-JSON failure falls back to the generic message */ }
        if (!response.ok) {
          if (response.status === 409 && body?.error === 'feature-managed') {
            setError({ key: 'skillsManagedBy', feature: body.feature ?? row.feature });
            setRows(current => (current ?? []).map(candidate => candidate.name === row.name
              ? { ...candidate, locked: true, feature: body.feature ?? candidate.feature } : candidate));
          } else if (body?.error === 'store-unreadable') setError({ key: 'skillsStoreUnreadable', file: body.file ?? '' });
          else setError({ key: 'skillsFailed' });
          return;
        }
        setRows(current => (current ?? []).map(candidate => candidate.name === row.name ? { ...candidate, hidden: row.hidden !== true } : candidate));
      } catch { setError({ key: 'skillsFailed' }); }
      finally { setBusy(''); }
    }
    if (rows === null) return h('section', { className: 'dpt-settings-card', 'aria-label': t('skillsSection') },
      h('p', { className: 'dpt-side-note', role: error ? 'alert' : undefined, 'data-tone': error ? 'error' : undefined },
        error ? errorText(error) : t('skillsLoading')));
    const needle = query.trim().toLowerCase();
    const sources = ['plugin', 'bundled', 'project', 'user', 'other'].filter(group => rows.some(row => skillSourceGroup(row.source) === group));
    const enabledCount = rows.filter(row => row.hidden !== true).length;
    const shown = rows.filter(row => (sourceFilter === 'all' || skillSourceGroup(row.source) === sourceFilter)
      && (needle === '' || row.name.toLowerCase().includes(needle)
        || String(row.description ?? '').toLowerCase().includes(needle)));
    return h('section', { className: 'dpt-settings-card', 'aria-label': t('skillsSection') },
      h('div', { className: 'dpt-settings-card-head' },
        h('h3', null, t('skillsSection')),
        rows.length > 0 ? h('span', { className: 'dpt-badge-mini' }, tf(t, 'skillsEnabledCount', { on: enabledCount, total: rows.length })) : null),
      h('p', { className: 'dpt-side-note' }, t('skillsHint'), origin === 'builtin' ? ' ' + t('skillsOriginBuiltin') : ''),
      rows.length > 0 ? h('div', { className: 'dpt-skill-toolbar' },
        rows.length > 6 ? h('input', { className: 'dpt-skill-filter', type: 'search', value: query, placeholder: t('skillsFilter'),
          onChange: event => setQuery(event.target.value) }) : null,
        sources.length > 1 ? h('div', { className: 'dpt-skill-sources', role: 'group', 'aria-label': t('skillsSection') },
          ...['all', ...sources].map(group => h('button', {
            key: group, type: 'button', className: 'dpt-filter-pill', 'aria-pressed': sourceFilter === group,
            onClick: () => setSourceFilter(group),
          }, group === 'all' ? t('skillsFilterAll') : skillSourceLabel(group, t)))) : null) : null,
      shown.length === 0 ? h('p', { className: 'dpt-side-note' }, rows.length === 0 ? t('skillsEmpty') : t('skillsNoMatch')) : null,
      shown.length === 0 ? null : h('ul', { className: 'dpt-skill-list' }, ...shown.map(row => h('li', { key: row.name, className: 'dpt-skill-row', 'data-off': row.hidden === true ? '' : undefined },
        h('div', { className: 'dpt-skill-main' },
          h('div', { className: 'dpt-skill-name' }, h('code', null, row.name),
            h('span', { className: 'dpt-skill-source' }, skillSourceLabel(row.source, t)),
            row.modelInvocable === false ? h('span', { className: 'dpt-skill-source' }, t('skillsUserOnly')) : null),
          row.description ? h('p', { className: 'dpt-skill-desc' }, row.description) : null,
          row.locked === true ? h('p', { className: 'dpt-side-note' }, tf(t, 'skillsManagedBy', { feature: featureLabel(row.feature) })) : null),
        h(SkillSwitch, { on: row.hidden !== true, label: row.name, disabled: busy === row.name || row.locked === true, onChange: () => { void toggle(row); } })))),
      error ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' },
        errorText(error)) : null,
      h('p', { className: 'dpt-side-note' }, t('skillsHiddenNote')));
  }

  // Five focused settings modules. Only the active panel is visible; the others stay mounted so
  // unsaved drafts and filters survive a tab switch.
  const SETTINGS_TABS = ['env', 'features', 'sounds', 'skills', 'appearance'];

  const SETTINGS_TAB_LABEL = {
    env: 'settingsTabEnv',
    features: 'settingsTabFeatures',
    sounds: 'settingsTabSounds',
    skills: 'settingsTabSkills',
    appearance: 'settingsTabAppearance',
  };

  function SettingsTabs({ tab, onChange, t }) {
    const refs = React.useRef([]);
    const move = (event, index) => {
      const last = SETTINGS_TABS.length - 1;
      const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
        : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1;
      if (next < 0) return;
      event.preventDefault();
      onChange(SETTINGS_TABS[next]);
      refs.current[next]?.focus?.();
    };
    return h('div', { className: 'dpt-seg dpt-settings-tabs', role: 'tablist', 'aria-label': t('settingsTabs') },
      ...SETTINGS_TABS.map((id, index) => h('button', {
        key: id, ref: node => { refs.current[index] = node; }, type: 'button', role: 'tab', className: 'dpt-seg-btn',
        id: 'deeper-ptc-settings-tab-' + id, 'aria-selected': tab === id,
        'aria-controls': 'deeper-ptc-settings-panel-' + id, tabIndex: tab === id ? 0 : -1,
        onClick: () => onChange(id), onKeyDown: event => move(event, index),
      }, t(SETTINGS_TAB_LABEL[id]))));
  }

  function SettingsPanel({ id, tab, children }) {
    return h('div', { className: 'dpt-settings-panel', role: 'tabpanel',
      id: 'deeper-ptc-settings-panel-' + id, 'aria-labelledby': 'deeper-ptc-settings-tab-' + id,
      hidden: tab !== id }, children);
  }

  function EnvSettings({ form, t }) {
    return h(React.Fragment, null,
      h('section', { className: 'dpt-settings-card', 'aria-label': t('environment') },
        h('h3', null, t('environment')),
        form ? h(Card, { form, t }) : h('p', { className: 'dpt-side-note' }, t('readOnly'))),
      h('section', { className: 'dpt-settings-card', 'aria-label': t('envCtxSection') },
        h('h3', null, t('envCtxSection')),
        form ? h(EnvContextSettings, { form, t }) : h('p', { className: 'dpt-side-note' }, t('readOnly'))));
  }

  function FeaturesSettings({ form, t }) {
    return h(React.Fragment, null,
      h('section', { className: 'dpt-settings-card', 'aria-label': t('modesSection') },
        h('h3', null, t('modesSection')),
        h('div', { className: 'dpt-feature-tree' },
          ...rows(form, t, [['creativeMode', 0], ['virtualDsh', 1]]))),
      h(CardsSettingsSection, { form, t }));
  }

  function SoundsSettingsTab({ form, t }) {
    const soundsOn = useFeatures(form).own('sounds');
    return h('section', { className: 'dpt-settings-card', 'aria-label': t('soundSection') },
      h('h3', null, t('soundSection')),
      h('div', { className: 'dpt-feature-tree' },
        ...rows(form, t, [['sounds', 0], ['notifySound', 1], ['notifyDone', 1]])),
      h(NotifyPopupRow, { form, t }),
      h(SoundSettings, { form, enabled: soundsOn, t }));
  }

  function AppearanceSettings({ t }) {
    return h(React.Fragment, null,
      h('section', { className: 'dpt-settings-card', 'aria-label': t('appearance') },
        h('h3', null, t('appearance')),
        h(VisualEffectsSection, { t }),
        h(PanelLocationSection, { t }),
        h(CapsulePlacementSection, { t })),
      h(DiagnosticsSection, { t }));
  }

  function SettingsPage({ form, t }) {
    const [tab, setTab] = React.useState('env');
    return h('div', { className: 'dpt-settings' },
      h(SettingsTabs, { tab, onChange: setTab, t }),
      h(SettingsPanel, { id: 'env', tab }, h(EnvSettings, { form, t })),
      h(SettingsPanel, { id: 'features', tab }, h(FeaturesSettings, { form, t })),
      h(SettingsPanel, { id: 'sounds', tab }, h(SoundsSettingsTab, { form, t })),
      h(SettingsPanel, { id: 'skills', tab }, h(SkillsSettingsSection, { t })),
      h(SettingsPanel, { id: 'appearance', tab }, h(AppearanceSettings, { t })));
  }

  const SettingsIcon = ({ size = 16 }) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
    h('path', { d: 'M2.5 4.5h6M2.5 8h11M2.5 11.5h8', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
    h('circle', { cx: 11.5, cy: 4.5, r: 1.6, stroke: 'currentColor', strokeWidth: 1.3 }));

  return { Card, SettingsPage, SettingsIcon };
}
