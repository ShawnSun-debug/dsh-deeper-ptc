// Offline integration check with the installed DSH pipeline and official web tools. The web
// service is a deterministic test double: no network, API credentials or model requests are used.
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const local = name => import(pathToFileURL(path.join(__dirname, '..', 'lib', name + '.mjs')));
const pluginOf = module => typeof module?.apply === 'function' ? module
  : (module?.default ?? module?.SessionDataService ?? module?.ToolsService ?? module);
const modules = process.env.PTC_RUNTIME_MODULES
  || path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules');
const sessionPackages = ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session'];

const createPackageLoader = modulesDir => {
  const from = createRequire(path.join(modulesDir, 'package.json'));
  const parentURL = pathToFileURL(path.join(modulesDir, '__compatibility__.mjs')).href;
  const load = name => import(pathToFileURL(from.resolve(name)));
  const hasPackage = name => {
    try { from.resolve(name + '/package.json'); return true; } catch {}
    try { from.resolve(name); return true; } catch {}
    return false;
  };
  const loadFirst = async (names, purpose) => {
    const tried = [];
    for (const name of names) {
      if (!hasPackage(name)) { tried.push(name + ' (not installed)'); continue; }
      try { return { name, module: await load(name) }; } catch (error) { tried.push(name + ': ' + error.message); }
    }
    throw new Error('compatibility check cannot load ' + purpose + '; tried: ' + tried.join('; '));
  };
  const loadSession = () => loadFirst(sessionPackages, 'session service');
  return { from, parentURL, load, hasPackage, loadFirst, loadSession };
};

const main = async () => {
  const loader = createPackageLoader(modules);
  registerHooks({ resolve(specifier, context, next) {
    return specifier.startsWith('@deepseek-ai/') ? next(specifier, { ...context, parentURL: loader.parentURL }) : next(specifier, context);
  } });
  const { from, load, hasPackage, loadFirst } = loader;
  const installedScope = () => {
    try {
      const toolsDir = path.dirname(from.resolve('@deepseek-ai/dsh-tools/package.json'));
      return readdirSync(path.dirname(toolsDir)).map(name => '@deepseek-ai/' + name);
    } catch { return []; }
  };
  const packageSource = name => {
    try { return readFileSync(from.resolve(name), 'utf8'); } catch { return ''; }
  };
  const loadDiscovered = async (preferred, matches, purpose) => {
    if (hasPackage(preferred)) {
      try { return { name: preferred, module: await load(preferred) }; } catch (error) {
        throw new Error('compatibility check cannot load ' + purpose + ' from ' + preferred + ': ' + error.message);
      }
    }
    for (const name of installedScope()) {
      if (!hasPackage(name) || !name.includes(matches.token)) continue;
      if (!matches.match(name, packageSource(name))) continue;
      try { return { name, module: await load(name) }; } catch { /* try the next installed match */ }
    }
    throw new Error('compatibility check cannot find ' + purpose + ' among the installed @deepseek-ai packages');
  };
  const { Context, Service } = await load('@deepseek-ai/cordis');
  const { default: Prompt } = await load('@deepseek-ai/dsh-system-prompt');
  const { ToolsService, defineTool } = await load('@deepseek-ai/dsh-tools');
  const { module: sessionModule } = await loader.loadSession();
  const { Session } = sessionModule;
  const { HarnessError } = await load('@deepseek-ai/dsh-llm');
  const { listTools, getTool } = await local('tools/tool-service');
  const { toolSchema } = await local('tools/tool-catalog');
  const root = new Context();
  const fibers = [];
  const mount = async (plugin, config) => { const fiber = root.plugin(plugin, config); fibers.push(fiber); await fiber; };
  let available = false;
  let officialCalls = 0;
  let extensionCalls = 0;
  class Web extends Service {
    constructor(ctx) { super(ctx, 'web'); }
    searchReady() { return available; }
    fetchReady() { return available; }
    async fetch({ url }) {
      officialCalls++;
      return { url, statusCode: 200, body: { kind: 'text', content: 'official fallback content' }, truncated: false };
    }
  }
  // 0.3.0: SystemPrompt and ToolsService wait for sessionProjections, which waits for sessionData.
  const sessionData = await loadFirst(['@deepseek-ai/dsh-session-data-persisted', '@deepseek-ai/dsh-session-data'], 'session data service');
  await mount(pluginOf(sessionData.module));
  await mount(pluginOf(await load('@deepseek-ai/dsh-session-projection')));
  await mount(Prompt, {});
  await mount(Web);
  await mount(ToolsService, {});
  const { applyOfficial: loadWithRollback } = await local('core/host');
  const rollback = await loadWithRollback(root, pathToFileURL(path.join(__dirname, 'fixtures', 'partial-apply-plugin.mjs')).href, { fail: false }, child => child, { fail: true });
  assert.equal(listTools(root.tools).filter(def => def.name === 'partial_apply_probe').length, 1, 'fallback must dispose partial registrations');
  await rollback.dispose();
  assert.equal(getTool(root.tools, 'partial_apply_probe'), undefined);

  await mount(pluginOf(await load('@deepseek-ai/dsh-commands')));
  const { applyOfficial } = await local('core/host');
  await applyOfficial(root, pathToFileURL(path.join(__dirname, 'fixtures', 'class-tool-provider.mjs')).href, undefined, child => child);
  const native = await loadDiscovered('@deepseek-ai/dsh-tool-registry-native',
    { token: 'native', match: (name, source) => /tool-(?:registry|executor)-native$/u.test(name) && source.includes('apply') },
    'native tool registry');
  await mount(pluginOf(native.module));
  // An official tool the profile composes outside the PTC preset, loaded by the real loader.
  const { default: Loader, Group } = await load('@deepseek-ai/cordis-plugin-loader');
  await mount(Loader, { baseUrl: pathToFileURL(path.join(__dirname, '..', 'cordis.patch.yml')).href });
  root.loader.builtins.group = Group;
  root.loader.internal = undefined;
  const agentList = new Map();
  class TestAgents extends Service {
    constructor(ctx) { super(ctx, 'agents'); }
    list() { return [...agentList.values()]; }
    get(id) { return agentList.get(id); }
  }
  await mount(TestAgents);
  await mount(pluginOf(await load('@deepseek-ai/dsh-tool-web')));
  const createSession = async id => Session.fromData(await root.get('sessionData').create(id, { cwd: process.cwd() }), { mode: 'create' });
  const agent = { id: 'compatibility-test', ctx: root, session: await createSession('compatibility-test'), model: { current: () => ({ provider: 'test' }) } };
  const other = { id: 'other-test', ctx: root, session: await createSession('other-test'), model: { current: () => ({ provider: 'test' }) } };
  agentList.set(agent.id, agent);
  agentList.set(other.id, other);
  const controller = new AbortController();
  const newToolsApi = typeof root.tools.registered === 'function' && typeof root.tools.visible === 'function';
  const hasTool = (name, scope = agent) => listTools(root.tools, scope).some(def => def.name === name);
  if (typeof root.emit === 'function') {
    root.emit('agent/created', { agent });
    root.emit('agent/created', { agent: other });
  }
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(hasTool('class_official_probe'), 'class-style official tools retain declaration provenance');
  let step;
  const admission = async () => {
    if (typeof root.tools.resolve === 'function') return root.tools.resolve({ agent, modelSelection: { provider: 'test' }, signal: controller.signal });
    return undefined;
  };
  step = await admission();
  const visibleWeb = () => newToolsApi
    ? hasTool('web_fetch')
    : step !== undefined ? root.tools.get('web_fetch', agent, step) !== undefined : getTool(root.tools, 'web_fetch', agent) !== undefined;
  assert.equal(visibleWeb(), false, newToolsApi ? 'official readiness must keep web_fetch out of an unavailable route' : 'official when() must remain effective');
  available = true;
  if (newToolsApi) {
    if (typeof root.emit === 'function') root.emit('web/providers-changed');
    for (let i = 0; i < 100 && !visibleWeb(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(visibleWeb(), 'the official web tool appears when its provider is ready');
  } else {
    step?.dispose?.();
    step = await admission();
    for (let i = 0; i < 100 && !visibleWeb(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(visibleWeb(), 'the official web tool appears when its provider is ready');
  }
  const extension = defineTool({ name: 'extension_fetch', description: 'Test-only replacement fetch provider',
    parameters: { target: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute() { extensionCalls++; throw new HarnessError('test worker unavailable', 'WORKER_UNAVAILABLE'); } });
  extension.deepPtc = { provider: 'test-extension' };
  const removeExtension = root.tools.register(extension);
  const schemasOf = scope => JSON.parse(JSON.stringify(listTools(root.tools, scope).map(def => toolSchema(def))));
  const before = schemasOf(agent);
  const observer = root.plugin(await local('tools/tool-compatibility'), { preferences: [{ preferred: 'extension_fetch', fallback: ['web_fetch'] }], officialModules: [{ name: '@deepseek-ai/dsh-tool-web' }] });
  await observer;
  for (let i = 0; i < 100 && !hasTool('deep_ptc_tools'); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(hasTool('deep_ptc_tools'), 'directory mounted');
  assert.deepEqual(schemasOf(agent).filter(row => row.name !== 'deep_ptc_tools'), before, 'task schemas must stay unchanged');
  let serial = 0;
  const run = async (name, args) => {
    const input = {
      calls: [{ id: `compat-${++serial}`, name, arguments: JSON.stringify(args) }], agent,
      signal: controller.signal,
    };
    if (step !== undefined) input.toolSet = step;
    return (await root.tools.execute(input)).results[0].result;
  };
  const context = async scope => {
    const input = { scope, ...(scope === agent && step !== undefined ? { toolSet: step } : {}) };
    const assembly = await root.systemPrompt.assemble(input);
    return assembly.contexts?.find(row => row.name === 'deeper-ptc:tool-recovery')?.text ?? '';
  };
  const rootOfficial = await run('deep_ptc_tools', { action: 'search', query: 'web' });
  assert.equal(rootOfficial.value.layer, 'official', 'a root official tool is not presented as an extension');
  assert.ok(['web_fetch', 'web_search'].includes(rootOfficial.value.results[0].name), 'official web tools are discovered');
  const directory = await run('deep_ptc_tools', { action: 'search', query: 'fetch' });
  assert.equal(directory.value.layer, 'external');
  // Wrong arguments fail schema validation inside the tool call and say nothing about the provider.
  for (let i = 0; i < 4; i++) assert.equal((await run('extension_fetch', {})).isError, true);
  assert.equal(extensionCalls, 0, 'schema validation rejects before the body runs');
  assert.doesNotMatch(await context(agent), /Quarantined/, 'invalid arguments must not quarantine a working provider');
  // The test provider's error reports a missing worker, so it is quarantined at the first failure.
  const failed = await run('extension_fetch', { target: 'https://example.test/' });
  assert.equal(failed.isError, true);
  assert.match(await context(agent), /Quarantined/);
  const restoredData = await root.get('sessionData').create(agent.session.id + '-restored', { cwd: process.cwd() }, { seed: agent.session.snapshotEvents(), inheritedEventCount: 0 });
  const restoredSession = Session.fromData(restoredData, { mode: 'restore' });
  const restoredAgent = { ...agent, session: restoredSession };
  const restoredResult = (await root.tools.execute({ calls: [{ id: 'restored-call', name: 'extension_fetch', arguments: JSON.stringify({ target: 'https://example.test/' }) }], agent: restoredAgent, signal: controller.signal, ...(step !== undefined ? { toolSet: step } : {}) })).results[0].result;
  assert.equal(restoredResult.isError, true);
  assert.equal(extensionCalls, 1, 'quarantine survives restoring the same conversation');
  assert.equal(officialCalls, 0, 'observer must never silently replay a failed call');
  assert.doesNotMatch(await context(other), /Quarantined/);
  // Simulate the model's next schema-aware choice. The official body and renderer stay official.
  const recovered = await run('web_fetch', { url: 'https://example.test/' });
  assert.equal(recovered.isError, false);
  assert.equal(recovered.value.body.content, 'official fallback content');
  assert.equal(officialCalls, 1);
  assert.equal(extensionCalls, 1);
  const retry = await run('extension_fetch', { target: 'https://example.test/' });
  assert.equal(retry.isError, true);
  assert.equal(extensionCalls, 1, 'failed tools must not execute again');
  const reset = await root.commands.execute(agent, '/deeper-ptc-reset-tools', [], controller.signal);
  assert.equal(reset.result.kind, 'success');
  assert.doesNotMatch(await context(agent), /Quarantined/);
  const releaseGuard = root.tools.guard(exec => exec.name === 'extension_fetch' ? 'test guard denial without a code' : undefined);
  const denied = await run('extension_fetch', { target: 'https://example.test/' });
  assert.equal(denied.isError, true);
  assert.equal(extensionCalls, 1, 'a guard-denied body must never start');
  assert.doesNotMatch(await context(agent), /Quarantined/);
  releaseGuard();
  let skillBodiesRead = 0;
  class TestSkills extends Service {
    constructor(ctx) { super(ctx, 'skills'); }
    async list() { return [{ name: 'build-helper', description: 'Build and test a project', invocation: { modelInvocable: true, userInvocable: true } }, { name: 'hidden-build', description: 'Build hidden', invocation: { modelInvocable: false, userInvocable: true } }]; }
    async get() { skillBodiesRead++; throw new Error('Discovery must not read skill bodies'); }
  }
  await mount(TestSkills);
  const { markOfficialTool } = await local('tools/tool-policy');
  const removeSkill = root.tools.register(markOfficialTool(defineTool({ name: 'skill', description: 'Test official skill loader',
    parameters: { name: { type: 'string', required: true } }, output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: () => 'skill instructions' }), '@deepseek-ai/dsh-tool-skill'));
  const skillDirectory = getTool(root.tools, 'deep_ptc_tools', agent);
  const skillDiscovery = await skillDirectory.execute({ action: 'skills', query: 'build' }, { agent, ...(step !== undefined ? { toolSet: step } : {}), signal: controller.signal });
  assert.equal(skillDiscovery.results[0].name, 'build-helper');
  assert.equal(skillDiscovery.total, 1, 'user-only skills must not leak into model discovery');
  assert.equal(skillDiscovery.loadWith, 'skill');
  assert.equal(skillBodiesRead, 0);
  removeSkill();
  const extraRemovers = [];
  for (let i = 0; i < 40; i++) extraRemovers.push(root.tools.register(defineTool({ name: `catalog_probe_${i}`, description: 'Repository helper ' + 'documentation '.repeat(40), parameters: { path: { type: 'string', required: true } }, output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] }, execute: () => 'unused' })));
  // Exercise the actual official PTC SDK renderer without making a model/API request.
  class TestPtcRuntime extends Service { constructor(ctx) { super(ctx, 'ptcRuntime'); this.language = 'typescript'; this.programFormat = 'function-body'; } }
  await mount(TestPtcRuntime);
  const { createScope } = await load('@deepseek-ai/dsh-scope');
  const ptcAgent = { id: 'ptc-catalog', session: await createSession('ptc-catalog'), model: { current: () => ({ provider: 'test' }) } };
  const scoped = createScope(root, ptcAgent); ptcAgent.ctx = scoped.ctx;
  const ptc = await loadDiscovered('@deepseek-ai/dsh-tool-registry-ptc',
    { token: 'ptc', match: (name, source) => name.includes('tool-') && source.includes('renderToolsSdk') },
    'PTC tool registry');
  assert.equal(typeof ptc.module.renderToolsSdk, 'function', ptc.name + ' must export renderToolsSdk');
  const ptcFiber = scoped.ctx.plugin(pluginOf(ptc.module), {});
  await ptcFiber;
  const { renderToolsSdk } = ptc.module;
  const fullSdk = renderToolsSdk(listTools(root.tools, ptcAgent).map(toolSchema));
  const ptcRunCode = getTool(root.tools, 'run_code', ptcAgent);
  const ptcToolStep = ptcRunCode === undefined ? undefined : { agent: ptcAgent, declarations: [ptcRunCode] };
  const compactAssembly = await root.systemPrompt.assemble({ scope: ptcAgent, ...(ptcToolStep !== undefined ? { toolStep: ptcToolStep } : {}) });
  const compactSdk = compactAssembly.sections.find(section => section.name === 'tools:sdk')?.text ?? '';
  assert.ok(compactSdk.length < fullSdk.length, 'actual PTC prompt must get smaller');
  assert.ok(!/\bextension_fetch\b/u.test(compactSdk), 'unselected extension schema omitted');
  const directoryDefinition = getTool(root.tools, 'deep_ptc_tools', ptcAgent);
  const loaded = await directoryDefinition.execute({ action: 'load', names: ['extension_fetch'] }, { agent: ptcAgent, ...(ptcToolStep !== undefined ? { toolSet: ptcToolStep } : {}), signal: controller.signal });
  assert.equal(loaded.loaded[0].name, 'extension_fetch');
  const expanded = await root.systemPrompt.assemble({ scope: ptcAgent, ...(ptcToolStep !== undefined ? { toolStep: ptcToolStep } : {}) });
  assert.ok(expanded.sections.find(section => section.name === 'tools:sdk')?.text.includes('extension_fetch'));
  const removeCustom = root.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const value = await next();
    return { ...value, sections: value.sections.map(section => section.name === 'tools:sdk' ? { ...section, text: section.text + '\nCUSTOM_PROVIDER_SDK' } : section) };
  });
  const customized = await root.systemPrompt.assemble({ scope: ptcAgent, ...(ptcToolStep !== undefined ? { toolStep: ptcToolStep } : {}) });
  assert.ok(customized.sections.find(section => section.name === 'tools:sdk')?.text.includes('CUSTOM_PROVIDER_SDK'), 'provider-owned sections must survive');
  assert.ok(customized.sections.find(section => section.name === 'tools:sdk')?.text.includes('catalog_probe_39'), 'do not rewrite customized SDK contents');
  removeCustom();
  console.log(`Actual PTC SDK: ${fullSdk.length} -> ${compactSdk.length} chars before selecting a test extension; selected schema restored.`);
  await ptcFiber.dispose(); await scoped.dispose();
  for (const remove of extraRemovers) remove();
  removeExtension();
  await observer.dispose();
  assert.equal((await root.systemPrompt.assemble({ scope: agent })).contexts.some(row => row.name === 'deeper-ptc:tool-recovery'), false);
  console.log('Actual DSH pipeline: provider failure -> scoped recovery guidance -> official web_fetch: passed');
  console.log('Persistent quarantine, user reset, official conditions, schemas, policy denial, session isolation, no replay and disposal: passed');
  for (const fiber of fibers.reverse()) await fiber.dispose();
};

if (require.main === module) {
  main().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

module.exports = { sessionPackages, createPackageLoader };
