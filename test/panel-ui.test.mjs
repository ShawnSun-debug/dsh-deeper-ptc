import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { loadClient } from './harness.mjs';
import { renderClientPreview } from '../src/client/env-context-settings.js';
import { formatEnvContext } from '../lib/environment/env-context.mjs';

// Values built inside the vm realm are compared as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));

function fakeDocument() {
  const attributes = new Set();
  const document = { sessionId: 'deep', width: 1200, fullscreen: false };
  const parent = { getBoundingClientRect: () => ({ top: 0, right: document.width, bottom: 800, width: document.width, height: 800 }) };
  const region = { parentElement: parent, isConnected: true,
    getBoundingClientRect: parent.getBoundingClientRect,
    getAttribute: () => document.sessionId, closest: () => null, querySelector: () => null,
    toggleAttribute: (name, on) => on ? attributes.add(name) : attributes.delete(name),
    removeAttribute: name => attributes.delete(name), style: { setProperty() {}, removeProperty() {} },
    contains: node => node === region,
  };
  return Object.assign(document, { region, attributes,
    querySelectorAll: selector => selector === '[data-conversation-region="chat"]' ? [region]
      : selector.startsWith('[data-sidebar-right-panel') && document.fullscreen ? [{ getClientRects: () => [{}] }] : [],
    querySelector: () => null, body: { hasAttribute: () => false }, addEventListener() {}, removeEventListener() {} });
}

const CAPSULE_KEY = 'dsh-deeper-ptc:capsule-placement';
const EFFECTS_KEY = 'dsh-deeper-ptc:visual-effects';
const LOCATION_KEY = 'dsh-deeper-ptc:panel-location';

function fixture({ snapshot, mutate = async () => true, outcome = { ok: true, value: { commandId: 'c', result: { kind: 'success' } } },
  storage = new Map(), browser = {}, activeEffects = false, jobsService, localeId, sidebar, betterSidebar, seed = true,
  sectionIds = [], activityIds = [] } = {}) {
  // A viewer with explicit choices: the defaults are covered by the tests that pass seed: false.
  if (seed) {
    if (!storage.has(CAPSULE_KEY)) storage.set(CAPSULE_KEY, 'dock');
    if (!storage.has(EFFECTS_KEY)) storage.set(EFFECTS_KEY, '1');
    if (!storage.has(LOCATION_KEY)) storage.set(LOCATION_KEY, 'beside');
  }
  let plugin;
  const document = browser.document ?? fakeDocument();
  const slots = new Map();
  const writes = [];
  const calls = [];
  const copies = [];
  const tabTypes = [];
  let current = snapshot;
  const listeners = new Set();
  const localeListeners = new Set();
  let dictionaries;
  let localeRevision = 0;
  const effects = [];
  const form = snapshot === undefined ? undefined : {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => current,
    async mutate(ops, revision) {
      writes.push({ ops, revision });
      const ok = await mutate(ops, revision);
      if (ok) {
        current = { ...current, revision: current.revision + 1, value: { ...current.value, ...Object.fromEntries(ops.map(op => [op.path[0], op.value])) } };
        for (const listener of listeners) listener();
      }
      return ok;
    },
  };
  plugin = loadClient({ React, ReactDOM: { createPortal: node => node }, globals: {
    window: { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    document, setInterval, clearInterval, setTimeout, clearTimeout, URLSearchParams,
    requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout,
    navigator: { userAgent: 'test', clipboard: { writeText: async text => copies.push(text) } },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    ...browser,
  } });
  const templated = ['jobsMore', 'jobsRunningCount', 'jobsDoneCount', 'jobsFailedCount', 'agentsCount', 'outputsMore', 'outputTurn', 'sshUsed', 'sshFailed'];
  const ctx = { locale: {
      bind: () => key => dictionaries?.[localeId]?.[key] ?? (templated.includes(key) ? `${key} {count}{turn}` : key),
      register(_, value) { dictionaries = value; },
      getSnapshot: () => ({ revision: localeRevision }),
      subscribe(listener) { localeListeners.add(listener); return () => localeListeners.delete(listener); },
    },
    effect(callback, label) {
      if (label === undefined || label.endsWith('sidebar tab type')) callback();
      if (activeEffects && label?.endsWith(': active session')) effects.push(callback());
    },
    get: name => name === 'jobs' ? jobsService : name === 'sidebarRight' ? sidebar
      : name === 'sessionPanelActivities' ? { registeredActivities: { getSnapshot: () => activityIds.map(id => ({ id })), subscribe: () => () => {} } }
      : undefined,
    configForms: { get: () => form, whileServed: (_, callback) => callback() },
    remote: { commands: { async execute(...args) { calls.push(args); return outcome; } } },
    sidebarRightTabs: { register(definition) { tabTypes.push(definition); return () => {}; } },
    // The host's own Session panel: the section roster a duplicate would otherwise show twice.
    slots: { inject: (name, callback) => callback(),
      register: (slot, render) => { slots.set(`${slot.name}#${slot.id ?? slot.key}`, { slot, render }); return () => {}; },
      entriesOfSlot: name => name === 'conversation.session.panel.section' ? sectionIds.map(id => ({ options: { id } })) : [],
      subscribe: () => () => {} },
  };
  if (betterSidebar) ctx.betterSidebar = betterSidebar;
  ctx.inject = (deps, callback) => callback(ctx);
  plugin.apply(ctx);
  return { slots, tabTypes, document, legacy: slots.get('sidebar.right.pane.tab#dsh-deeper-ptc'), dock: slots.get('conversation.composer.dock#deeper-ptc-side'),
    writes, calls, copies, dispose: () => effects.forEach(cleanup => cleanup()),
    setLocale: id => { localeId = id; localeRevision++; for (const listener of localeListeners) listener(); } };
}

const windows = (value = {}) => ({ status: 'ready', writable: true, revision: 7, value: {
  environment: 'powershell', wslDistribution: '', shellExecutable: 'pwsh-7', hostPlatform: 'win32', hostArch: 'x64',
  shellChoices: [{ id: 'pwsh-7', label: 'PowerShell 7', path: 'C:/pwsh.exe', family: 'powershell' }], ...value } });
const noTools = { v: 1, epoch: 0, blocked: [], report: null };

// Render one conversation's Deeper PTC panel (or its capsule) and unmount it even when an assertion
// fails, so timers never keep the process alive.
async function withPanel(f, { sessions = {}, tools = noTools, activity, sleep, project, creative, preset = 'deeper-ptc', sessionId = 'deep', entry = f.dock } = {}, body) {
  f.document.sessionId = sessionId;
  const injected = entry.slot.inject(sessionId);
  const jobsStore = injected.hooks?.jobs;
  let view;
  await act(async () => { view = Renderer.create(React.createElement(entry.render, { ...injected, sessionId,
    useProjection: key => key === 'agentPreset' ? preset : key === 'deepPtcTools' ? tools : key === 'deepPtcActivity' ? activity : key === 'deepPtcSleep' ? sleep : key === 'deepPtcProject' ? project : key === 'deepPtcCreative' ? creative : undefined,
    useJobs: jobsStore ? select => select(React.useSyncExternalStore(jobsStore.subscribe, jobsStore.getState)) : undefined,
    useSessionStatus: select => select(new Map()), useSessions: select => select(sessions) })); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  try { await body(view); } finally { await act(async () => view.unmount()); }
}
// The Deeper PTC settings page, where the appearance controls live.
async function withSettings(f, body) {
  let view;
  await act(async () => { view = Renderer.create(React.createElement(f.slots.get('settings.section#deeper-ptc').render, {})); });
  try { await body(view); } finally { await act(async () => view.unmount()); }
}
const radios = view => view.root.findAllByProps({ role: 'radio' });
const checked = view => radios(view).find(node => node.props['aria-checked']).props.children;
const text = view => JSON.stringify(view.toJSON());
const visibleText = node => typeof node === 'string' ? node : node.children.map(visibleText).join(' ');
const sections = view => view.root.findAllByType('section').map(node => node.props['aria-label']);
const jobs = (count, status) => Array.from({ length: count }, (_, index) => ({
  id: `${status}-${index}`, label: `${status}-${index}`, status, startedAt: index,
  finishedAt: status === 'running' ? undefined : index + 10,
}));
const outputs = count => Array.from({ length: count }, (_, index) => ({
  path: `C:\\work\\out-${count - index}.md`, kind: index === 0 ? 'presented' : 'produced', turn: count - index }));

test('the panel uses the composer dock and its own settings page, with a hint for saved sidebar tabs', () => {
  const f = fixture({ snapshot: windows() });
  assert.deepEqual(plain(f.tabTypes.map(type => ({ id: type.id, kind: type.kind, guide: type.guide.map(entry => entry.id) }))),
    [{ id: 'dsh-deeper-ptc', kind: 'deeper-ptc', guide: [] }]);
  assert.equal(f.tabTypes[0].title(), 'sideTitle');
  assert.ok(f.slots.has('sidebar.right.pane.tab.title#dsh-deeper-ptc'));
  assert.equal(f.slots.get('settings.section#deeper-ptc').slot.label(), 'title');
  assert.ok(f.slots.has('settings.section.icon#deeper-ptc'));
  // No entry reuses another plugin's id, so the settings nav lists Agent presets once.
  assert.equal(f.slots.has('settings.section#agent-presets'), false);
  assert.ok(f.dock, 'the capsule lives in the composer dock');
});

test('the panel holds the environment switch, outputs and tool state', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, {}, async view => {
    assert.deepEqual(radios(view).map(node => node.props.children), ['envAuto', 'fl_bash', 'WSL', 'PowerShell', 'Bash']);
    assert.equal(checked(view), 'PowerShell');
    assert.match(text(view), /envForNew/u, 'the switch applies to new sessions');
    assert.ok(view.root.findAllByType('button').some(node => node.props['aria-label'] === 'toolReset'));
    assert.deepEqual(sections(view), ['environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'toolsSection', 'interfaceSection']);
    assert.equal(view.root.findAllByProps({ role: 'switch', 'aria-label': 'visualEffects' }).length, 0, 'the effects switch lives in settings');
    assert.ok(view.root.findAll(node => node.props.title === 'outputsEmpty').length > 0);
  });
});

test('the panel resolves auto to fl_bash on Windows x64 and keeps PowerShell on ARM64', async () => {
  const x64 = fixture({ localeId: 'en', snapshot: windows({ environment: 'auto' }) });
  await withPanel(x64, {}, async view => {
    assert.deepEqual(radios(view).map(node => node.props.children), ['Auto', 'fl_bash', 'WSL', 'PowerShell', 'Bash']);
    assert.equal(checked(view), 'Auto');
    assert.match(text(view), /Automatic picks fl_bash/u);
  });
  const arm = fixture({ localeId: 'en', snapshot: windows({ environment: 'auto', hostArch: 'arm64' }) });
  await withPanel(arm, {}, async view => {
    assert.deepEqual(radios(view).map(node => node.props.children), ['Auto', 'WSL', 'PowerShell', 'Bash']);
    assert.match(text(view), /Automatic picks PowerShell/u);
  });
});

test('the creative mode switch asks this conversation only, never the profile', async () => {
  for (const [on, action] of [[false, 'on'], [true, 'off']]) {
    const f = fixture({ snapshot: windows() });
    await withPanel(f, { creative: { v: 1, on, subagent: false } }, async view => {
      const toggle = view.root.findByProps({ role: 'switch', 'aria-label': 'creativeSwitch' });
      assert.equal(toggle.props['aria-checked'], on);
      await act(async () => toggle.props.onClick());
      assert.deepEqual(plain(f.calls.at(-1).slice(0, 2)), ['deep', '/deeper-ptc-creative ' + JSON.stringify({ action })]);
      assert.equal(f.writes.length, 0, 'no profile setting is written');
    });
  }
});

test('a subagent conversation shows no creative mode switch', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, { creative: { v: 1, on: false, subagent: true } }, async view => {
    assert.equal(view.root.findAllByProps({ role: 'switch', 'aria-label': 'creativeSwitch' }).length, 0);
  });
});

test('switching environment writes the host form at its current revision and drops a shell of another family', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, {}, async view => {
    await act(async () => { radios(view).find(node => node.props.children === 'WSL').props.onClick(); });
    assert.deepEqual(plain(f.writes.at(-1)), { ops: [
      { op: 'set', path: ['environment'], value: 'wsl' }, { op: 'set', path: ['shellExecutable'], value: '' }], revision: 7 });
    assert.equal(checked(view), 'WSL');
    assert.match(text(view), /envSaved/u);
    await act(async () => { view.root.findByProps({ className: 'dpt-input' }).props.onChange({ target: { value: ' Ubuntu ' } }); });
    await act(async () => { await view.root.findByProps({ className: 'dpt-field' }).props.onSubmit({ preventDefault() {} }); });
    assert.deepEqual(plain(f.writes.at(-1)), { ops: [{ op: 'set', path: ['wslDistribution'], value: 'Ubuntu' }], revision: 8 });
  });
});

test('choosing the current environment writes nothing, and a rejected write is reported', async () => {
  const f = fixture({ snapshot: windows(), mutate: async () => false });
  await withPanel(f, {}, async view => {
    await act(async () => { radios(view).find(node => node.props.children === 'PowerShell').props.onClick(); });
    assert.equal(f.writes.length, 0);
    await act(async () => { radios(view).find(node => node.props.children === 'envAuto').props.onClick(); });
    assert.deepEqual(plain(f.writes.map(write => write.ops)), [[
      { op: 'set', path: ['environment'], value: 'auto' }, { op: 'set', path: ['shellExecutable'], value: '' }]]);
    assert.match(text(view), /envFailed/u);
    assert.equal(checked(view), 'PowerShell');
  });
});

test('a read-only form shows the environment without allowing a switch', async () => {
  const f = fixture({ snapshot: { ...windows(), writable: false } });
  await withPanel(f, {}, async view => {
    assert.ok(radios(view).every(node => node.props.disabled));
    assert.match(text(view), /readOnly/u);
  });
});

test('Windows Bash writes the environment and executable together from the panel', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, {}, async view => {
    await act(async () => radios(view).find(node => node.props.children === 'Bash').props.onClick());
    assert.equal(f.writes.length, 0);
    const exe = 'C:/Program Files/Niubash/bash.exe';
    await act(async () => view.root.findByProps({ 'aria-label': 'bashPath' }).props.onChange({ target: { value: ` ${exe} ` } }));
    await act(async () => view.root.findByProps({ className: 'dpt-field' }).props.onSubmit({ preventDefault() {} }));
    assert.deepEqual(plain(f.writes), [{ ops: [
      { op: 'set', path: ['environment'], value: 'bash' }, { op: 'set', path: ['shellExecutable'], value: exe },
    ], revision: 7 }]);
    assert.equal(checked(view), 'Bash');
  });
});

test('subagents keep live state indicators and show only their names and same-row durations', async () => {
  const f = fixture({ localeId: 'en', snapshot: windows({ hostPlatform: 'darwin', environment: 'auto', shellChoices: [] }) });
  const sessions = { projectionsBySession: { deep: { values: { subagentCatalog: [
    { id: 'child-1', label: 'Research', mode: 'continuable', activity: 'running' },
    { id: 'child-2', label: 'Report', mode: 'one-shot', activity: 'inactive' },
    { id: 'child-3', label: 'Live', mode: 'one-shot', activity: 'inactive' }] } } },
  byId: { 'child-3': { running: true }, 'child-2': { projectionValues: { subagentTiming: { settledMs: 75_000, lastTurnCompleted: true },
    tokenUsage: { uncachedInputTokens: 1000, outputTokens: 500, cacheReadTokens: 10_000, cacheWriteTokens: 0 } } } } };
  await withPanel(f, { sessions }, async view => {
    assert.deepEqual(radios(view).map(node => node.props.children), ['Auto', 'Zsh', 'Bash']);
    const rows = view.root.findAllByProps({ className: 'dpt-agent' });
    assert.deepEqual(rows.map(node => node.props['data-state']), ['running', 'completed', 'running']);
    assert.deepEqual(rows.map(visibleText), [' Research', ' Report 1m 15s', ' Live']);
    assert.equal(rows[1].children.at(-1).props.className, 'dpt-agent-duration');
    assert.equal(rows[1].props['aria-label'], 'Report · Done', 'the state remains accessible without visible status text');
    assert.deepEqual(sections(view).slice(0, 7), ['Execution environment', 'Deep sleep mode', 'Deep creative mode', 'Project cards', 'Shared board', 'Subagents', 'Background jobs']);
  });
});

test('every subagent renders, and the list is a scroll container once it outgrows the panel', async () => {
  const f = fixture({ localeId: 'en', snapshot: windows({ hostPlatform: 'darwin', environment: 'auto', shellChoices: [] }) });
  const catalog = Array.from({ length: 30 }, (_, index) => ({ id: `child-${index}`, label: `Child ${index}`, mode: 'one-shot', activity: 'inactive' }));
  const sessions = { projectionsBySession: { deep: { values: { subagentCatalog: catalog } } }, byId: {} };
  await withPanel(f, { sessions }, async view => {
    const rows = view.root.findAllByProps({ className: 'dpt-agent' });
    assert.equal(rows.length, 30, 'no display cap hides the later subagents');
    assert.equal(rows.at(-1).props['data-state'], 'idle');
    const list = view.root.findAllByProps({ className: 'dpt-agents-list' })[0];
    assert.ok(list, 'the list scrolls inside its section');
    const section = view.root.findByProps({ 'aria-label': 'Subagents' });
    assert.match(JSON.stringify(section.findAllByProps({ className: 'dpt-side-hint' }).map(node => node.props.children)), /30 total/u);
  });
});

test('output files show the newest first in three positions, and overflow takes one of them', async () => {
  const f = fixture({ snapshot: windows() });
  for (const [count, visible, hidden] of [[1, 1, 0], [3, 3, 0], [4, 2, 2], [9, 2, 7]]) {
    await withPanel(f, { activity: { v: 1, outputs: outputs(count) } }, async view => {
      const section = view.root.findByProps({ 'aria-label': 'outputsTitle' });
      const list = section.findAllByType('ul')[0];
      const shown = list.children.filter(node => node.props.className !== 'dpt-files-more');
      assert.deepEqual(shown.map(node => node.findByProps({ className: 'dpt-file-name' }).props.children),
        outputs(count).slice(0, visible).map(row => row.path.split('\\').at(-1)), `${count} files`);
      assert.equal(list.children.length, visible + (hidden ? 1 : 0), 'at most three positions');
      if (hidden) {
        assert.match(section.findByType('summary').props.children, new RegExp(`outputsMore ${hidden}`, 'u'));
        assert.equal(section.findAllByType('ul')[1].children.length, hidden);
      } else assert.equal(section.findAllByType('details').length, 0);
      assert.equal(list.children[0].findByType('button').props.title, outputs(count)[0].path, 'the full path is the tooltip');
    });
  }
});

test('every output opens through the native file viewer with its own session and intact path', async () => {
  const opened = [];
  const f = fixture({ snapshot: windows(), sidebar: {
    openResourceIn: (sessionId, address) => opened.push({ sessionId, address }),
    openResource() { assert.fail('the session-scoped API must take precedence'); },
  } });
  const files = [
    ['./设计图 #1?.svg', '设计图 #1?.svg'],
    ['C:\\work\\图表 100%\\a#b?.txt', 'C:/work/图表 100%/a#b?.txt'],
    ['/tmp/report & notes.txt', '/tmp/report & notes.txt'],
    ['\\\\server\\share\\报告.pdf', '//server/share/报告.pdf'],
  ];
  const sessionId = 'workspace /?#';
  await withPanel(f, { sessionId, activity: { outputs: files.map(([path], turn) => ({path, turn, kind:'produced'})) } }, async view => {
    const section = view.root.findByProps({ 'aria-label': 'outputsTitle' });
    const buttons = section.findAllByType('button');
    assert.equal(buttons.length, 4, 'folded outputs are also interactive');
    for (const button of buttons) await act(async () => button.props.onClick());
    assert.equal(opened.length, 4);
    for (const [index, call] of opened.entries()) {
      assert.equal(call.sessionId, sessionId);
      const url = new URL(call.address);
      assert.equal(url.protocol, 'dsh-resource:');
      assert.equal(url.hostname, 'file');
      assert.equal(url.search, '');
      assert.equal(url.hash, '');
      const [, scope, id, ...path] = url.pathname.split('/').map(decodeURIComponent);
      assert.equal(scope, 'session');
      assert.equal(id, sessionId);
      assert.equal(path.join('/'), files[index][1]);
    }
  });
});

test('output opening supports the older viewer API and reports a failed preview without breaking the panel', async () => {
  let fail = true;
  const opened = [];
  const f = fixture({ localeId: 'zh', snapshot: windows(), sidebar: {
    async openResource(address) {
      if (fail) throw new Error('No viewer claims this file');
      opened.push(address);
    },
  } });
  await withPanel(f, { activity: { outputs: outputs(1) } }, async view => {
    const section = view.root.findByProps({ 'aria-label': '输出文件' });
    await act(async () => section.findByType('button').props.onClick());
    assert.match(visibleText(section.findByProps({role:'status'})), /无法打开文件/u);
    assert.equal(view.root.findAllByProps({className:'dpt-panel'}).length, 1);
    fail = false;
    await act(async () => section.findByType('button').props.onClick());
    assert.equal(opened.length, 1);
    assert.equal(section.findAllByProps({role:'status'}).length, 0);
  });
  await withPanel(fixture({snapshot:windows()}), {activity:{outputs:outputs(1)}}, async view => {
    const section = view.root.findByProps({'aria-label':'outputsTitle'});
    await act(async () => section.findByType('button').props.onClick());
    assert.match(visibleText(section.findByProps({role:'status'})), /outputOpenFailed/u);
  });
});

test('the bottom capsule collapses the independent side panel without opening the native sidebar', async () => {
  const opened = [];
  const f = fixture({ snapshot: windows(), sidebar: { openTab: kind => opened.push(kind) } });
  await withPanel(f, { entry: f.dock }, async view => {
    assert.match(text(view), /PowerShell/u);
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 1);
    assert.ok(f.document.attributes.has('data-dpt-panel-open'));
    await act(async () => view.root.findByProps({ className: 'dpt-capsule' }).props.onClick());
    assert.deepEqual(opened, []);
    assert.equal(view.root.findAllByProps({ className: 'dpt-panel' }).length, 0);
  });
  const g = fixture({ snapshot: windows() });
  g.document.width = 600;
  await withPanel(g, { entry: g.dock }, async view => {
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0);
    await act(async () => view.root.findByProps({ className: 'dpt-capsule' }).props.onClick());
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props['data-floating'], '');
  });
  await withPanel(g, { entry: g.dock, preset: 'standard' }, async view => assert.equal(view.toJSON(), null));
});

test('the side panel follows conversation resizing and disappears under a fullscreen native sidebar', async () => {
  const document = fakeDocument();
  const observers = [];
  const f = fixture({ snapshot: windows(), browser: {
    document, MutationObserver: class {
      constructor(callback) { observers.push(callback); }
      observe() {}
      disconnect() {}
    },
  } });
  const layoutChanged = async () => act(async () => {
    observers.forEach(changed => changed([{ type: 'attributes', target: document.region }]));
    await new Promise(resolve => setTimeout(resolve, 5));
  });
  await withPanel(f, {}, async view => {
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props.style.right, 0);
    document.width = 1000;
    await layoutChanged();
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props.style.right, 200);
    document.fullscreen = true;
    await layoutChanged();
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0);
    assert.equal(document.attributes.has('data-dpt-panel-open'), false);
    document.fullscreen = false;
    await layoutChanged();
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 1);
  });
  assert.equal(document.attributes.has('data-dpt-panel-open'), false);
});

test('the effects switch removes and restores the effects at once and remembers the choice', async () => {
  const document = fakeDocument();
  const attrs = new Set();
  const listeners = new Map();
  const storage = new Map();
  const listening = type => listeners.get(type)?.size ?? 0;
  Object.assign(document, {
    addEventListener(type, listener) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(listener); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
  });
  Object.assign(document.body, {
    toggleAttribute: (name, on) => on ? attrs.add(name) : attrs.delete(name),
    hasAttribute: name => attrs.has(name), removeAttribute: name => attrs.delete(name),
  });
  const f = fixture({ snapshot: windows(), storage, activeEffects: true, browser: {
    document,
    MutationObserver: class { observe() {} disconnect() {} },
  } });
  const renderBridge = preset => f.slots.get('conversation.session.header.actions#deeper-ptc-session').render({
    sessionId: 'deep', useProjection: () => preset, useSessionStatus: () => new Map([['deep', { running: true }]]),
  });
  let bridge;
  try {
    await act(async () => { bridge = Renderer.create(renderBridge('deeper-ptc')); });
    await withSettings(f, async view => {
      const control = () => view.root.findByProps({ role: 'switch', 'aria-label': 'visualEffects' });
      assert.equal(control().props['aria-checked'], true);
      assert.match(text(view), /visualEffectsHint/u);
      assert.equal(attrs.has('data-dpt-ui'), true, 'the effects are on the page');
      assert.equal(listening('pointermove'), 1, 'the pointer spotlight listens once');
      assert.equal(listening('pointerdown'), 1, 'the click ripple listens once');
      await act(async () => control().props.onClick());
      assert.equal(control().props['aria-checked'], false);
      assert.equal(attrs.has('data-dpt-ui'), false);
      assert.equal(attrs.has('data-dpt-busy'), false);
      assert.equal(listening('pointermove'), 0);
      assert.equal(listening('pointerdown'), 0);
      await withSettings(fixture({ snapshot: windows(), storage }), async fresh => {
        assert.equal(fresh.root.findByProps({ role: 'switch', 'aria-label': 'visualEffects' }).props['aria-checked'], false);
      });
      await act(async () => control().props.onClick());
      assert.equal(attrs.has('data-dpt-ui'), true);
      assert.equal(listening('pointermove'), 1);
      await act(async () => bridge.update(renderBridge('standard')));
      // Leaving Deeper PTC keeps the effects for a short grace, so a switch between conversations never flips them.
      assert.equal(attrs.has('data-dpt-ui'), true);
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
      assert.equal(attrs.has('data-dpt-ui'), false);
      assert.equal(listening('pointermove'), 0);
    });
  } finally {
    await act(async () => bridge?.unmount());
    f.dispose();
  }
  assert.equal(listening('pointermove'), 0);
});

test('the effects are off unless the viewer asks for them, and an explicit choice wins', async () => {
  const styled = { ...fakeDocument(), querySelector: selector => selector === 'style[data-plugin="dsh-claude-style"]' ? {} : null };
  await withSettings(fixture({ snapshot: windows(), seed: false, browser: { document: styled } }), async view => {
    assert.equal(view.root.findByProps({ role: 'switch', 'aria-label': 'visualEffects' }).props['aria-checked'], false);
  });
  const chosen = new Map([['dsh-deeper-ptc:visual-effects', '1']]);
  await withSettings(fixture({ snapshot: windows(), storage: chosen, browser: { document: styled } }), async view => {
    assert.equal(view.root.findByProps({ role: 'switch', 'aria-label': 'visualEffects' }).props['aria-checked'], true);
    assert.match(text(view), /visualEffectsHint/u);
  });
});

test('the desktop jobs service is watched for this session and pushes running-to-finished updates', async () => {
  const listeners = new Set();
  const watched = new Set();
  const started = Date.now() - 5000;
  let state = { rows: { deep: [{ id: 'build', label: 'npm run build\nnpm test', status: 'running', startedAt: started }], other: jobs(1, 'failed') } };
  const jobsService = {
    state: { subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, getState: () => state },
    watchRows(id) { watched.add(id); return () => watched.delete(id); },
  };
  const f = fixture({ snapshot: windows(), jobsService });
  await withPanel(f, {}, async view => {
    assert.deepEqual([...watched], ['deep']);
    const row = () => view.root.findByProps({ className: 'dpt-job' });
    assert.equal(row().props['data-state'], 'running');
    const name = row().findByProps({ className: 'dpt-agent-name' });
    assert.equal(name.props.children, 'npm run build', 'a multi-line command shows its first line');
    assert.equal(name.props.title, 'npm run build\nnpm test', 'the whole command stays in the tooltip');
    await act(async () => {
      state = { rows: { ...state.rows, deep: [{ ...state.rows.deep[0], status: 'completed', finishedAt: Date.now() }] } };
      for (const listener of listeners) listener();
    });
    assert.equal(row().props['data-state'], 'completed', 'a finished job stays in place for a moment');
    await act(async () => {
      state = { rows: { ...state.rows, deep: [{ id: 'serve', label: 'serve', status: 'running', startedAt: Date.now() - 9000 }] } };
      for (const listener of listeners) listener();
    });
    await act(async () => {
      state = { rows: { ...state.rows, deep: [] } };
      for (const listener of listeners) listener();
    });
    const left = view.root.findAllByProps({ className: 'dpt-job' }).find(node => node.props['data-state'] === 'ended');
    assert.ok(left, 'a job the roster drops while running stays briefly as ended');
    assert.match(text(view), /jobsDoneCount 2/u, 'and counts as finished');
    assert.doesNotMatch(text(view), /failed-0/u);
  });
  assert.equal(watched.size, 0);
});

test('background jobs list only jobs long enough to matter, in start order, with counts in a one-line header', async () => {
  const now = Date.now();
  const job = (id, status, startedAgo, finishedAgo) => ({ id, label: id, status, startedAt: now - startedAgo, ...finishedAgo === undefined ? {} : { finishedAt: now - finishedAgo } });
  const deep = [
    job('flash', 'running', 300),
    job('quick-done', 'completed', 900, 600),
    job('old-done', 'completed', 60_000, 50_000),
    job('broke', 'failed', 40_000, 30_000),
    job('server', 'running', 20_000),
    job('just-done', 'completed', 8_000, 1_000),
    job('build', 'running', 10_000),
  ];
  const f = fixture({ snapshot: windows() });
  await withPanel(f, { sessions: { jobsBySession: { deep } } }, async view => {
    const card = view.root.findByProps({ 'aria-label': 'jobsTitle' });
    const listed = () => card.findAllByProps({ className: 'dpt-job' }).map(node => node.props.children[1].props.children);
    assert.deepEqual(listed(), ['server', 'build'], 'start order; sub-second jobs and jobs already finished when first seen stay out');
    assert.match(text(view), /jobsRunningCount 3.*jobsDoneCount 4/u);
    assert.match(text(view), /jobsFailedCount 1/u);
    const count = card.findByProps({ className: 'dpt-link dpt-side-count' });
    await act(async () => count.props.onClick());
    assert.deepEqual(listed().slice(2), ['quick-done', 'just-done', 'broke', 'old-done'], 'recently finished on request, newest first');
  });
  const many = Array.from({ length: 6 }, (_, index) => job('long-' + index, 'running', 10_000 + index));
  await withPanel(f, { sessions: { jobsBySession: { deep: many } } }, async view => {
    const card = view.root.findByProps({ 'aria-label': 'jobsTitle' });
    assert.equal(card.findAllByProps({ className: 'dpt-job' }).length, 4);
    assert.match(text(view), /jobsMore 2/u);
  });
  await withPanel(f, { sessions: { jobsBySession: { deep: [job('flash', 'completed', 400, 100)] } } }, async view => {
    const card = view.root.findByProps({ 'aria-label': 'jobsTitle' });
    assert.equal(card.props['data-compact'], '', 'only sub-second jobs: the section stays one line');
  });
});

test('the reload button resets only the current conversation through the host command and lists failed tools', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, { sessionId: 'session-A', tools: { ...noTools, report: { tools: [{ name: 'bad_tool', provider: 'example-plugin' }] } } }, async view => {
    assert.match(text(view), /bad_tool/u);
    assert.match(text(view), /example-plugin/u);
    const reload = view.root.findAllByType('button').find(node => node.props['aria-label'] === 'toolReset');
    await act(async () => { await reload.props.onClick(); });
    assert.deepEqual(plain(f.calls), [['session-A', '/deeper-ptc-reset-tools', []]]);
    assert.match(text(view), /toolResetDone/u);
  });
});

test('the panel and an existing reload result follow the DSH language', async () => {
  const f = fixture({ snapshot: windows(), localeId: 'en' });
  await withPanel(f, { sessions: { jobsBySession: { deep: jobs(1, 'running') } } }, async view => {
    assert.match(text(view), /Background jobs.*Output files.*Tool state/u);
    const reload = view.root.findAllByType('button').find(node => node.props['aria-label'] === 'Reload all tool states');
    await act(async () => reload.props.onClick());
    assert.match(text(view), /Tool states reloaded for this conversation/u);
    await act(async () => f.setLocale('zh'));
    assert.match(text(view), /后台任务.*运行中.*输出文件.*本对话工具状态已重载/u);
    assert.doesNotMatch(text(view), /Tool states reloaded for this conversation/u);
    assert.equal(f.calls.length, 1);
    assert.equal(f.writes.length, 0);
  });
});

test('a denied reset is shown as a failure; the panel never claims success', async () => {
  const f = fixture({ snapshot: windows(), outcome: { ok: false, error: { code: 'access-denied', message: 'access denied' } } });
  await withPanel(f, {}, async view => {
    await act(async () => { await view.root.findAllByType('button').find(node => node.props['aria-label'] === 'toolReset').props.onClick(); });
    assert.match(text(view), /toolResetFailed/u);
    assert.match(text(view), /access denied/u);
    assert.doesNotMatch(text(view), /toolResetDone/u);
  });
});

test('a missing remote command is distinguishable from a handler failure', async () => {
  for (const [outcome, reason] of [
    [{ ok: true, value: undefined }, /toolResetUnavailable/u],
    [{ ok: true, value: { result: { kind: 'error', text: 'state not writable' } } }, /state not writable/u],
  ]) {
    await withPanel(fixture({ snapshot: windows(), outcome }), {}, async view => {
      await act(async () => view.root.findAllByType('button').find(node => node.props['aria-label'] === 'toolReset').props.onClick());
      assert.match(text(view), reason);
      assert.doesNotMatch(text(view), /toolResetDone/u);
    });
  }
});

test('without settings or a readable tool state the panel keeps the reload button and shows what it has', async () => {
  const f = fixture({ snapshot: undefined });
  await withPanel(f, { tools: null }, async view => {
    assert.equal(radios(view).length, 0, 'no settings form, no environment switch');
    assert.ok(view.root.findAllByType('button').some(node => node.props['aria-label'] === 'toolReset'));
    assert.doesNotMatch(text(view), /toolFailures/u);
    assert.equal(f.calls.length, 0);
  });
});

test('other modes have no Deeper PTC side panel or capsule', async () => {
  const f = fixture({ snapshot: windows() });
  await withPanel(f, { preset: 'standard', activity: { v: 1, outputs: outputs(2) } }, async view => {
    assert.equal(view.toJSON(), null);
    assert.equal(view.root.findAllByType('button').some(node => node.props['aria-label'] === 'toolReset'), false);
    assert.equal(view.root.findAllByProps({ 'aria-label': 'outputsTitle' }).length, 0);
    assert.equal(f.calls.length, 0);
  });
});

test('the settings page holds the form, the effects switch and copyable diagnostics', async () => {
  const f = fixture({ snapshot: windows() });
  const page = f.slots.get('settings.section#deeper-ptc');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(page.render, {})); });
  try {
    assert.equal(view.root.findAllByType('form').length, 2, 'the environment and env-context forms');
    for (const label of ['envCtxEnabled', 'envCtxSystem', 'envCtxHardware', 'envCtxGithub', 'envCtxNpm']) {
      assert.equal(view.root.findAllByProps({ role: 'switch', 'aria-label': label }).length, 1, label);
    }
    assert.equal(view.root.findAllByProps({ role: 'switch', 'aria-label': 'visualEffects' }).length, 1);
    const copy = view.root.findAllByType('button').find(node => node.props.children === 'diagCopy');
    await act(async () => copy.props.onClick());
    assert.match(view.root.findByType('pre').props.children, /dsh-deeper-ptc client \| effects=/u);
  } finally { await act(async () => view.unmount()); }
});

test('env-context settings preview follows switches and drafts, shows the unsaved hint, and clears overrides', async () => {
  const snapshot = {
    system: { summary: 'linux x64, Node v24.0.0' },
    hardware: {
      summary: 'Test CPU, 8 cores @ 3200 MHz, 16.0 GB RAM, tier: medium',
      displaySummary: 'Test CPU, 8 cores @ 3200 MHz, 16.0 GB RAM (9.5 GB free), tier: medium',
    },
    github: { summary: 'token: yes, account: octocat' },
    npm: { summary: 'token: no, account: (not logged in)' },
  };
  const requests = [];
  const fakeFetch = async (url, init) => {
    requests.push([String(url), init?.method ?? 'GET']);
    return { ok: true, json: async () => ({ snapshot, preview: 'server preview' }) };
  };
  const f = fixture({ snapshot: windows(), browser: { fetch: fakeFetch } });
  const page = f.slots.get('settings.section#deeper-ptc');
  let view;
  await act(async () => {
    view = Renderer.create(React.createElement(page.render, {}));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  try {
    const preview = () => view.root.findByProps({ className: 'dpt-envctx-preview' }).findByType('pre').props.children;
    const masterSwitch = () => view.root.findAllByProps({ role: 'switch', 'aria-label': 'envCtxEnabled' })[0];
    const clearButtons = () => view.root.findAllByType('button').filter(node => node.props.className === 'dpt-envctx-clear');
    assert.deepEqual(plain(requests[0]), ['/deeper-ptc/env-context', 'GET']);
    assert.match(preview(), /^## 运行环境基准（对话前注入）\n/u);
    assert.match(preview(), /- 硬件：Test CPU, 8 cores @ 3200 MHz, 16\.0 GB RAM \(9\.5 GB free\), tier: medium/u);
    assert.match(preview(), /- npm：token: no, account: \(not logged in\)/u);
    assert.match(preview(), /- GitHub：token: yes, account: octocat/u);

    await act(async () => { masterSwitch().props.onClick(); await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.equal(masterSwitch().props['aria-checked'], false);
    assert.equal(preview(), 'envCtxPreviewDisabled');
    assert.doesNotMatch(preview(), /运行环境基准/u);

    await act(async () => { masterSwitch().props.onClick(); await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.equal(masterSwitch().props['aria-checked'], true);
    assert.match(preview(), /^## 运行环境基准（对话前注入）\n/u);

    const systemSwitch = () => view.root.findAllByProps({ role: 'switch', 'aria-label': 'envCtxSystem' })[0];
    await act(async () => { systemSwitch().props.onClick(); await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.doesNotMatch(preview(), /- 系统：/u);
    await act(async () => { systemSwitch().props.onClick(); await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.match(preview(), /- 系统：linux x64, Node v24\.0\.0/u);

    const toggleSystem = () => view.root.findAllByType('button').filter(node => node.props.className === 'dpt-link dpt-envctx-toggle')[0];
    assert.equal(view.root.findAllByProps({ 'aria-label': 'envCtxSystem envCtxOverrideLabel' }).length, 0, 'override input starts collapsed when empty');
    await act(async () => { toggleSystem().props.onClick(); });

    const input = () => view.root.findByProps({ 'aria-label': 'envCtxSystem envCtxOverrideLabel' });
    assert.equal(clearButtons().length, 0, 'no clear button before an override is drafted');
    assert.doesNotMatch(text(view), /envCtxUnsaved/u);
    await act(async () => { input().props.onChange({ target: { value: 'Draft OS' } }); });
    assert.match(preview(), /- 系统：Draft OS/u);
    assert.doesNotMatch(preview(), /linux x64, Node v24\.0\.0/u);
    assert.match(text(view), /envCtxUnsaved/u);
    assert.equal(clearButtons().length, 1);

    await act(async () => { clearButtons()[0].props.onClick(); });
    assert.equal(input().props.value, '');
    assert.match(preview(), /- 系统：linux x64, Node v24\.0\.0/u);
    assert.doesNotMatch(preview(), /Draft OS/u);
    assert.equal(clearButtons().length, 0);
    assert.match(text(view), /envCtxUnsaved/u, 'clearing restored the baseline as an unsaved draft');
  } finally { await act(async () => view.unmount()); }
});

test('renderClientPreview mirrors formatEnvContext for the same snapshot, switches and drafts', () => {
  const snapshot = {
    system: { summary: 'linux x64' },
    hardware: { summary: '8 cores, tier: medium', displaySummary: '8 cores, tier: medium' },
    github: { summary: 'token: no, account: (not logged in)' },
    npm: { summary: 'token: no, account: (not logged in)' },
  };
  const t = key => key;
  const draft = {
    envContextSystemCustom: '  Draft OS  ',
    envContextHardwareCustom: '',
    envContextGithubCustom: '',
    envContextNpmCustom: '',
    envContextCustom: 'line 1\nline 2',
  };
  const state = { enabled: true, system: true, hardware: false, github: true, npm: false };
  const config = {
    enabled: true,
    system: true,
    systemCustom: '  Draft OS  ',
    hardware: false,
    hardwareCustom: '',
    github: true,
    githubCustom: '',
    npm: false,
    npmCustom: '',
    custom: 'line 1\nline 2',
  };
  assert.equal(renderClientPreview(snapshot, state, draft, t), formatEnvContext(snapshot, config));
  assert.equal(renderClientPreview(snapshot, { enabled: false, system: true, hardware: true, github: true, npm: true }, draft, t), 'envCtxPreviewDisabled');
  assert.equal(renderClientPreview(snapshot, { enabled: true, system: false, hardware: false, github: false, npm: false }, { ...draft, envContextCustom: '   ' }, t), 'envCtxPreviewEmpty');
  const customOnly = renderClientPreview(snapshot, { enabled: true, system: false, hardware: false, github: false, npm: false }, { ...draft, envContextCustom: 'note' }, t);
  assert.equal(customOnly, '## 运行环境基准（对话前注入）\n- 自定义：note');
});

test('effects loop on paint-only properties and never take keys or window dragging', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  // The busy border runs a gradient's background position; no loop animates box-shadow.
  assert.match(source, /\$\{ON\}\[data-dpt-busy\] \$\{COMPOSER\}::before\{opacity:1;padding:2\.5px;animation:dpt-sheen/u);
  assert.match(source, /@keyframes dpt-sheen\{from\{background-position:0% 0\}to\{background-position:300% 0\}\}/u);
  assert.match(source, /@keyframes dpt-spin\{to\{transform:rotate\(360deg\)\}\}/u);
  assert.match(source, /@keyframes dpt-dot-flash\{0%,100%\{opacity:1\}50%\{opacity:\.35\}\}/u);
  assert.doesNotMatch(source, /dpt-breathe/u, 'no animated box-shadow');
  assert.doesNotMatch(source, /dpt-glow/u, 'the retired glow loop went with the sparks');
  assert.doesNotMatch(source, /:focus-within::before\{opacity:1;animation/u, 'focus does not start a loop');
  assert.match(source, /\.dpt-ripple\{[^}]*pointer-events:none/u, 'the click ripple never takes the pointer');
  assert.doesNotMatch(source, /-webkit-app-region:drag/u, 'nothing claims the window drag region');
  assert.doesNotMatch(source, /dpt-fx|watchFx/u, 'the composer sparks are gone');
  assert.doesNotMatch(source, /ctrlKey|metaKey/u, 'no keyboard shortcuts');
  assert.doesNotMatch(source, /setInterval\(update/u, 'no polling of the active session');
  assert.doesNotMatch(source, /getComputedStyle/u, 'host elements are found by their own attributes');
});

// Render the dock host and the toolbar capsule of one conversation together, as the composer does.
async function withComposer(f, { preset = 'deeper-ptc', sessionId = 'deep' } = {}, body) {
  f.document.sessionId = sessionId;
  const toolbar = f.slots.get('conversation.input.right#deeper-ptc-capsule');
  const props = { sessionId, ...f.dock.slot.inject(sessionId),
    useProjection: key => key === 'agentPreset' ? preset : key === 'deepPtcTools' ? noTools : undefined,
    useSessionStatus: select => select(new Map()), useSessions: select => select({}) };
  let view;
  await act(async () => { view = Renderer.create(React.createElement(React.Fragment, null,
    React.createElement('div', { id: 'dock' }, React.createElement(f.dock.render, props)),
    React.createElement('div', { id: 'toolbar' }, React.createElement(toolbar.render, props)))); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const within = id => view.root.find(node => node.props?.id === id);
  try { await body(view, within); } finally { await act(async () => view.unmount()); }
}
const capsules = node => node.findAll(child => child.type === 'button' && child.props?.className === 'dpt-capsule');
const claudeStyled = () => {
  const document = fakeDocument();
  document.body = { hasAttribute: name => name === 'data-dsh-claude-style' };
  return document;
};

test('auto placement docks the capsule below the composer and moves it into the toolbar beside dsh-claude-style', async () => {
  const plainHost = fixture({ snapshot: windows(), storage: new Map([[CAPSULE_KEY, 'auto']]) });
  assert.ok(plainHost.slots.has('conversation.input.right#deeper-ptc-capsule'), 'the toolbar slot is registered');
  await withComposer(plainHost, {}, async (view, within) => {
    assert.equal(capsules(within('dock')).length, 1);
    assert.equal(capsules(within('toolbar')).length, 0);
    assert.equal(within('dock').findByProps({ className: 'dpt-capsule-row' }).props['data-placement'], 'dock');
  });
  const styled = fixture({ snapshot: windows(), storage: new Map([[CAPSULE_KEY, 'auto']]), browser: { document: claudeStyled() } });
  await withComposer(styled, {}, async (view, within) => {
    // The dock keeps its marker and the panel, but takes no row.
    const row = within('dock').findByProps({ className: 'dpt-capsule-row' });
    assert.equal(row.props['data-placement'], 'toolbar');
    assert.equal(capsules(within('dock')).length, 0);
    const [compact] = capsules(within('toolbar'));
    assert.equal(compact.props['data-compact'], '');
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 1, 'wide conversations dock the panel');
    await act(async () => compact.props.onClick());
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0, 'the toolbar capsule collapses the same panel');
    assert.equal(capsules(within('toolbar'))[0].props['aria-expanded'], false);
    await act(async () => capsules(within('toolbar'))[0].props.onClick());
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 1);
  });
  await withComposer(styled, { preset: 'standard' }, async view => assert.equal(capsules(view.root).length, 0));
});

test('the capsule position is a remembered choice, and hidden leaves the sidebar tab as the way back', async () => {
  const storage = new Map([['dsh-deeper-ptc:panel-location', 'beside']]);
  const f = fixture({ snapshot: windows(), storage, seed: false });
  const page = f.slots.get('settings.section#deeper-ptc');
  let settings;
  await act(async () => { settings = Renderer.create(React.createElement(page.render, {})); });
  const group = () => settings.root.findByProps({ role: 'radiogroup', 'aria-label': 'capsulePlacement' });
  const option = label => group().findAll(node => node.props.role === 'radio' && node.props.children === label)[0];
  try {
    assert.equal(option('placementHidden').props['aria-checked'], true, 'the capsule is hidden unless the viewer chooses otherwise');
    await act(async () => option('placementAuto').props.onClick());
    assert.match(text(settings), /placementAutoNow/u);
    await act(async () => option('placementHidden').props.onClick());
    assert.equal(storage.get('dsh-deeper-ptc:capsule-placement'), 'hidden');
    // The tab type is listed on the new-tab guide while the capsule is hidden.
    assert.deepEqual(plain(f.tabTypes.at(-1).guide.map(entry => entry.id)), ['deeper-ptc']);
    await withComposer(f, {}, async (view, within) => {
      assert.equal(capsules(view.root).length, 0);
      await act(async () => view.root.findByProps({ className: 'dpt-sidecar' }).findByProps({ 'aria-label': 'panelClose' }).props.onClick());
      assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0);
      let tab;
      await act(async () => { tab = Renderer.create(React.createElement(f.legacy.render, { sessionId: 'deep' })); });
      assert.match(text(tab), /panelMovedHidden/u);
      await act(async () => tab.root.findByType('button').props.onClick());
      assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 1, 'the tab button reopens the panel');
      await act(async () => tab.unmount());
      assert.equal(within('dock').findByProps({ className: 'dpt-capsule-row' }).props['data-placement'], 'hidden');
    });
    await act(async () => option('placementDock').props.onClick());
    assert.deepEqual(plain(f.tabTypes.at(-1).guide), []);
  } finally { await act(async () => settings.unmount()); }
  await withComposer(fixture({ snapshot: windows(), storage: new Map([['dsh-deeper-ptc:capsule-placement', 'toolbar']]) }), {},
    async (view, within) => assert.equal(capsules(within('toolbar')).length, 1, 'a stored choice applies without compact themes'));
});

test('the side panel edge resizes the panel within bounds and remembers the width', async () => {
  const storage = new Map();
  const f = fixture({ snapshot: windows(), storage });
  await withPanel(f, {}, async view => {
    const sidecar = () => view.root.findByProps({ className: 'dpt-sidecar' });
    const handle = () => view.root.findByProps({ role: 'separator' });
    const settle = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    assert.equal(sidecar().props.style.width, 280);
    assert.equal(handle().props['aria-valuemax'], 640, 'room 1200 leaves 540 for the conversation, capped at 640');
    await act(async () => handle().props.onKeyDown({ key: 'ArrowLeft', shiftKey: false, preventDefault() {} }));
    await settle();
    assert.equal(sidecar().props.style.width, 296);
    assert.equal(storage.get('dsh-deeper-ptc:side-panel-width'), '296');
    // Dragging the left edge leftwards widens the panel; the release is what gets remembered.
    const listeners = {};
    const target = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: type => { delete listeners[type]; }, setPointerCapture() {} };
    await act(async () => handle().props.onPointerDown({ button: 0, clientX: 900, pointerId: 1, currentTarget: target, preventDefault() {} }));
    await act(async () => listeners.pointermove({ clientX: 700 }));
    await settle();
    assert.equal(sidecar().props.style.width, 496);
    assert.equal(storage.get('dsh-deeper-ptc:side-panel-width'), '296', 'not written while dragging');
    await act(async () => listeners.pointermove({ clientX: 0 }));
    await act(async () => listeners.pointerup({}));
    await settle();
    assert.equal(sidecar().props.style.width, 640, 'clamped to the room left for the conversation');
    assert.equal(storage.get('dsh-deeper-ptc:side-panel-width'), '640');
    assert.equal(Object.keys(listeners).length, 0, 'the drag listeners are removed on release');
    await act(async () => handle().props.onDoubleClick());
    await settle();
    assert.equal(sidecar().props.style.width, 280);
  });
  // The remembered width shrinks to fit a smaller room instead of covering the conversation.
  const small = fixture({ snapshot: windows(), storage: new Map([['dsh-deeper-ptc:side-panel-width', '600']]) });
  small.document.width = 900;
  await withPanel(small, {}, async view => {
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props.style.width, 360);
  });
});

test('a widget pinned to the bottom-right corner leaves the panel bottom clear', async () => {
  const document = fakeDocument();
  const base = document.querySelectorAll;
  document.querySelectorAll = selector => selector === '.dshwv-root .dshwv-img'
    ? [{ getBoundingClientRect: () => ({ left: 1050, right: 1200, top: 650, bottom: 800, width: 150, height: 150 }) }] : base(selector);
  await withPanel(fixture({ snapshot: windows(), browser: { document } }), {}, async view => {
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props.style['--dpt-inset-bottom'], '150px');
  });
  await withPanel(fixture({ snapshot: windows() }), {}, async view => {
    assert.equal(view.root.findByProps({ className: 'dpt-sidecar' }).props.style['--dpt-inset-bottom'], undefined);
  });
});

test('moving between two Deeper PTC conversations never removes and re-adds the effects', async () => {
  const document = fakeDocument();
  const writes = [];
  const attrs = new Set();
  Object.assign(document, { createElement: tagName => ({ tagName, dataset: {}, style: {}, setAttribute() {}, getContext: () => null, remove() {} }) });
  Object.assign(document.body, {
    toggleAttribute: (name, on) => { if (name === 'data-dpt-ui') writes.push(on); on ? attrs.add(name) : attrs.delete(name); },
    hasAttribute: name => attrs.has(name), removeAttribute: name => attrs.delete(name), appendChild() {},
  });
  const f = fixture({ snapshot: windows(), activeEffects: true, browser: { document, MutationObserver: class { observe() {} disconnect() {} } } });
  const bridge = id => f.slots.get('conversation.session.header.actions#deeper-ptc-session').render({
    sessionId: id, useProjection: () => 'deeper-ptc', useSessionStatus: () => new Map() });
  let view;
  try {
    await act(async () => { view = Renderer.create(bridge('a')); });
    assert.equal(attrs.has('data-dpt-ui'), true);
    writes.length = 0;
    // The host swaps the header: one bridge unmounts and the next mounts in the same commit.
    await act(async () => view.update(bridge('b')));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)); });
    assert.equal(writes.includes(false), false, 'the attribute was never removed');
    assert.equal(attrs.has('data-dpt-ui'), true);
    // A later session update that keeps the effects on writes nothing: the state is compared first.
    writes.length = 0;
    await act(async () => view.update(f.slots.get('conversation.session.header.actions#deeper-ptc-session').render({
      sessionId: 'b', useProjection: () => 'deeper-ptc', useSessionStatus: () => new Map([['b', { running: true }]]) })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)); });
    assert.deepEqual(writes, [], 'an unchanged on-state touches no DOM');
  } finally {
    await act(async () => view?.unmount());
    f.dispose();
  }
});

test('a re-mounted transcript replays no entrance animation', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const theme = source.slice(source.indexOf('const THEME_CSS'), source.indexOf('function injectCss'));
  assert.match(theme, /\[data-dpt-anim\]\{animation:dpt-bubble-rise/u, 'the entrance animation is opt-in per bubble');
  assert.doesNotMatch(theme, /\[data-message-bubble\]\{[^}]*animation:dpt-bubble-rise/u, 'no animation on every bubble');
  assert.match(source, /bubbles\.length > 4/u, 'a bulk mount is never treated as new messages');
  assert.match(source, /data-dpt-anim/u);
});

test('the long-session optimisation is gone', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /data-dpt-lazy|content-visibility:auto|longSessionSwitch/u);
});

test('the settings page fits its width and skill descriptions wrap instead of forcing a horizontal scroll', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.match(source, /\.dpt-settings\{display:grid;[^}]*width:100%[^}]*min-width:0[^}]*grid-template-columns:minmax\(0,1fr\)/u);
  assert.match(source, /\.dpt-settings \.dpt-skill-list\{[^}]*min-width:0/u);
  assert.match(source, /\.dpt-settings \.dpt-skill-row\{[^}]*min-width:0[^}]*max-width:100%/u);
  assert.match(source, /\.dpt-settings \.dpt-skill-desc\{[^}]*white-space:normal/u);
  assert.match(source, /\.dpt-settings \.dpt-skill-desc\{[^}]*overflow-wrap:anywhere/u);
  assert.doesNotMatch(source, /\.dpt-settings \.dpt-skill-desc\{[^}]*-webkit-line-clamp/u, 'the settings description is not clamped');
  assert.match(source, /\.dpt-skill \.dpt-skill-desc\{[^}]*white-space:nowrap/u, 'the side panel keeps its one-line summary');
});

test('the effects never rewrite host design tokens, fonts or every control on the page', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const theme = source.slice(source.indexOf('const THEME_CSS'), source.indexOf('function injectCss'));
  assert.doesNotMatch(theme, /--dsw-[\w-]+:/u, 'no host design token is redefined');
  assert.doesNotMatch(theme, /--ds-font-family[\w-]*:|text-rendering|font-smoothing/u, 'no page-wide font change');
  assert.doesNotMatch(theme, /:where\(button/u, 'no transition on every control');
  assert.doesNotMatch(theme, /\$\{ON\} \*/u, 'no rule over every element');
  assert.match(theme, /^:root\{--dpt-dur-fast/mu, 'private variables are defined once, not toggled');
});

test('opening an older layout drops retired sections and preserves the remaining order', async () => {
  const key = 'dsh-deeper-ptc:panel-order';
  const storage = new Map([[key, JSON.stringify(['outputs', 'ssh', 'retired', 'environment'])]]);
  const f = fixture({ snapshot: windows(), storage });
  await withPanel(f, {}, async view => {
    assert.deepEqual(sections(view).slice(0, 2), ['outputsTitle', 'environment']);
    assert.deepEqual(JSON.parse(storage.get(key)), ['outputs', 'environment', 'sleep', 'creative', 'project', 'board', 'agents', 'jobs', 'tools', 'interface']);
  });
});

test('panel sections reorder by drag or keyboard, and the order is remembered', async () => {
  const storage = new Map();
  // The section under the pointer: the upper half of "environment" or the lower half of "outputs".
  let under = { key: 'environment', top: 0 };
  const document = { ...fakeDocument(), elementFromPoint: () => ({ closest: () => ({
    getAttribute: () => under.key, getBoundingClientRect: () => ({ top: under.top, height: 100 }) }) }) };
  const f = fixture({ snapshot: windows(), storage, browser: { document } });
  await withPanel(f, {}, async view => {
    const grips = () => view.root.findAll(node => node.props?.className === 'dpt-grip');
    const order = () => sections(view);
    const gripOf = key => view.root.find(node => node.props?.className === 'dpt-sortable' && node.props['data-key'] === key)
      .find(node => node.props?.className === 'dpt-grip');
    const drag = async (key, clientY) => {
      await act(async () => gripOf(key).props.onPointerDown({ button: 0, pointerId: 1, preventDefault() {}, currentTarget: { setPointerCapture() {} } }));
      await act(async () => gripOf(key).props.onPointerMove({ clientX: 0, clientY }));
      assert.equal(view.root.findAll(node => node.props?.className === 'dpt-sortable' && node.props['data-drop']).length, 1, 'a drop line shows');
      await act(async () => gripOf(key).props.onPointerUp({ clientX: 0, clientY }));
    };
    assert.deepEqual(order(), ['environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'toolsSection', 'interfaceSection']);
    // Drag tool state onto the upper half of the environment section: it moves to the top.
    await drag('tools', 10);
    assert.deepEqual(order(), ['toolsSection', 'environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'interfaceSection']);
    // Drag tool state onto the lower half of output files: it lands after them.
    under = { key: 'outputs', top: 0 };
    await drag('tools', 90);
    assert.deepEqual(order(), ['environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'toolsSection', 'interfaceSection']);
    under = { key: 'environment', top: 0 };
    await drag('tools', 10);
    assert.deepEqual(order(), ['toolsSection', 'environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'interfaceSection']);
    // Keyboard: the output files section moves up one place.
    await act(async () => grips()[8].props.onKeyDown({ key: 'ArrowUp', preventDefault() {} }));
    assert.deepEqual(order(), ['toolsSection', 'environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'outputsTitle', 'jobsTitle', 'interfaceSection']);
    await act(async () => grips()[0].props.onKeyDown({ key: 'ArrowDown', preventDefault() {} }));
    assert.deepEqual(order(), ['environment', 'toolsSection', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'outputsTitle', 'jobsTitle', 'interfaceSection']);
  });
  assert.deepEqual(JSON.parse(storage.get('dsh-deeper-ptc:panel-order')), ['environment', 'tools', 'sleep', 'creative', 'project', 'board', 'agents', 'outputs', 'jobs', 'interface'], 'hidden sections keep a place too');
});

test('the panel location setting moves the whole panel into the right sidebar tab', async () => {
  const storage = new Map();
  const opened = [];
  const f = fixture({ snapshot: windows(), storage, sidebar: { openTab: (kind, options) => opened.push({ kind, options }) } });
  await withSettings(f, async settings => {
    const group = settings.root.findByProps({ role: 'radiogroup', 'aria-label': 'panelLocation' });
    const option = label => group.findAll(node => node.props.role === 'radio' && node.props.children === label)[0];
    assert.equal(option('locationBeside').props['aria-checked'], true, 'beside the conversation by default');
    await act(async () => option('locationSidebar').props.onClick());
    assert.equal(storage.get('dsh-deeper-ptc:panel-location'), 'sidebar');
  });
  assert.deepEqual(plain(f.tabTypes.at(-1).guide.map(entry => entry.id)), ['deeper-ptc'], 'the sidebar page is offered on the new-tab guide');
  await withComposer(f, {}, async (view, within) => {
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0, 'nothing docks beside the conversation');
    await act(async () => capsules(within('dock'))[0].props.onClick());
    assert.deepEqual(plain(opened), [{ kind: 'deeper-ptc', options: { revealIfOpened: true } }], 'the capsule opens the sidebar page');
    assert.equal(view.root.findAllByProps({ className: 'dpt-sidecar' }).length, 0);
    let tab;
    await act(async () => { tab = Renderer.create(React.createElement(f.legacy.render, { sessionId: 'deep' })); });
    try {
      assert.equal(tab.root.findAllByProps({ className: 'dpt-sidebar-panel' }).length, 1, 'the tab draws the whole panel');
      assert.ok(sections(tab).includes('toolsSection'), 'with the conversation’s own live state');
      assert.doesNotMatch(text(tab), /sideOtherMode/u);
    } finally { await act(async () => tab.unmount()); }
  });
});

test('with dsh-better-sidebar the panel is one of its pages and the capsule opens it there', async () => {
  const registered = [];
  const opened = [];
  const betterSidebar = {
    registerTab(descriptor) { registered.push(descriptor); return () => {}; },
    openTab: (seed, scope) => opened.push({ seed, scope }),
  };
  const nativeOpens = [];
  const f = fixture({ snapshot: windows(), betterSidebar, storage: new Map([['dsh-deeper-ptc:panel-location', 'sidebar']]),
    sidebar: { openTab: kind => nativeOpens.push(kind) } });
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'deeper-ptc:panel');
  assert.equal(registered[0].single, true);
  assert.equal(registered[0].title(), 'sideTitle');
  assert.deepEqual(plain(f.tabTypes.at(-1).guide), [], 'no second Deeper PTC entry beside better-sidebar’s own');
  await withComposer(f, {}, async (view, within) => {
    await act(async () => capsules(within('dock'))[0].props.onClick());
    assert.deepEqual(plain(opened), [{ seed: { type: 'deeper-ptc:panel' }, scope: { sessionId: 'deep' } }]);
    assert.deepEqual(nativeOpens, []);
    let page;
    await act(async () => { page = Renderer.create(registered[0].component({ scope: { sessionId: 'deep' } })); });
    try { assert.ok(sections(page).includes('toolsSection'), 'the page draws this conversation’s panel'); }
    finally { await act(async () => page.unmount()); }
  });
  let other;
  await act(async () => { other = Renderer.create(registered[0].component({ scope: { sessionId: 'elsewhere' } })); });
  try { assert.match(text(other), /sideOtherMode/u, 'a conversation without a Deeper PTC panel shows what applies to new sessions'); }
  finally { await act(async () => other.unmount()); }
});

test('the project editor button finds the Project cards view in the host’s more-views menu', async () => {
  const document = fakeDocument();
  const clicks = [];
  let expanded = false;
  const item = { textContent: ' projectTab ', click: () => clicks.push('item') };
  const more = { getAttribute: name => name === 'aria-expanded' ? String(expanded) : null, click: () => { expanded = !expanded; clicks.push('more'); } };
  const tabRow = { parentElement: { querySelector: selector => selector === 'button[aria-haspopup="menu"]' ? more : null } };
  const base = document.querySelectorAll;
  document.querySelectorAll = selector => selector === '[role="menu"] [role="menuitem"]' ? (expanded ? [item] : []) : base(selector);
  document.querySelector = selector => selector === '[data-conversation-tabs]' ? tabRow : null;
  // The handler polls its own 10 × 30ms window for the menu items, so wait for the clicks instead of a fixed sleep.
  const settle = async wanted => {
    for (let waited = 0; waited < 3000 && clicks.length < wanted; waited += 25) await new Promise(resolve => setTimeout(resolve, 25));
  };
  const f = fixture({ snapshot: windows(), browser: { document } });
  await withPanel(f, {}, async view => {
    const button = view.root.findAll(node => node.type === 'button' && node.props.children === 'projectPanelEdit')[0];
    await act(async () => { button.props.onClick(); await settle(2); });
    assert.deepEqual(clicks, ['more', 'item'], 'the menu opens and the Project cards item is chosen');
    assert.doesNotMatch(text(view), /projectPanelNoTab/u);
    item.textContent = 'other';
    clicks.length = 0;
    expanded = false;
    await act(async () => { button.props.onClick(); await settle(2); });
    assert.deepEqual(clicks, ['more', 'more'], 'a miss closes the menu again');
    assert.match(text(view), /projectPanelNoTab/u);
  });
});

test('the side panel switches deep sleep mode on and off, and shows the running state', async () => {
  const f = fixture({ snapshot: windows() });
  const off = { v: 1, on: false, phase: 'off', series: undefined, cards: [], answered: 0, objective: '', goalId: undefined, rounds: 0, runs: 0, reason: undefined, at: 0 };
  await withPanel(f, { sleep: off }, async view => {
    const section = view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dpt-side-sleep'))[0];
    assert.ok(section, 'the switch has its own section');
    const toggle = section.findAllByType('button').find(node => node.props.role === 'switch');
    assert.ok(toggle, 'the section uses the same switch as Deep creative mode');
    assert.equal(toggle.props['aria-checked'], false, 'the switch reads off');
    await act(async () => { toggle.props.onClick(); });
    assert.equal(f.calls.at(-1)[0], 'deep', 'the command runs in this conversation');
    assert.match(f.calls.at(-1)[1], /^\/deeper-ptc-sleep \{"action":"on"\}$/u);
  });
  const running = { ...off, on: true, phase: 'running', objective: '把迁移做完', cards: [{ id: 'sleep-1-1', title: '目标', count: 2 }], answered: 1, rounds: 3 };
  await withPanel(f, { sleep: running }, async view => {
    const section = view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dpt-side-sleep'))[0];
    const toggle = section.findAllByType('button').find(node => node.props.role === 'switch');
    assert.equal(toggle.props['aria-checked'], true, 'the switch stays on');
    const note = JSON.stringify(section.findAllByType('p').map(node => node.props.children));
    assert.deepEqual(JSON.parse(note), ['sleepHintOff'], 'the description never changes with the run; progress stays out of the sidebar');
    await act(async () => { toggle.props.onClick(); });
    assert.match(f.calls.at(-1)[1], /^\/deeper-ptc-sleep \{"action":"off"\}$/u, 'clicking an on switch turns it off');
  });
});

test('the panel shows what deep sleep waits for and how long it has waited', async () => {
  const f = fixture({ snapshot: windows(), localeId: 'zh' });
  const sleep = { v: 1, on: true, phase: 'running', cards: [], answered: 1, objective: 'x', rounds: 3, runs: 1, at: 0,
    wait: { names: ['background job job-1', 'subagent worker'], at: Date.now() - 65000 } };
  await withPanel(f, { sleep }, async view => {
    const section = view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dpt-side-sleep'))[0];
    assert.ok(section, 'the sleep section renders');
    const note = section.findAllByType('p').find(node => node.props['data-wait'] !== undefined);
    assert.ok(note, 'the wait line replaces the usual description');
    assert.match(String(note.props.children), /等待中：background job job-1, subagent worker（已等 1 分 \d+ 秒）/u);
  });
});

test('the panel renders the finished run and the settings gate', async () => {
  const f = fixture({ snapshot: windows() });
  const done = { v: 1, on: true, phase: 'done', series: 'sleep-1', cards: [{ id: 'sleep-1-1', title: '目标', count: 2 }],
    answered: 2, objective: '把目录写完', goalId: 'goal-1', rounds: 3, runs: 1, reason: null, at: 1 };
  await withPanel(f, { sleep: done }, async view => {
    const section = view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dpt-side-sleep'))[0];
    assert.ok(section, 'the section still renders after the run');
    assert.deepEqual(section.findAllByType('p').map(node => node.props.children), ['sleepHintOff'], 'the same description after the run');
    const toggle = section.findAllByType('button').find(node => node.props.role === 'switch');
    assert.equal(toggle.props['aria-checked'], true, 'the switch stays on');
  });
  const offForm = { ...windows(), value: { ...windows().value, deepSleep: false } };
  await withPanel(fixture({ snapshot: offForm }), {}, async view => {
    assert.equal(view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dpt-side-sleep')).length, 0,
      'the section disappears when the feature is switched off');
  });
});

test('the project section lists related workspaces and saves this conversation’s access choice', async () => {
  const f = fixture({ snapshot: windows({ projectCards: true }) });
  const node = (path, parent, cards = 0) => ({ path, title: path.split('/').at(-1), parent, cards });
  const project = { v: 1, cards: [], proposals: [], access: { include: [], exclude: ['/r/app/child/deep'], noChildren: false }, family: { self: '/r/app', nodes: [
    node('/r', null, 1), node('/r/app', '/r', 2), node('/r/app/child', '/r/app', 3), node('/r/app/child/deep', '/r/app/child'),
    node('/r/lib', '/r', 1), node('/r/lib/inner', '/r/lib'), node('/s', null),
  ] } };
  await withPanel(f, { project }, async view => {
    const head = view.root.find(item => item.props.className === 'dpt-access-head');
    assert.match(JSON.stringify(view.toJSON()), /accessLinked/u, 'the nested child is read by default');
    await act(async () => head.props.onClick());
    const rows = () => view.root.findAll(item => item.props.className === 'dpt-access-name').map(item => item.props.children);
    const more = () => view.root.findAll(item => item.props.className === 'dpt-access-more');
    assert.deepEqual(rows(), ['r', 'app', 'child'], 'by default only the parent, this workspace and its children');
    assert.equal(more().length, 1, 'the sibling folds into one row');
    assert.match(more()[0].props.children, /accessSiblings/u);
    const box = name => view.root.findAll(item => item.props.className === 'dpt-access-label').find(item => item.props.title.split('\n')[0].endsWith('/' + name)).findByType('input');
    assert.equal(box('app').props.disabled, true, 'the own workspace is always read');
    assert.equal(box('child').props.checked, true);
    // Unfold the siblings, then tick one.
    await act(async () => more()[0].props.onClick());
    assert.deepEqual(rows(), ['r', 'app', 'child', 'lib']);
    assert.equal(box('lib').props.checked, false);
    await act(async () => box('lib').props.onChange());
    assert.equal(f.calls.at(-1)[1], '/deeper-ptc-project ' + JSON.stringify({ op: 'access', include: ['/r/lib'], exclude: ['/r/app/child/deep'], noChildren: false, serverNotice: true }));
    // Deeper children open on request.
    const closed = view.root.findAll(item => item.props.className === 'dpt-access-twist' && item.props['aria-expanded'] === false);
    assert.equal(closed.length, 2, 'child and lib have nested workspaces');
    await act(async () => closed[0].props.onClick());
    assert.deepEqual(rows(), ['r', 'app', 'child', 'deep', 'lib']);
    assert.equal(box('deep').props.checked, false, 'an excluded nested workspace stays unticked');
    // Higher folders: the other top-level folder folds into its own row.
    await act(async () => view.root.find(item => item.props.className === 'dpt-access-raise').props.onClick());
    assert.equal(rows().includes('s'), false);
    await act(async () => more().find(item => /accessOthers/u.test(item.props.children)).props.onClick());
    assert.ok(rows().includes('s'), 'the other top-level folder shows once unfolded');
    const option = view.root.find(item => item.props.className === 'dpt-access-option').findByType('input');
    await act(async () => option.props.onChange());
    assert.match(f.calls.at(-1)[1], /"noChildren":true/u);
  });
});

test('the virtual DSH card shows its title and buttons, never a progress text', async () => {
  const status = { state: 'installing', package: 'C:/tmp/dsh-deeper-ptc-9.9.9.tgz', added: [{ name: 'extra' }] };
  const f = fixture({ snapshot: windows({ pluginLab: true }), outcome: { ok: true, value: { result: { kind: 'success', text: '[dpt:virtual] ' + JSON.stringify(status) } } } });
  await withPanel(f, { creative: { v: 1, on: true, subagent: false } }, async view => {
    const card = view.root.find(node => node.props.className === 'dpt-virtual');
    assert.equal(card.props['data-state'], 'installing', 'the status was read');
    const text = JSON.stringify(card.findAll(node => typeof node.type === 'string').flatMap(node => typeof node.props.children === 'string' ? [node.props.children] : []));
    assert.doesNotMatch(text, /virtualState_|virtualStep_|9\.9\.9|extra/u, 'no state badge, steps or package line');
    assert.ok(card.findAllByType('button').some(node => node.props.disabled === true), 'start waits while it is busy');
  });
});

// ---- The host's own Session panel -------------------------------------------------------------
const NATIVE_SECTION = 'conversation.session.panel.section#deeper-ptc';

// Mount one slot entry (the native section or the composer dock) for a conversation.
async function mount(f, entry, sessionId = 'deep', preset = 'deeper-ptc') {
  f.document.sessionId = sessionId;
  const injected = entry.slot.inject(sessionId);
  let view;
  await act(async () => { view = Renderer.create(React.createElement(entry.render, { ...injected, sessionId,
    useProjection: key => key === 'agentPreset' ? preset : undefined,
    useSessionStatus: select => select(new Map()), useSessions: select => select({}) })); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  return view;
}

test('the host session panel hosts the Deeper PTC controls, and the sidecar stands down', async () => {
  const f = fixture({ snapshot: windows() });
  const entry = f.slots.get(NATIVE_SECTION);
  assert.ok(entry, 'registered on conversation.session.panel.section');
  assert.equal(entry.slot.order, 5);
  assert.equal(entry.slot.label(), 'sideTitle');
  assert.equal(entry.slot.locale, 'deeper-ptc');
  const native = await mount(f, entry);
  try {
    assert.equal(native.root.findAll(node => node.props.className === 'dpt-native-panel').length, 1);
    assert.ok(native.root.findAll(node => node.props.className === 'dpt-panel').length > 0, 'the whole panel is drawn in the host section');
    assert.deepEqual(sections(native), ['environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'agentsTitle', 'jobsTitle', 'outputsTitle', 'toolsSection', 'interfaceSection']);
    // The same conversation's composer dock draws the capsule, but no second copy of the panel.
    const dock = await mount(f, f.dock);
    try {
      assert.equal(dock.root.findAll(node => node.props.className === 'dpt-sidecar').length, 0, 'no panel beside the conversation');
      const capsule = dock.root.find(node => node.type === 'button' && node.props.className === 'dpt-capsule');
      assert.equal(capsule.props['aria-expanded'], true, 'the capsule reports the host panel as open');
    } finally { await act(async () => dock.unmount()); }
  } finally { await act(async () => native.unmount()); }
});

test('the host panel drops the sections it already draws, and the sidecar returns when it closes', async () => {
  const f = fixture({ snapshot: windows(), sectionIds: ['environment', 'subagents', 'outputs'], activityIds: ['background-jobs'] });
  const native = await mount(f, f.slots.get(NATIVE_SECTION));
  try {
    assert.deepEqual(sections(native), ['environment', 'sleepSection', 'creativeSwitch', 'projectTab', 'boardTitle', 'toolsSection', 'interfaceSection'],
      'subagents, background jobs and output files stay in the host panel');
    assert.match(text(native), /sleepNeedsConfirmation/u, 'the sleep section says how it starts, compactly');
    assert.match(text(native), /"title":"sleepHintOff"/u, 'the long explanation stays as its tooltip');
  } finally { await act(async () => native.unmount()); }
  // Unmounted: the host has no section, so the docked panel is the way in again.
  const dock = await mount(f, f.dock);
  try { assert.ok(dock.root.findAll(node => node.props.className === 'dpt-sidecar').length > 0); }
  finally { await act(async () => dock.unmount()); }
});

test('a conversation in another mode draws nothing in the host panel', async () => {
  const f = fixture({ snapshot: windows() });
  const view = await mount(f, f.slots.get(NATIVE_SECTION), 'deep', 'ptc');
  try { assert.equal(view.toJSON(), null); } finally { await act(async () => view.unmount()); }
});

test('a section whose feature is off is named, not silently missing', async () => {
  const f = fixture({ snapshot: windows({ creativeMode: false }), sectionIds: ['subagents'] });
  const native = await mount(f, f.slots.get(NATIVE_SECTION));
  try {
    assert.match(JSON.stringify(native.toJSON()), /panelFeatureOff/u, 'the closed section says it is off in settings');
    assert.ok(sections(native).includes('creativeSwitch'), 'its title stays in place');
  } finally { await act(async () => native.unmount()); }
});

test('a fresh browser opens the panel in the right sidebar by default, while a saved beside choice wins', async () => {
  const fresh = fixture({ snapshot: windows(), storage: new Map(), seed: false });
  await withSettings(fresh, async settings => {
    const group = settings.root.findByProps({ role: 'radiogroup', 'aria-label': 'panelLocation' });
    const chosen = group.findAll(node => node.props.role === 'radio' && node.props['aria-checked']).map(node => node.props.children);
    assert.deepEqual(chosen, ['locationSidebar'], 'without a saved location the panel chooses the sidebar');
  });
  assert.deepEqual(plain(fresh.tabTypes.at(-1).guide.map(entry => entry.id)), ['deeper-ptc'], 'the sidebar page is offered in the new-tab guide');
  const saved = fixture({ snapshot: windows(), storage: new Map([['dsh-deeper-ptc:panel-location', 'beside']]), seed: false });
  await withSettings(saved, async settings => {
    const group = settings.root.findByProps({ role: 'radiogroup', 'aria-label': 'panelLocation' });
    assert.equal(group.findAll(node => node.props.role === 'radio' && node.props.children === 'locationBeside')[0].props['aria-checked'], true, 'an explicit choice is kept');
  });
});

test('the shared board section shows stats, filters tickets and expands their details', async () => {
  const board = { ok: true, workspace: 'D:\\repo', counts: { all: 2, open: 1, claimed: 1, done: 0 }, tickets: [
    { id: 'T1', title: '接续实现 X', background: '上半段已完成', ask: '完成 X', acceptance: '测试通过', status: 'open', rev: 1,
      author: { sessionId: 'other', title: '前一个对话' }, assignee: null, createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z',
      events: [{ at: '2026-12-17T00:00:00.000Z', type: 'created', by: { sessionId: 'other', title: '前一个对话' } }] },
    { id: 'T2', title: '修复 Y', background: '', ask: '修复 Y', acceptance: '', status: 'claimed', rev: 2,
      author: { sessionId: 'deep', title: '本对话' }, assignee: { sessionId: 'deep', title: '本对话' }, createdAt: '2026-12-17T00:01:00.000Z', updatedAt: '2026-12-17T00:02:00.000Z',
      events: [{ at: '2026-12-17T00:01:00.000Z', type: 'created', by: { sessionId: 'deep', title: '本对话' } },
        { at: '2026-12-17T00:02:00.000Z', type: 'claimed', by: { sessionId: 'deep', title: '本对话' }, text: '领取说明' }] },
  ] };
  const calls = [];
  const fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => board }; };
  const f = fixture({ snapshot: windows(), localeId: 'en', browser: { fetch } });
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  try {
  await withPanel(f, {}, async view => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    const boardView = () => view.root.findByProps({ 'aria-label': 'Shared board' });
    assert.equal(calls.length, 1, 'the section reads the workspace board once');
    assert.match(calls[0].url, /\/deeper-ptc\/board\?sessionId=deep$/u);
    const stats = boardView().findAllByProps({ className: 'dpt-board-stat-value' }).map(node => node.props.children);
    assert.deepEqual(stats, ['2', '1', '1', '0']);
    const filters = boardView().findAll(node => node.props.role === 'tab');
    assert.deepEqual(filters.map(node => node.props['aria-selected']), [true, false, false, false]);
    assert.deepEqual(filters.map(node => node.findByProps({ className: 'dpt-board-stat-label' }).props.children), ['All', 'Open', 'Claimed', 'Done']);
    assert.match(visibleText(boardView()), /接续实现 X/u);
    assert.match(visibleText(boardView()), /by 前一个对话/u);
    assert.match(visibleText(boardView()), /by this conversation/u, 'a ticket from this conversation says so');
    await act(async () => { boardView().findAll(node => node.props.role === 'tab')[1].props.onClick(); });
    assert.equal(boardView().findAllByProps({ className: 'dpt-board-item' }).length, 1);
    assert.match(visibleText(boardView()), /接续实现 X/u);
    assert.doesNotMatch(visibleText(boardView()), /修复 Y/u);
    await act(async () => { boardView().findAll(node => node.props.role === 'tab')[0].props.onClick(); });
    const heads = () => boardView().findAllByProps({ className: 'dpt-board-item-head' });
    assert.equal(heads().length, 2);
    assert.equal(heads()[0].props['aria-expanded'], false);
    await act(async () => { heads()[0].props.onClick(); });
    assert.equal(heads()[0].props['aria-expanded'], true);
    const opened = visibleText(boardView());
    assert.match(opened, /上半段已完成/u);
    assert.match(opened, /完成 X/u);
    assert.match(opened, /测试通过/u);
    assert.match(opened, /Timeline/u);
    assert.match(opened, /created/u);
    await act(async () => { heads()[1].props.onClick(); });
    assert.match(visibleText(boardView()), /领取说明/u, 'the claimed ticket shows its timeline note');
    assert.match(visibleText(boardView()), /Open/u);
    assert.match(visibleText(boardView()), /Claimed/u);
  });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(errors.filter(message => message.includes('unique "key" prop')), [], 'React must not warn about missing list keys');
});

test('panel sections collapse individually, remember state, and reset layout restores defaults', async () => {
  const storage = new Map();
  const f = fixture({ snapshot: windows(), storage });
  await withPanel(f, {}, async view => {
    const foldOf = key => view.root.find(node => node.props?.className === 'dpt-sortable' && node.props['data-key'] === key)
      .find(node => node.props?.className === 'dpt-fold-btn');
    const wrapperOf = key => view.root.find(node => node.props?.className === 'dpt-sortable' && node.props['data-key'] === key);
    const resetButtons = () => view.root.findAll(node => node.props?.className === 'dpt-panel-foot');
    assert.equal(resetButtons().length, 0, 'no reset link while order and fold state are default');
    assert.equal(foldOf('environment').props['aria-expanded'], true);
    await act(async () => { foldOf('environment').props.onClick(); });
    assert.equal(foldOf('environment').props['aria-expanded'], false);
    assert.equal(wrapperOf('environment').props['data-collapsed'], '');
    assert.deepEqual(JSON.parse(storage.get('dsh-deeper-ptc:panel-collapsed-sections')), ['environment']);
    assert.equal(resetButtons().length, 1, 'reset link appears once a section is collapsed');
    // Reorder a section as well, then reset layout to restore both order and expansion.
    const grip = wrapperOf('tools').find(node => node.props?.className === 'dpt-grip');
    await act(async () => { grip.props.onKeyDown({ key: 'ArrowUp', preventDefault() {} }); });
    assert.equal(sections(view)[7], 'toolsSection');
    await act(async () => { resetButtons()[0].findByType('button').props.onClick(); });
    assert.equal(foldOf('environment').props['aria-expanded'], true);
    assert.equal(wrapperOf('environment').props['data-collapsed'], undefined);
    assert.deepEqual(JSON.parse(storage.get('dsh-deeper-ptc:panel-collapsed-sections')), []);
    assert.equal(sections(view)[8], 'toolsSection', 'default order restored');
    assert.equal(resetButtons().length, 0, 'reset link hides again when back at default');
  });
});
