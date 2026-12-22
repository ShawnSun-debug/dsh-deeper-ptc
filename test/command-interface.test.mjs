import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND_BRIDGE_KIND, commandBridgeOf, createCommandBridge, registerPanelCommand } from '../lib/core/command-bridge.mjs';
import { showsInInterface, apply as applyBundledSkills } from '../lib/skill/bundled-skills.mjs';
import { buildModel, buildSectionMap, panelTexts } from '../lib/dsh-go/panel-model.mjs';

function bridgeRig({ shown = true, withCommands = true } = {}) {
  const registered = new Map();
  const listeners = new Set();
  let visible = shown;
  const ctx = {
    effect() {},
    logger: { warn() {} },
    ...withCommands ? { commands: { register(definition) {
      registered.set(definition.name, definition);
      return () => registered.delete(definition.name);
    } } } : {},
  };
  const bridge = createCommandBridge(ctx, {
    visible: () => visible,
    watch: listener => { listeners.add(listener); return () => listeners.delete(listener); },
  });
  const rig = { bridge, registered, ctx, set: next => { visible = next; for (const listener of listeners) listener(); } };
  rigs.push(rig);
  return rig;
}
const rigs = [];
test.afterEach(() => { for (const rig of rigs.splice(0)) rig.bridge.dispose(); });

test('the bridge keeps a command out of the host registry while the interface hides it', () => {
  const rig = bridgeRig({ shown: false });
  rig.bridge.register({ name: 'deeper-ptc-sleep', description: 'sleep', handler: () => ({ kind: 'success' }) });
  assert.equal(rig.registered.size, 0);
  rig.set(true);
  assert.equal(rig.registered.has('deeper-ptc-sleep'), true);
  rig.set(false);
  assert.equal(rig.registered.size, 0);
});

test('a hidden command still runs, with the invocation the host registry would pass', async () => {
  const rig = bridgeRig({ shown: false });
  const calls = [];
  rig.bridge.register({ name: 'deeper-ptc-sleep', description: 'sleep',
    handler: invocation => { calls.push(invocation); return { kind: 'success', text: 'ok' }; } });
  const result = await rig.bridge.dispatch('/deeper-ptc-sleep {"action":"on"}', { agent: { id: 'a1' } });
  assert.deepEqual(result, { kind: 'success', text: 'ok' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].rawInput, ' {"action":"on"}');
  assert.equal(calls[0].agent.id, 'a1');
  assert.equal(typeof calls[0].commandId, 'string');
  assert.deepEqual(calls[0].attachments, []);
});

test('an unknown line and a throwing handler both answer with an error result', async () => {
  const rig = bridgeRig({ shown: false });
  rig.bridge.register({ name: 'deeper-ptc-creative', description: 'creative',
    handler: () => { throw new Error('nope'); } });
  assert.equal((await rig.bridge.dispatch('/deeper-ptc-unknown x')).kind, 'error');
  const failed = await rig.bridge.dispatch('/deeper-ptc-creative', {});
  assert.equal(failed.kind, 'error');
  assert.equal(failed.text, 'nope');
  assert.equal((await rig.bridge.dispatch('not a command')).kind, 'error');
});

test('registerPanelCommand falls back to the host when no bridge is published', () => {
  const registered = new Map();
  const ctx = { get() { return undefined; },
    commands: { register(definition) { registered.set(definition.name, definition); return () => registered.delete(definition.name); } } };
  registerPanelCommand(ctx, { name: 'deeper-ptc-reset-tools', description: 'reset', handler: () => ({ kind: 'success' }) });
  assert.equal(registered.has('deeper-ptc-reset-tools'), true);
});

function skillsRig({ visible = () => false } = {}) {
  const definitions = [];
  let shown = visible();
  const listeners = new Set();
  const bridge = { kind: COMMAND_BRIDGE_KIND, visible: () => shown,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); } };
  const child = {
    skills: { register(definition) { definitions.push(definition); return () => {}; } },
    on: () => () => {},
    effect() {},
    get: name => name === 'deepPtcCommands' ? bridge : undefined,
  };
  const ctx = { inject: (deps, factory) => factory(child) };
  return { ctx, definitions, set: next => { shown = next; for (const listener of [...listeners]) listener(next); } };
}

test('bundled skills stay model-visible and leave the human catalogs while the switch hides them', () => {
  const accepted = skillsRig({ visible: () => false });
  applyBundledSkills(accepted.ctx);
  assert.ok(accepted.definitions.length > 0);
  for (const definition of accepted.definitions) {
    assert.equal(definition.invocation.modelInvocable, true);
    assert.equal(definition.invocation.userInvocable, false);
    assert.match(definition.name, /^deeper-ptc-/u);
  }
});

test('a settings change re-registers the bundled skills with the new visibility', () => {
  let visible = false;
  const rig = skillsRig({ visible: () => visible });
  applyBundledSkills(rig.ctx);
  const afterSwitchOn = rig.definitions.length;
  rig.set(true);
  assert.equal(rig.definitions.at(-1).invocation.userInvocable, true);
  assert.equal(rig.definitions.at(-1).invocation.modelInvocable, true);
  assert.equal(rig.definitions.length, afterSwitchOn * 2, 'a transition re-registers the same skills');
  rig.set(true);
  assert.equal(rig.definitions.length, afterSwitchOn * 2, 'the same visibility does not re-register');
  rig.set(false);
  assert.equal(rig.definitions.at(-1).invocation.userInvocable, false);
  assert.equal(rig.definitions.at(-1).invocation.modelInvocable, true);
});

test('showsInInterface prefers the bridge and ignores an unreadable host', () => {
  assert.equal(showsInInterface({ get: () => ({ kind: COMMAND_BRIDGE_KIND, visible: () => false }) }), false);
  assert.equal(showsInInterface({ get: () => ({ kind: COMMAND_BRIDGE_KIND, visible: () => true }) }), true);
  // A stand-in host answers every service name; an unmarked look-alike is not the bridge.
  assert.equal(showsInInterface({ get: () => ({ visible: () => false }) }), true);
  assert.equal(showsInInterface({ get: () => undefined }), true);
  assert.equal(showsInInterface({ get: () => { throw new Error('no services'); } }), true);
});

test('the bridge is found without the context lookup answering (apply-phase strict lookup)', async () => {
  const rig = bridgeRig({ shown: false });
  const hostRegistered = new Map();
  const host = { get: () => undefined, commands: { register(definition) {
    hostRegistered.set(definition.name, definition);
    return () => hostRegistered.delete(definition.name);
  } } };
  let calls = 0;
  registerPanelCommand(host, { name: 'deeper-ptc-sleep', description: 'sleep',
    handler: () => { calls += 1; return { kind: 'success' }; } });
  assert.equal(hostRegistered.size, 0, 'nothing reaches the host registry while hidden');
  assert.deepEqual(rig.bridge.definitions(), ['deeper-ptc-sleep']);
  assert.equal(commandBridgeOf(host), rig.bridge);
  assert.equal((await commandBridgeOf(host).dispatch('/deeper-ptc-sleep')).kind, 'success');
  assert.equal(calls, 1);
});

test('the process-wide slot is cleared when the bridge is disposed', () => {
  const rig = bridgeRig();
  assert.equal(commandBridgeOf({ get: () => undefined }), rig.bridge);
  rig.bridge.dispose();
  assert.equal(commandBridgeOf({ get: () => undefined }), undefined);
});

test('subscribe hears only visibility transitions, once each', () => {
  const rig = bridgeRig({ shown: true });
  const heard = [];
  const stop = rig.bridge.subscribe(shown => heard.push(shown));
  rig.bridge.register({ name: 'first-command', description: 'a', handler: () => ({ kind: 'success' }) });
  rig.bridge.register({ name: 'second-command', description: 'b', handler: () => ({ kind: 'success' }) });
  assert.deepEqual(heard, []);
  rig.set(false);
  assert.deepEqual(heard, [false]);
  rig.bridge.register({ name: 'third-command', description: 'c', handler: () => ({ kind: 'success' }) });
  assert.deepEqual(heard, [false], 'registering while hidden is not a transition');
  rig.set(true);
  assert.deepEqual(heard, [false, true]);
  stop();
  rig.set(false);
  assert.deepEqual(heard, [false, true]);
});

test('the DSH Go panel carries the interface switch and its copy in both languages', () => {
  for (const locale of ['zh', 'en']) {
    const texts = panelTexts(locale);
    for (const key of ['interfaceSection', 'interfaceOn', 'interfaceOff', 'interfaceHint', 'interfaceShow', 'interfaceHide']) {
      assert.equal(typeof texts[key], 'string', `${locale} ${key}`);
      assert.notEqual(texts[key], '');
    }
  }
  const model = buildModel({ sessionId: 's1', found: true, preset: 'deeper-ptc', interface: { shown: false } });
  assert.equal(model.interface.shown, false);
  const nodes = buildSectionMap(model).interfaceNodes;
  const rendered = JSON.stringify(nodes);
  assert.ok(rendered.includes(panelTexts('zh').interfaceShow), 'the action offers to show them again');
  assert.ok(rendered.includes('interfaceToggle'), 'the action is wired');
});

test('the panel command route reports visibility and dispatches hidden lines', async () => {
  const { Readable } = await import('node:stream');
  const { installPanelCommandRoutes, PANEL_COMMAND_PATH } = await import('../lib/core/panel-command-routes.mjs');
  const routes = new Map();
  const server = { register: route => { routes.set(route.path, route.handler); return () => {}; } };
  const ctx = { get: name => name === 'webServer' ? server : undefined, logger: { warn() {} } };
  const calls = [];
  const bridge = { visible: () => false,
    dispatch: async (line, { agent }) => { calls.push([line, agent.id]); return { kind: 'success', text: 'ok' }; } };
  const dispose = installPanelCommandRoutes(ctx, { bridge, agentOf: id => id === 's1' ? { id: 's1' } : undefined });
  assert.equal(typeof routes.get(PANEL_COMMAND_PATH), 'function');
  const handler = routes.get(PANEL_COMMAND_PATH);
  const invoke = (method, body) => new Promise(resolve => {
    const res = { status: 0, body: '',
      writeHead(status) { this.status = status; },
      end(chunk) { this.body += chunk ?? ''; resolve({ status: this.status, body: this.body ? JSON.parse(this.body) : undefined }); } };
    const req = method === 'GET' ? { method } : Object.assign(Readable.from([JSON.stringify(body)]), { method });
    handler(req, res);
  });
  assert.deepEqual(await invoke('GET'), { status: 200, body: { ok: true, visible: false } });
  assert.deepEqual(await invoke('POST', { sessionId: 's1', line: '/deeper-ptc-sleep {"action":"on"}' }),
    { status: 200, body: { ok: true, result: { kind: 'success', text: 'ok' } } });
  assert.deepEqual(calls, [['/deeper-ptc-sleep {"action":"on"}', 's1']]);
  assert.equal((await invoke('POST', { sessionId: '', line: '/deeper-ptc-sleep' })).status, 400);
  assert.equal((await invoke('POST', { sessionId: 's1', line: '' })).status, 400);
  assert.equal((await invoke('POST', { sessionId: 'unknown', line: '/deeper-ptc-sleep' })).status, 404);
  assert.equal((await invoke('PUT', {})).status, 405);
  assert.equal(calls.length, 1, 'rejected requests never reach the bridge');
  dispose();
});
