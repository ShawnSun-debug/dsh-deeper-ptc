import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { loadClient } from './harness.mjs';
import { createEnvContextSettings } from '../src/client/env-context-settings.js';

function setup(platform, localeId, presetEntries = new Map(), options = {}) {
  let plugin;
  let Card;
  let snapshot = { status: 'ready', writable: true, revision: 4,
    value: { environment: 'auto', wslDistribution: '', hostPlatform: platform, hostArch: 'x64' } };
  const listeners = new Set();
  const localeListeners = new Set();
  let revision = 0;
  let dictionaries;
  const writes = [];
  const form = {
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    async mutate(ops, revision) {
      writes.push({ ops, revision });
      snapshot = { ...snapshot, revision: snapshot.revision + 1,
        value: { ...snapshot.value, ...Object.fromEntries(ops.map(op => [op.path[0], op.value])) } };
      for (const listener of listeners) listener();
      return true;
    },
  };
  plugin = loadClient({ React, fetch: options.fetch ?? (async () => { throw new Error('fetch is not stubbed in this test'); }) });
  const ctx = {
    locale: {
      bind: () => key => dictionaries?.[localeId]?.[key] ?? key,
      register: (_, value) => { dictionaries = value; return () => {}; },
      getSnapshot: () => ({ revision }),
      subscribe(listener) { localeListeners.add(listener); return () => localeListeners.delete(listener); },
    },
    effect: callback => callback(),
    configForms: { get: () => form, whileServed: (_, register) => register(new Set(['deeper-ptc-settings'])) },
    slots: {
      inject: (_, register) => register(),
      entries: name => presetEntries.get(name) ?? [],
      entriesOfSlot: name => presetEntries.get(name) ?? [],
      subscribe: () => () => {},
      register(slot, component) {
        if (slot.name === 'plugins.item') Card = component;
        if (presetEntries.has(slot.name)) {
          const { locale, inject, ...options } = slot;
          presetEntries.get(slot.name).push({ locale, inject, options, component });
        }
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  return { Card, form, writes, setSnapshot: value => { snapshot = value; for (const listener of listeners) listener(); },
    setLocale: id => { localeId = id; revision++; for (const listener of localeListeners) listener(); } };
}

test('settings follow DSH language changes while keeping the form and its saved status', async () => {
  const fixture = setup('win32', 'en');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  try {
    assert.match(JSON.stringify(view.toJSON()), /Execution environment/u);
    await act(async () => view.root.findByType('select').props.onChange({ target: { value: 'wsl' } }));
    await act(async () => view.root.findByProps({ id: 'deeper-ptc-distribution' }).props.onChange({ target: { value: 'Ubuntu' } }));
    await act(async () => fixture.setLocale('zh'));
    assert.match(JSON.stringify(view.toJSON()), /执行环境/u);
    assert.equal(view.root.findByProps({ id: 'deeper-ptc-distribution' }).props.value, 'Ubuntu');
    assert.equal(fixture.writes.length, 0);
    await act(async () => view.root.findByType('form').props.onSubmit({ preventDefault() {} }));
    assert.match(JSON.stringify(view.toJSON()), /已保存/u);
    await act(async () => fixture.setLocale('en'));
    assert.match(JSON.stringify(view.toJSON()), /Saved. New sessions/u);
    assert.equal(fixture.writes.length, 1);
  } finally {
    await act(async () => view.unmount());
  }
});

test('DSH preset surfaces translate the structured preset status and keep the real selection ID', async () => {
  const official = { id: 'ptc', name: 'Official PTC', description: 'Official description' };
  const row = { id: 'deeper-ptc', name: 'deeper-ptc', description: 'deeper-ptc · WSL (Ubuntu)' };
  const safe = { ...row, description: 'deeper-ptc · 安全模式 Safe mode: tool-jobs (m): boom' };
  let options = [official, row];
  let status = { kind: 'environment', environment: 'wsl', distribution: 'Ubuntu', label: 'WSL' };
  const fetch = async url => {
    assert.equal(url, '/deeper-ptc/preset-status');
    return { ok: true, json: async () => ({ status }) };
  };
  const picks = [];
  const specs = [
    ['conversation.hero.agentPreset', undefined, 'useAgentPresetSeat'],
    ['conversation.session.header.actions', 'agent-preset', 'useAgentPresets'],
  ];
  const entries = new Map([...specs.map(([name, id]) => [name, [{
    options: { id }, locale: 'settings.agentPreset',
    inject: () => ({ select: preset => picks.push(preset) }),
    component: props => React.createElement('div', null,
      ...props[specs.find(([slot]) => slot === name)[2]](state => state.options).map(preset => React.createElement('button',
        { key: preset.id, title: preset.description, onClick: () => props.select(preset.id) }, preset.name))),
  }]]), ['settings.section', []]]);
  const fixture = setup('win32', 'en', entries, { fetch });
  const views = [];
  try {
    for (const [name] of specs) {
      const [base, localized] = entries.get(name);
      assert.equal(localized.options.priority, -1);
      assert.equal(localized.inject, base.inject);
      await act(async () => views.push(Renderer.create(React.createElement(localized.component,
        { ...localized.inject(), [specs.find(([slot]) => slot === name)[2]]: select => select({ options }) }))));
    }
    const titles = () => views.map(view => view.root.findAllByType('button').map(node => [node.props.children, node.props.title]));
    let [env] = titles();
    assert.deepEqual(env[0], ['Official PTC', 'Official description']);
    assert.equal(env[1][0], 'deeper-ptc');
    assert.match(env[1][1], /Current environment: WSL \(Ubuntu\)/u);
    await act(async () => views[0].root.findAllByType('button')[1].props.onClick());
    assert.deepEqual(picks, ['deeper-ptc']);
    await act(async () => fixture.setLocale('zh'));
    [env] = titles();
    assert.equal(env[1][0], 'deeper-ptc');
    assert.match(env[1][1], /当前环境：WSL \(Ubuntu\)/u);
    // The host serves a new structured status; both surfaces read it and localize the safe-mode line.
    status = { kind: 'safe', reason: 'tool-jobs (m): boom' };
    options = [official, safe];
    await act(async () => {
      fixture.setSnapshot({ status: 'ready', writable: true, revision: 5, value: { environment: 'auto', wslDistribution: '', hostPlatform: 'win32', hostArch: 'x64' } });
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    let fresh = titles();
    assert.match(fresh[0][1][1], /当前为安全模式：tool-jobs \(m\): boom/u);
    assert.match(fresh[1][1][1], /当前为安全模式：tool-jobs \(m\): boom/u);
    await act(async () => fixture.setLocale('en'));
    fresh = titles();
    assert.match(fresh[0][1][1], /Safe mode: tool-jobs \(m\): boom/u);
    assert.match(fresh[1][1][1], /Safe mode: tool-jobs \(m\): boom/u);
    assert.deepEqual(row, { id: 'deeper-ptc', name: 'deeper-ptc', description: 'deeper-ptc · WSL (Ubuntu)' });
  } finally { for (const view of views) view.unmount(); }
});

test('Windows settings save WSL and distribution atomically through the revisioned host form', async () => {
  const fixture = setup('win32');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  const options = view.root.findAllByType('option');
  assert.equal(options.find(option => option.props.value === 'zsh').props.disabled, true);
  assert.equal(options.find(option => option.props.value === 'wsl').props.disabled, false);
  assert.equal(options.find(option => option.props.value === 'fl-bash').props.disabled, false);
  await act(async () => { view.root.findByType('select').props.onChange({ target: { value: 'wsl' } }); });
  await act(async () => { view.root.findByProps({ id: 'deeper-ptc-distribution' }).props.onChange({ target: { value: ' Ubuntu ' } }); });
  await act(async () => { await view.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  assert.equal(fixture.writes.length, 1);
  assert.equal(fixture.writes[0].revision, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.writes[0].ops)), [
    { op: 'set', path: ['environment'], value: 'wsl' },
    { op: 'set', path: ['wslDistribution'], value: 'Ubuntu' },
    { op: 'set', path: ['shellExecutable'], value: '' },
  ]);
  await act(async () => { view.unmount(); });
});

test('PowerShell can select a discovered executable without writing the discovery list', async () => {
  const fixture = setup('win32');
  fixture.setSnapshot({ status: 'ready', writable: true, revision: 4, value: {
    environment: 'powershell', wslDistribution: '', hostPlatform: 'win32', hostArch: 'x64', shellExecutable: '',
    shellChoices: [{ id: 'path:C:\\PowerShell\\7\\pwsh.exe', label: 'PowerShell 7', path: 'C:\\PowerShell\\7\\pwsh.exe', family: 'powershell' }],
  } });
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  assert.equal(view.root.findAllByProps({ id: 'deeper-ptc-plugin-lab' }).length, 0);
  const shell = view.root.findByProps({ id: 'deeper-ptc-shell' });
  assert.equal(shell.props.value, '');
  await act(async () => { shell.props.onChange({ target: { value: 'path:C:\\PowerShell\\7\\pwsh.exe' } }); });
  await act(async () => { await view.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.writes[0].ops)).map(op => op.path[0]), ['environment', 'wslDistribution', 'shellExecutable']);
  assert.equal(fixture.writes[0].ops[2].value, 'path:C:\\PowerShell\\7\\pwsh.exe');
  assert.equal(fixture.writes[0].ops.some(op => op.path[0] === 'shellChoices'), false);
  await act(async () => { view.unmount(); });
});

test('macOS offers native Zsh and Bash, and excludes Windows-only selections', async () => {
  const fixture = setup('darwin');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  const options = view.root.findAllByType('option');
  assert.equal(options.find(option => option.props.value === 'wsl').props.disabled, true);
  assert.equal(options.find(option => option.props.value === 'powershell').props.disabled, true);
  assert.equal(options.find(option => option.props.value === 'fl-bash').props.disabled, true);
  assert.equal(options.find(option => option.props.value === 'zsh').props.disabled, false);
  assert.equal(options.find(option => option.props.value === 'bash').props.disabled, false);
  await act(async () => { view.unmount(); });
});

test('Windows ARM64 disables fl_bash while Windows x64 keeps it available', async () => {
  const arm = setup('win32', 'en');
  arm.setSnapshot({ status: 'ready', writable: true, revision: 4, value: { environment: 'auto', wslDistribution: '', hostPlatform: 'win32', hostArch: 'arm64' } });
  let view;
  await act(async () => { view = Renderer.create(React.createElement(arm.Card, { view: 'config' })); });
  let options = view.root.findAllByType('option');
  assert.equal(options.find(option => option.props.value === 'fl-bash').props.disabled, true);
  assert.equal(options.find(option => option.props.value === 'powershell').props.disabled, false);
  await act(async () => { view.unmount(); });
  const x64 = setup('win32', 'en');
  await act(async () => { view = Renderer.create(React.createElement(x64.Card, { view: 'config' })); });
  options = view.root.findAllByType('option');
  assert.equal(options.find(option => option.props.value === 'fl-bash').props.disabled, false);
  await act(async () => { view.unmount(); });
});

test('a stale draft keeps its original revision fence when another window updates settings', async () => {
  const fixture = setup('win32');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  await act(async () => { view.root.findByType('select').props.onChange({ target: { value: 'powershell' } }); });
  await act(async () => { fixture.setSnapshot({ status: 'ready', writable: true, revision: 8,
    value: { environment: 'wsl', wslDistribution: 'Ubuntu', hostPlatform: 'win32', hostArch: 'x64' } }); });
  await act(async () => { await view.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  assert.equal(fixture.writes[0].revision, 4);
  await act(async () => { view.unmount(); });
});
test('the skill manager lists skills and switches model visibility', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url === '/deeper-ptc/skills/list') return { ok: true, json: async () => ({ origin: 'live', skills: [
      { name: 'deeper-ptc-cards', description: 'Cards for results', source: 'plugin', modelInvocable: true, hidden: false },
      { name: 'dsh-doc', description: 'DSH documentation', source: 'bundled', modelInvocable: true, hidden: true },
      { name: 'user-gesture-only', description: 'Only the user can invoke it', source: 'runtime', modelInvocable: false, hidden: false },
    ] }) };
    if (url === '/deeper-ptc/skills/set') return { ok: true, json: async () => ({ name: 'dsh-doc', hidden: false }) };
    return { ok: false, json: async () => ({}) };
  };
  const entries = new Map([['settings.section', []]]);
  const fixture = setup('win32', 'zh', entries, { fetch });
  const entry = entries.get('settings.section').find(row => row.options.id === 'deeper-ptc');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(entry.component, {})); });
  try {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    const text = JSON.stringify(view.toJSON());
    assert.match(text, /Skill 管理/u);
    assert.match(text, /deeper-ptc-cards/u);
    assert.match(text, /dsh-doc/u);
    assert.match(text, /DSH 内置/u);
    assert.match(text, /仅用户可调用/u);
    const switches = view.root.findAllByType('button').filter(node => node.props.role === 'switch' && node.props['aria-label']);
    const doc = switches.find(node => node.props['aria-label'] === 'dsh-doc');
    const cards = switches.find(node => node.props['aria-label'] === 'deeper-ptc-cards');
    assert.equal(doc.props['aria-checked'], false, 'a hidden skill starts off');
    assert.equal(cards.props['aria-checked'], true);
    await act(async () => { doc.props.onClick(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    const saved = calls.find(call => call.url === '/deeper-ptc/skills/set');
    assert.ok(saved, 'the switch saves through the plugin route');
    assert.deepEqual(JSON.parse(saved.init.body), { name: 'dsh-doc', hidden: false });
    assert.match(JSON.stringify(view.toJSON()), /已启用 3\/3/u, 'enabled count updates after toggling a skill on');
    const sourcePills = () => view.root.findAllByType('button').filter(node => node.props.className === 'dpt-filter-pill');
    assert.deepEqual(sourcePills().map(node => node.props.children), ['全部', '插件内置', 'DSH 内置', '其他']);
    await act(async () => { sourcePills()[1].props.onClick(); });
    assert.equal(view.root.findAllByProps({ className: 'dpt-skill-row' }).length, 1, 'filtering by plugin shows only plugin skills');
  } finally {
    await act(async () => { view.unmount(); });
  }
});

test('the settings page switches between the five focused modules and links sounds master switch', async () => {
  const entries = new Map([['settings.section', []]]);
  const fixture = setup('win32', 'zh', entries, {
    fetch: async () => ({ ok: true, json: async () => ({ skills: [], origin: 'builtin' }) }),
  });
  const [entry] = entries.get('settings.section');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(entry.component, {})); });
  try {
    const tabs = () => view.root.findAll(node => node.props.role === 'tab');
    const panels = () => view.root.findAll(node => node.props.role === 'tabpanel');
    assert.deepEqual(tabs().map(tab => tab.props.children), ['环境', '功能与卡片', '声音与通知', 'Skill 管理', '外观与诊断']);
    assert.deepEqual(tabs().map(tab => tab.props['aria-selected']), [true, false, false, false, false]);
    assert.deepEqual(panels().map(panel => panel.props.hidden), [false, true, true, true, true]);
    assert.ok(panels()[0].findAllByType('select').length > 0, 'the environment tab holds the environment form');
    await act(async () => tabs()[1].props.onClick());
    assert.deepEqual(panels().map(panel => panel.props.hidden), [true, false, true, true, true]);
    assert.equal(panels()[1].findAllByProps({ role: 'switch' }).length, 11, 'the features tab holds modes (2) and card feature trees (9)');
    await act(async () => tabs()[2].props.onClick());
    assert.deepEqual(panels().map(panel => panel.props.hidden), [true, true, false, true, true]);
    const soundsMaster = () => panels()[2].findAllByProps({ role: 'switch' })[0];
    const volumeRange = () => panels()[2].findAll(node => node.type === 'input' && node.props.type === 'range')[0];
    assert.equal(volumeRange().props.disabled, false);
    await act(async () => { soundsMaster().props.onClick(); });
    assert.equal(volumeRange().props.disabled, true, 'turning sounds off disables sound controls');
    assert.match(JSON.stringify(view.toJSON()), /提示音总开关已关闭/u);
    await act(async () => tabs()[3].props.onClick());
    assert.deepEqual(panels().map(panel => panel.props.hidden), [true, true, true, false, true]);
    assert.ok(panels()[3].findAllByType('p').length > 0, 'the skill module keeps its own content mounted');
    await act(async () => tabs()[4].props.onClick());
    assert.deepEqual(panels().map(panel => panel.props.hidden), [true, true, true, true, false]);
    await act(async () => tabs()[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }));
    assert.deepEqual(tabs().map(tab => tab.props['aria-selected']), [false, true, false, false, false]);
  } finally { await act(async () => view.unmount()); }
});

test('an unavailable settings form explains the problem instead of loading forever', async () => {
  const fixture = setup('linux', 'en');
  await act(async () => { fixture.setSnapshot({ status: 'unavailable', writable: true, value: undefined }); });
  let view;
  await act(async () => { view = Renderer.create(React.createElement(fixture.Card, { view: 'config' })); });
  try {
    const text = JSON.stringify(view.toJSON());
    assert.match(text, /Could not read Deeper PTC settings/u);
    assert.doesNotMatch(text, /Loading settings/u);
  } finally {
    await act(async () => view.unmount());
  }
});

test('a failed env-context save is announced as an alert, not as a success', async () => {
  const h = React.createElement;
  const { EnvContextSettings } = createEnvContextSettings({
    React, h, tf: (t, key, vars) => String(t(key)).replace(/\{(\w+)\}/gu, (_, name) => vars?.[name] ?? ''),
    SkillSwitch: () => null,
    useFormValue: (form, key) => form.getSnapshot().value[key],
  });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ snapshot: null }) });
  const form = { getSnapshot: () => ({ writable: true, revision: 1, value: {} }), mutate: async () => false };
  const t = key => key;
  let view;
  await act(async () => { view = Renderer.create(h(EnvContextSettings, { form, t })); });
  try {
    await act(async () => { view.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
    const alert = view.root.findAll(node => node.props && node.props.role === 'alert' && node.props['data-tone'] === 'error');
    assert.equal(alert.length, 1, 'the failed save has the error tone');
    assert.equal(view.root.findAll(node => node.props && node.props.role === 'status' && node.props['data-tone'] === 'ok').length, 0);
    assert.match(JSON.stringify(view.toJSON()), /saveFailed/u);
  } finally {
    globalThis.fetch = previousFetch;
    await act(async () => view.unmount());
  }
});
