// The Deeper PTC preset's name, description and status (safe mode, official shell) in the DSH display
// language wherever the host lists presets. The server publishes them language-neutral.
export function createPresetLabels({ React, h, tf }) {
  // Only slots that show one entry are localized here. The settings page lists every entry of
  // settings.section, so Deeper PTC has its own page instead of a second Agent presets entry.
  const PRESET_LABEL_SLOTS = [
    ['conversation.hero.agentPreset', undefined, 'useAgentPresetSeat', 'options'],
    ['conversation.session.header.actions', 'agent-preset', 'useAgentPresets', 'options'],
  ];

  // The host builds the description from a structured status (lib/preset/model.mjs) and serves that
  // same object on /deeper-ptc/preset-status. Both preset surfaces read it from here; until it has
  // arrived the picker keeps the generic localized description.
  let presetStatus;
  const statusListeners = new Set();
  const statusSnapshot = () => presetStatus;
  function subscribeStatus(listener) { statusListeners.add(listener); return () => statusListeners.delete(listener); }
  function setPresetStatus(next) {
    if (JSON.stringify(next ?? null) === JSON.stringify(presetStatus ?? null)) return;
    presetStatus = next ?? undefined;
    for (const listener of statusListeners) listener();
  }
  async function refreshPresetStatus() {
    try {
      if (typeof fetch !== 'function') return;
      const response = await fetch('/deeper-ptc/preset-status');
      if (!response.ok) return;
      const body = await response.json();
      setPresetStatus(body?.status);
    } catch { /* keep the generic localized description */ }
  }

  function translatedPreset(row, t, status) {
    if (row?.id !== 'deeper-ptc') return row;
    let line;
    if (status?.kind === 'safe') line = status.reason ? tf(t, 'presetSafeReason', { reason: status.reason }) : t('presetSafeMode');
    else if (status?.kind === 'official') line = tf(t, 'presetEnvironment', { env: t('presetOfficial') });
    else if (status?.kind === 'environment') line = tf(t, 'presetEnvironment', { env: status.distribution ? `${status.label} (${status.distribution})` : status.label });
    return { ...row, name: t('presetName'), description: [t('presetDescription'), line].filter(Boolean).join(' ') };
  }

  function presetSnapshotTranslator(rowsKey, t, status) {
    const cache = new WeakMap();
    return snapshot => {
      if (!snapshot || typeof snapshot !== 'object') return snapshot;
      if (cache.has(snapshot)) return cache.get(snapshot);
      const rows = snapshot[rowsKey];
      const error = snapshot.error;
      const hasPreset = Array.isArray(rows) && rows.some(row => row.id === 'deeper-ptc');
      const hasPresetError = error?.preset?.id === 'deeper-ptc';
      const localized = hasPreset || hasPresetError ? {
        ...snapshot,
        ...(hasPreset ? { [rowsKey]: rows.map(row => translatedPreset(row, t, status)) } : {}),
        ...(hasPresetError ? { error: { ...error, preset: translatedPreset(error.preset, t, status) } } : {}),
      } : snapshot;
      cache.set(snapshot, localized);
      return localized;
    };
  }

  // Keep the native picker and its actions. A higher-priority slot entry supplies localized
  // display snapshots only for our row, while the host owns the actual selection and preset.
  function installPresetLabels(slots, t, useLocaleRevision) {
    if (typeof slots.entriesOfSlot !== 'function' || typeof slots.entries !== 'function' || typeof slots.subscribe !== 'function') return;
    for (const [name, id, hook, rows] of PRESET_LABEL_SLOTS) {
      slots.inject(name, () => {
        let original;
        let dispose;
        const sync = () => {
          const entry = slots.entries(name).find(item => item.options?.id === id && (item.options?.priority ?? 0) === 0
            && item.locale === 'settings.agentPreset' && !item.children && !item.store && typeof item.component === 'function');
          if (entry === original) return;
          original = entry;
          dispose?.();
          dispose = undefined;
          if (!entry) return;
          function LocalizedPresetSlot(props) {
            const revision = useLocaleRevision();
            const preset = React.useSyncExternalStore(subscribeStatus, statusSnapshot, statusSnapshot);
            const translate = React.useMemo(() => presetSnapshotTranslator(rows, t, preset), [revision, preset]);
            const useRoster = props[hook];
            const useLocalizedRoster = React.useCallback((select, equal) => useRoster(
              snapshot => select(translate(snapshot)), equal), [useRoster, translate]);
            return h(entry.component, typeof useRoster === 'function' ? { ...props, [hook]: useLocalizedRoster } : props);
          }
          try {
            dispose = slots.register({ ...entry.options, name, priority: -1, locale: entry.locale, inject: entry.inject }, LocalizedPresetSlot);
          } catch { /* Another plugin may already own the presentation slot. */ }
        };
        const unsubscribe = slots.subscribe(name, sync);
        sync();
        return () => { unsubscribe(); dispose?.(); };
      });
    }
  }

  return { installPresetLabels, refreshPresetStatus };
}
