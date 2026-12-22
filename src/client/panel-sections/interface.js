// The interface switch of one Deeper PTC conversation, arranged by panel-sections.js.
//
// Off hides Deeper PTC's own slash commands and its bundled skills from the web and DSH Go lists.
// The model keeps the skills, and the panel and card buttons still reach the commands through the
// plugin's own route, so this is a display choice and never a capability change.
export function createInterfaceSection(deps) {
  const { React, h, SkillSwitch, useSettingsForm } = deps;

  function InterfaceSection({ form, t }) {
    const state = useSettingsForm(form);
    const [saving, setSaving] = React.useState(false);
    const [failed, setFailed] = React.useState(false);
    if (!form || state.status === 'unavailable') return null;
    if (state.status !== 'ready' || !state.value) {
      return h('section', { className: 'dpt-side-section' }, h('p', { className: 'dpt-side-note' }, t('loading')));
    }
    const shown = state.value.showCommandSkills !== false;
    const disabled = !state.writable || saving;
    async function toggle(next) {
      setSaving(true);
      setFailed(false);
      try {
        const ok = await form.mutate([{ op: 'set', path: ['showCommandSkills'], value: next }], form.getSnapshot().revision);
        if (!ok) throw new Error('rejected');
      } catch { setFailed(true); } finally { setSaving(false); }
    }
    return h('section', { className: 'dpt-side-section', 'aria-label': t('interfaceSection') },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('interfaceSection')),
        h(SkillSwitch, { on: shown, disabled, label: t('interfaceSection'), onChange: next => { void toggle(next); } })),
      h('p', { className: 'dpt-side-note', 'data-tone': failed ? 'error' : undefined },
        failed ? t('interfaceFailed') : t('interfaceHint')));
  }

  return { InterfaceSection };
}
