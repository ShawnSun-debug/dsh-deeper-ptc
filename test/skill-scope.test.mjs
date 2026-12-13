import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { FEATURES, featureTree } from '../lib/core/features.mjs';
import { bindFeatureVisibility, featureSkills, hiddenSkills, managedSkill, visibilityRuntime } from '../lib/skill/feature-skills.mjs';
import { apply as applyBundledSkills } from '../lib/skill/bundled-skills.mjs';
import { lookupOf, usable } from '../lib/skill/skill-scope.mjs';
import { catalogMessageOf } from '../lib/skill/skill-catalog.mjs';
import { installSkillManager } from '../lib/skill/skill-manager.mjs';
import { PLUGIN_SKILLS } from '../lib/skill/plugin-skills.mjs';
import { builtinSkills, installSkillRoutes, SKILL_ROUTE_PREFIX } from '../lib/skill/skill-routes.mjs';
import { createSkillStore } from '../lib/skill/skill-store.mjs';

afterEach(() => { visibilityRuntime.features = undefined; });

const temporary = () => mkdtempSync(join(tmpdir(), 'dpt-skill-scope-'));
const featuresWith = (...off) => featureTree(name => !off.includes(name));

function loaderContext(config = {}) {
  const entry = { options: { id: 'deeper-ptc-settings', name: 'dsh-deeper-ptc', config } };
  return { entry, ctx: { get: name => name === 'loader' ? { entries: () => [entry] } : undefined } };
}

function helpers() {
  return {
    isModelInvocable: skill => skill.modelInvocable !== false,
    isUserInvocable: skill => skill.userInvocable !== false,
    isSkillName: name => typeof name === 'string' && /^[a-z0-9][a-z0-9._-]*$/u.test(name),
    renderSkillContent: skill => '<skill_content name="' + skill.name + '">\n' + skill.content + '\n</skill_content>',
  };
}

function skillRow(name) {
  return { name, description: name + ' description', provider: 'runtime', source: 'runtime',
    modelInvocable: true, userInvocable: true, content: '# ' + name };
}

function managerHost({ config = {}, skills = [], store }) {
  const registered = new Map();
  const handlers = new Map();
  const ctx = {
    logger: { warn() {} },
    effect(register) { const dispose = register(); return () => { dispose?.(); }; },
    tools: {
      register(definition) { registered.set(definition.name, definition); return () => registered.delete(definition.name); },
      get(name) { return registered.get(name); },
    },
    on(name, handler) { handlers.set(name, handler); return () => handlers.delete(name); },
    skills: {
      async list() { return skills; },
      async get(name) { const row = skills.find(skill => skill.name === name); return row === undefined ? undefined : { ...row }; },
      async snapshot() { return { skills, complete: true }; },
    },
    workingDirectory: { ensure: async () => '/work' },
    get(name) {
      if (name === 'loader') return { entries: () => [{ options: { id: 'deeper-ptc-settings', name: 'dsh-deeper-ptc', config } }] };
      if (name === 'agentPresets') return { presetForSession: () => 'deeper-ptc' };
      return undefined;
    },
  };
  installSkillManager(ctx, helpers(), { store });
  const events = [];
  const surface = { nodes: [] };
  const session = { get seq() { return events.length; }, eventAt: index => events[index], surface };
  const show = message => { events.push({ type: 'user/message', data: message }); surface.nodes.push(events.length - 1); };
  const agent = { session };
  const preStep = async (claimed = []) => {
    for (const message of claimed) show(message);
    const decision = await handlers.get('agent/pre-step')({ agent, messages: claimed, signal: undefined },
      async () => ({ kind: 'continue', messages: claimed }));
    for (const message of decision?.messages ?? []) if (!claimed.includes(message)) show(message);
    return decision;
  };
  return { ctx, registered, agent, preStep };
}

function call(slot, method, path, body) {
  return new Promise((resolve, reject) => {
    const response = { statusCode: 0, headers: {}, body: '',
      writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
      end(chunk) { this.body = String(chunk ?? ''); resolve(this); },
      destroy() { reject(new Error('response destroyed')); } };
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    request.method = method;
    request.url = path;
    request.headers = {};
    slot.handler(request, response);
  });
}

test('every managed skill is registered here and maps to a real feature', () => {
  const known = new Set(builtinSkills().map(row => row.name));
  for (const [name, feature] of Object.entries(featureSkills)) {
    assert.ok(name.startsWith('deeper-ptc-'), name + ' uses this build\'s prefix');
    assert.ok(FEATURES.includes(feature), name + ' names a real feature');
    assert.ok(known.has(name), name + ' is a bundled skill');
  }
  assert.ok(!('deeper-ptc-group' in featureSkills), 'Deep Group is gone');
  for (const name of ['deeper-ptc-question-cards', 'deeper-ptc-task-cards', 'deeper-ptc-sleep']) {
    assert.ok(known.has(name), name + ' document is registered');
  }
  assert.ok(!('deeper-ptc-clean-code' in featureSkills), 'clean-code is independently managed');
  assert.ok(!('deeper-ptc-code-video-3d' in featureSkills), 'code-video-3d is independently managed');
});

test('every bundled skill has a non-empty document', () => {
  const directory = new URL('../lib/skill/bundled-skills/', import.meta.url);
  for (const [id] of PLUGIN_SKILLS) {
    const body = readFileSync(fileURLToPath(new URL(id + '.md', directory)), 'utf8');
    assert.match(body, /^# \S/u, id + ' starts with a heading');
  }
});

test('the bundled provider registers each document under the plugin prefix', () => {
  const rows = [];
  applyBundledSkills({ inject: (_services, run) => run({ skills: { register: row => rows.push(row) } }) });
  assert.equal(rows.length, PLUGIN_SKILLS.length);
  for (const row of rows) {
    assert.match(row.name, /^deeper-ptc-\S+$/u);
    assert.match(row.content, /^# \S/u);
    assert.equal(row.source, 'runtime');
    assert.equal(row.resourceBase.kind, 'directory');
  }
});

test('a feature owns its skills and a standalone skill stays outside the mapping', () => {
  const allOn = featuresWith();
  assert.equal(managedSkill('deeper-ptc-clean-code', allOn), undefined);
  assert.deepEqual(managedSkill('deeper-ptc-cards', allOn), { feature: 'conversationCards', locked: true, hidden: false });
  assert.deepEqual(managedSkill('deeper-ptc-task-cards', featuresWith('taskSystem')),
    { feature: 'taskSystem', locked: true, hidden: true });
  assert.equal(managedSkill('deeper-ptc-cards', featuresWith('questionCards')).hidden, false,
    'a sibling feature stays on');
  assert.equal(managedSkill('deeper-ptc-task-cards', featuresWith('questionCards')).hidden, true,
    'a parent switch turns the child off');
  const noFeatures = undefined;
  assert.equal(managedSkill('deeper-ptc-cards', noFeatures), undefined, 'unbound features leave every skill manageable');
});

test('hidden preferences combine the user list with feature visibility', () => {
  const taskOff = featuresWith('taskSystem');
  assert.deepEqual(new Set(hiddenSkills(['user-note', 'deeper-ptc-task-cards', 'deeper-ptc-cards'], taskOff)),
    new Set(['user-note', 'deeper-ptc-task-cards', 'deeper-ptc-sleep']), 'a child feature follows its parent');
  assert.deepEqual(hiddenSkills(['user-note', 'deeper-ptc-task-cards'], featuresWith()), ['user-note'],
    'a locked skill leaves the hidden list when its feature is on');
  assert.deepEqual(hiddenSkills(['user-note'], undefined), ['user-note'], 'without features only the user list applies');
});

test('visibility follows the live profile switches without a second binding site', () => {
  const { entry, ctx } = loaderContext({ taskSystem: false });
  const features = bindFeatureVisibility(ctx);
  assert.ok(features, 'the profile entry was found');
  assert.equal(features.effective('taskSystem'), false);
  assert.equal(managedSkill('deeper-ptc-task-cards').hidden, true);

  entry.options.config.taskSystem = true;
  assert.equal(features.effective('taskSystem'), true, 'the loader config is read live');
  assert.equal(managedSkill('deeper-ptc-task-cards').hidden, false);

  entry.fiber = { effectiveConfig: { taskSystem: { get: () => false }, conversationCards: { get: () => true } } };
  assert.equal(features.effective('taskSystem'), false, 'a volatile config reference is read through get()');
  assert.equal(features.effective('conversationCards'), true);
  assert.equal(bindFeatureVisibility({ get: () => undefined }), undefined, 'other hosts keep skills independent');
});

test('lookupOf reads the checkout and the selected execution host', async () => {
  const signal = new AbortController().signal;
  const agent = { session: { id: 's' } };
  const local = { workingDirectory: { ensure: async (owner, token) => { assert.equal(owner, agent); assert.equal(token, signal); return '/repo'; } } };
  assert.deepEqual(await lookupOf(local, agent, signal), { cwd: '/repo', signal, scope: agent });

  const remote = { workingDirectory: {
    host: session => session === agent.session ? { id: 'ssh-1', cwd: '/srv/app' } : undefined,
    ensure: async () => { throw new Error('the remote host wins'); } } };
  assert.deepEqual(await lookupOf(remote, agent, signal), { cwd: '/srv/app', host: 'ssh-1', signal, scope: agent });
  assert.deepEqual(await lookupOf({}, undefined, signal), { cwd: undefined, signal, scope: undefined });
});

test('usable keeps url and opaque resources and filters a directory from another host', () => {
  const restrictive = { get: name => name === 'toolExecHosts' ? { allowHostSwitch: false } : undefined };
  const lookup = { host: 'ssh-1' };
  assert.equal(usable(restrictive, lookup, { resourceBase: { kind: 'directory', path: '/a' } }), false);
  assert.equal(usable(restrictive, lookup, { resourceBase: { kind: 'directory', path: '/a', host: 'ssh-1' } }), true);
  assert.equal(usable(restrictive, lookup, { resourceBase: { kind: 'url', url: 'https://example.test/skill' } }), true);
  assert.equal(usable(restrictive, lookup, { resourceBase: { kind: 'opaque', description: 'managed' } }), false,
    'an opaque base does not prove which host holds it');
  assert.equal(usable(restrictive, lookup, {}), true);
  assert.equal(usable({ get: () => ({ allowHostSwitch: true }) }, lookup, { resourceBase: { kind: 'directory', host: 'other' } }), true);
  assert.equal(usable({}, {}, {}), true, 'a local lookup is always usable');
});

test('the store derives feature-hidden skills and refuses to overwrite them', () => {
  const store = createSkillStore({ directory: temporary() });
  const { entry, ctx } = loaderContext({ taskSystem: false });
  bindFeatureVisibility(ctx);

  assert.ok(store.hidden().includes('deeper-ptc-task-cards'));
  assert.throws(() => store.setHidden('deeper-ptc-task-cards', true), /managed by taskSystem/u);
  store.setHidden('deeper-ptc-clean-code', true);
  assert.ok(store.hidden().includes('deeper-ptc-clean-code'));

  entry.options.config.taskSystem = true;
  assert.equal(store.hidden().includes('deeper-ptc-task-cards'), false, 'the switch releases the skill');
  assert.equal(store.hidden().includes('deeper-ptc-clean-code'), true, 'the independent choice stays');
});

test('the settings route marks feature-managed skills and refuses their switch', async () => {
  const store = createSkillStore({ directory: temporary() });
  const entry = { options: { id: 'deeper-ptc-settings', name: 'dsh-deeper-ptc', config: { taskSystem: false } } };
  let slot;
  const ctx = { get(name) {
    if (name === 'webServer') return { register(options) { slot = options; return () => {}; } };
    if (name === 'loader') return { entries: () => [entry] };
    if (name === 'agents') return { list: () => [] };
    if (name === 'skills') return { list: async () => [] };
    return undefined;
  } };
  installSkillRoutes(ctx, { store });

  const listed = JSON.parse((await call(slot, 'GET', SKILL_ROUTE_PREFIX + '/list')).body);
  const managed = listed.skills.find(row => row.name === 'deeper-ptc-task-cards');
  assert.deepEqual({ feature: managed.feature, locked: managed.locked, hidden: managed.hidden },
    { feature: 'taskSystem', locked: true, hidden: true });
  const independent = listed.skills.find(row => row.name === 'deeper-ptc-clean-code');
  assert.equal(independent.locked, undefined);
  assert.equal(independent.hidden, false);

  const refused = await call(slot, 'POST', SKILL_ROUTE_PREFIX + '/set', { name: 'deeper-ptc-task-cards', hidden: true });
  assert.equal(refused.statusCode, 409);
  assert.equal(JSON.parse(refused.body).error, 'feature-managed');

  const saved = await call(slot, 'POST', SKILL_ROUTE_PREFIX + '/set', { name: 'deeper-ptc-clean-code', hidden: true });
  assert.equal(saved.statusCode, 200);
  const savedHidden = JSON.parse(saved.body).hidden;
  assert.ok(savedHidden.includes('deeper-ptc-clean-code'));
  assert.ok(savedHidden.includes('deeper-ptc-task-cards'), 'the feature-hidden list is part of the response');
  assert.ok(!savedHidden.includes('deeper-ptc-cards'));
});

test('the catalog drops a feature-off skill and lists it again when the switch returns', async () => {
  const store = createSkillStore({ directory: temporary() });
  const skills = [skillRow('deeper-ptc-task-cards'), skillRow('deeper-ptc-clean-code')];
  const host = managerHost({ config: { taskSystem: false }, skills, store });

  const first = await host.preStep();
  const catalog = catalogMessageOf(first.messages);
  assert.ok(catalog, 'a catalog is published');
  assert.doesNotMatch(catalog.message.content[0].text, /deeper-ptc-task-cards/u);
  assert.match(catalog.message.content[0].text, /deeper-ptc-clean-code/u);
  const tool = host.registered.get('skill');
  await assert.rejects(tool.execute({ name: 'deeper-ptc-task-cards' }, { agent: host.agent }), /hidden by the Deeper PTC skill settings/u);
  assert.equal((await tool.execute({ name: 'deeper-ptc-clean-code' }, { agent: host.agent })).name, 'deeper-ptc-clean-code');

  host.ctx.get('loader').entries()[0].options.config.taskSystem = true;
  const second = await host.preStep();
  const update = catalogMessageOf(second.messages);
  assert.ok(update, 'the changed catalog is published');
  assert.match(update.message.content[0].text, /deeper-ptc-task-cards/u);
  assert.equal((await tool.execute({ name: 'deeper-ptc-task-cards' }, { agent: host.agent })).name, 'deeper-ptc-task-cards');
});
