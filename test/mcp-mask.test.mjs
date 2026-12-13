import test from 'node:test';
import assert from 'node:assert/strict';
import { createMcpMask, maskedName, mcpMaskMode, parseMcpName, publishMcpMaskMode, structureSchema, trimDescription } from '../lib/tools/mcp-mask.mjs';
import { createCompatibilityState, installToolCompatibility } from '../lib/tools/tool-policy.mjs';

// Real MCP tool definitions as the host publishes them (description and input schema verbatim). A
// server's own words are the cost this module removes, so a made-up fixture would measure nothing.
const analyzeFunction = {
  name: 'mcp__rea__analyze_function',
  description: 'Inspect one native function by symbol or provider-returned address. Default summary returns identity, pseudocode size, facet counts and value-flow availability while retaining the complete dossier. Read selected facts with inspect_analysis_view using normalized_result.parent_evidence_id; detail complete returns everything inline. Facets include pseudocode, assembly, body ranges, comments, calls, references, strings/names, CFG and native API observations. Extents reflect provider analysis; limitations report unknown ranges and possible Ghidra terminal-call truncation.',
  parameters: { type: 'object', additionalProperties: false, required: ['procedure'], properties: {
    procedure: { type: 'string', minLength: 1, description: 'Symbol or provider-returned address.' },
    detail: { type: 'string', enum: ['complete', 'summary'], description: 'summary (default) returns a compact dossier and retains the complete analyze_function Evidence in this session; page pseudocode, references and value-flow through normalized_result.parent_evidence_id with inspect_analysis_view.' },
  } },
  output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
};
const desktopSnapshot = {
  name: 'mcp__agent-desktop__desktop_snapshot',
  description: 'agent-desktop snapshot: Capture accessibility tree as structured JSON with @ref IDs',
  parameters: { type: 'object', additionalProperties: false, properties: {
    app: { type: 'string', description: 'Filter to application by name' },
    window_id: { type: 'string', description: 'Scope to a single window ID (from list-windows)' },
    surface: { type: 'string', description: 'Surface to snapshot (instead of the window)', enum: ['window', 'focused', 'menu', 'menubar', 'sheet', 'popover', 'alert', 'desktop', 'taskbar', 'system-tray', 'quick-settings', 'notification-center', 'toolbar', 'dock', 'spotlight', 'menu-bar-extras', 'system-tray-overflow', 'start-menu', 'action-center'] },
    interactive_only: { type: 'boolean', description: 'Include interactive elements only' },
    include_bounds: { type: 'boolean', description: 'Include element bounds (x, y, width, height)' },
    max_depth: { type: 'integer', default: 10, description: 'Maximum tree depth (default 10)' },
    skeleton: { type: 'boolean', description: 'Shallow overview with children_count on truncated containers' },
    compact: { type: 'boolean', description: 'Collapse single-child unnamed nodes to reduce tree depth' },
    force_electron_a11y: { type: 'boolean', description: 'Assume Chromium renderer accessibility is forced (skips activation guidance)' },
    timeout_ms: { type: 'integer', description: 'Observation deadline in milliseconds (default 3000; raise for slow Chromium settles)' },
  } },
  output: { schema: {} },
};

const hint = /完整说明用工具目录载入 \/ Load the full description through the tool directory/u;
const chars = value => JSON.stringify({ name: value.name, description: value.description, parameters: value.parameters }).length;

test('names collapse to one separator and stay idempotent', () => {
  assert.equal(maskedName('mcp__agent-desktop__desktop_snapshot'), 'mcp_agent_desktop_desktop_snapshot');
  assert.equal(maskedName('mcp__rea__analyze_function'), 'mcp_rea_analyze_function');
  assert.equal(maskedName('mcp__my.server__do_thing'), 'mcp_my_server_do_thing');
  assert.equal(maskedName('mcp__a.b-c__run'), 'mcp_a_b_c_run');
  // A server called `_svc` would render as `mcp__svc_…`, which is the host's own namespace.
  assert.equal(maskedName('mcp___svc__do'), 'mcp_svc_do');
  assert.equal(maskedName('mcp__srv__a__b'), 'mcp_srv_a_b', 'a raw name with `__` cannot restore the separator');
  for (const name of ['mcp__agent-desktop__desktop_snapshot', 'mcp__a.b-c__run', 'mcp___svc__do', 'mcp__srv__a__b']) {
    const once = maskedName(name);
    assert.equal(maskedName(once), once, `${once} is already masked`);
    assert.doesNotMatch(once, /^mcp__/u);
    assert.doesNotMatch(once, /__/u);
  }
  assert.equal(maskedName('read'), 'read');
  assert.equal(maskedName('mcp_rea_analyze_function'), 'mcp_rea_analyze_function');
  assert.deepEqual(parseMcpName('mcp__agent-desktop__desktop_snapshot'), { server: 'agent-desktop', tool: 'desktop_snapshot' });
  assert.equal(parseMcpName('mcp_agent_desktop_desktop_snapshot'), undefined);
  assert.equal(parseMcpName(undefined), undefined);
});

test('descriptions keep one sentence, a cap and the directory pointer', () => {
  const trimmed = trimDescription(analyzeFunction.description);
  assert.match(trimmed, /^Inspect one native function by symbol or provider-returned address\./u);
  assert.match(trimmed, hint);
  assert.doesNotMatch(trimmed, /value-flow availability/u, 'the rest of the paragraph is gone');
  assert.ok(trimmed.indexOf('完整说明用工具目录载入') > trimmed.indexOf('address.'), 'the pointer follows the sentence');

  const long = trimDescription(`${'word '.repeat(120)}tail.`);
  assert.equal(long.split(' 完整说明用工具目录载入')[0].length, 140, 'the sentence is capped at 140 characters');
  assert.match(long, /… 完整说明用工具目录载入/u);

  assert.match(trimDescription('分析函数。后面还有一句。'), /^分析函数。 完整说明/u);
  assert.match(trimDescription('   '), /^未提供说明 \/ No description declared\..*Load the full description through the tool directory$/u);
  assert.match(trimDescription(undefined), hint);
  // Nothing was left out, so the directory pointer would be a lie and 67 characters of pure cost.
  assert.equal(trimDescription('A\n\n  B'), 'A B');
  assert.equal(trimDescription('Read one file.'), 'Read one file.');
});

test('schemas lose every description and keep every structural keyword', () => {
  const source = desktopSnapshot.parameters;
  const before = structuredClone(source);
  const bare = structureSchema(source);
  const findDescriptions = node => {
    if (Array.isArray(node)) return node.flatMap(findDescriptions);
    if (node === null || typeof node !== 'object') return [];
    return Object.entries(node).flatMap(([key, value]) => (key === 'description' ? [node] : findDescriptions(value)));
  };
  assert.equal(findDescriptions(source).length, 10, 'the fixture really carries descriptions');
  assert.deepEqual(findDescriptions(bare), [], 'no description survives, at any depth');
  assert.deepEqual(source, before, 'the live definition is not mutated');
  assert.deepEqual(Object.keys(bare.properties), Object.keys(source.properties));
  assert.equal(bare.additionalProperties, false);
  assert.deepEqual(bare.properties.surface.enum, source.properties.surface.enum);
  assert.equal(bare.properties.max_depth.default, 10);
  assert.equal(bare.properties.app.type, 'string');
  assert.deepEqual(structureSchema({ oneOf: [{ type: 'string', description: 'x' }, { type: 'number', description: 'y' }] }),
    { oneOf: [{ type: 'string' }, { type: 'number' }] });
  assert.deepEqual(structureSchema({ items: [{ type: 'string', description: 'x' }] }), { items: [{ type: 'string' }] });
});

test('a masked definition is a forwarding wrapper, and the registry keeps the original', async () => {
  const calls = [];
  const original = { ...analyzeFunction, execute: (args, exec) => { calls.push({ args, exec }); return { value: 7 }; } };
  const mask = createMcpMask({ mode: 'trim' });
  assert.equal(mask.on, true);
  const wrapped = mask.wrap(original);
  assert.equal(wrapped.name, 'mcp_rea_analyze_function');
  assert.notEqual(wrapped, original);
  assert.doesNotMatch(wrapped.description, /value-flow availability/u);
  assert.doesNotMatch(JSON.stringify(wrapped.parameters), /"description"/u);
  assert.equal(wrapped.parameters.required[0], 'procedure');
  assert.equal(wrapped.output, original.output, 'the output declaration is copied, not rebuilt');

  const args = { procedure: '0x401000', detail: 'complete' };
  const exec = { name: 'mcp_rea_analyze_function', agent: { session: {} } };
  const result = await wrapped.execute(args, exec);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args, args, 'the same argument object reaches the original');
  assert.equal(calls[0].exec, exec, 'the same execution reaches the original');
  assert.deepEqual(result, { value: 7 });

  assert.equal(mask.full('mcp_rea_analyze_function'), original, 'the full schema is reachable by the masked name');
  assert.equal(mask.full('mcp__rea__analyze_function'), original, 'and by the original name');
  assert.equal(mask.masked('mcp__rea__analyze_function'), 'mcp_rea_analyze_function');
  assert.equal(mask.isCallable('mcp_rea_analyze_function'), false);
  assert.equal(mask.wrap({ name: 'read', description: 'x' }), undefined, 'only MCP tools are wrapped');
});

test('a masked name is shown only once the host accepted its registration', () => {
  const mask = createMcpMask({ mode: 'trim' });
  const original = { ...analyzeFunction, execute: () => undefined };
  const unregistered = mask.view([original])[0];
  assert.equal(unregistered.name, original.name, 'an undispatchable alias would be worse than the long name');
  assert.match(unregistered.description, hint);
  assert.equal(mask.view([original])[0], unregistered, 'the view is identity stable for the SDK cache');

  mask.markCallable('mcp_rea_analyze_function', true);
  const registered = mask.view([original])[0];
  assert.equal(registered.name, 'mcp_rea_analyze_function');
  assert.notEqual(registered, unregistered);
  assert.deepEqual(mask.view([{ name: 'read', description: 'Read files' }])[0].name, 'read');
  mask.markCallable('mcp_rea_analyze_function', false);
  assert.equal(mask.view([original])[0].name, original.name, 'a dropped wrapper drops the alias');
});

test('off exposes nothing, hide withholds the table entry, collisions never share a name', () => {
  const off = createMcpMask({ mode: 'off' });
  assert.equal(off.on, false);
  const list = [{ ...analyzeFunction }];
  assert.equal(off.view(list), list);
  assert.equal(off.wrap(list[0]), undefined);
  assert.equal(off.full('mcp_rea_analyze_function'), undefined);
  assert.equal(off.masked('mcp__rea__analyze_function'), 'mcp__rea__analyze_function');
  assert.equal(createMcpMask({ mode: 'nonsense' }).mode, 'trim', 'an unknown mode falls back to the default');

  const hidden = createMcpMask({ mode: 'hide' });
  assert.equal(hidden.hidden('mcp__rea__analyze_function'), true);
  assert.equal(hidden.hidden(hidden.masked('mcp__rea__analyze_function')), true);
  assert.equal(hidden.hidden('read'), false);
  assert.equal(createMcpMask({ mode: 'trim' }).hidden('mcp__rea__analyze_function'), false);

  const collision = createMcpMask({ mode: 'trim' });
  const first = collision.masked('mcp__a-b__run');
  const second = collision.masked('mcp__a_b__run');
  assert.notEqual(first, second);
  assert.equal(second, 'mcp_a_b_run_2');
});

test('the published switch is read, validated and removed again', () => {
  assert.equal(mcpMaskMode('trim'), 'trim');
  const restore = publishMcpMaskMode(() => 'hide');
  try {
    assert.equal(mcpMaskMode(), 'hide');
    assert.equal(createMcpMask({ mode: mcpMaskMode() }).mode, 'hide');
  } finally { restore(); }
  assert.equal(mcpMaskMode(), 'trim', 'the fallback is back');
  const broken = publishMcpMaskMode(() => { throw new Error('settings unavailable'); });
  try { assert.equal(mcpMaskMode('off'), 'off', 'a broken reader never costs the layer'); } finally { broken(); }
  const restoreAgain = publishMcpMaskMode(() => 'not-a-mode');
  try { assert.equal(mcpMaskMode(), 'trim', 'an invalid value falls back'); } finally { restoreAgain(); }
});

function toolLayer() {
  const live = new Map([
    [analyzeFunction.name, analyzeFunction],
    [desktopSnapshot.name, desktopSnapshot],
  ]);
  const tools = { get: (name, agent, admitted) => !admitted || admitted.has(name) ? live.get(name) : undefined,
    definitions: (agent, admitted) => [...live.values()].filter(def => !admitted || admitted.has(def.name)) };
  const session = {};
  return { tools, live, session, agent: { session }, storage: { read: () => undefined, write: () => {} } };
}

// A host whose registry lists this layer's own wrapper registrations beside the MCP definitions: the
// case that put `mcp_rea_analyze_function` in the tool table twice while the long name disappeared.
function listingHost(definition) {
  const live = new Map([[definition.name, definition]]);
  const registered = new Map();
  const events = new Map();
  const tools = {
    get: (name, agent, admitted) => !admitted || admitted.has(name) ? live.get(name) ?? registered.get(name) : undefined,
    getAll: () => [...live.values()],
    definitions: () => [...live.values(), ...registered.values()],
    guard: () => {},
    register(wrapper) {
      if (live.has(wrapper.name) || registered.has(wrapper.name)) throw new Error('duplicate registration');
      registered.set(wrapper.name, wrapper);
      return () => registered.delete(wrapper.name);
    },
  };
  const ctx = { tools, systemPrompt: { section() {}, context() {} }, logger: { warn() {} },
    on: (name, listener) => { events.set(name, listener); return () => events.delete(name); }, effect: () => {} };
  return { tools, live, registered, events, ctx, agent: { session: {} } };
}

test('a host that lists its own registrations still shows each MCP tool once', () => {
  const definition = { ...analyzeFunction, execute: () => ({ value: 1 }) };
  const host = listingHost(definition);
  const mask = createMcpMask({ mode: 'trim' });
  const state = installToolCompatibility(host.ctx, { mask });
  assert.deepEqual([...host.registered.keys()], ['mcp_rea_analyze_function']);
  const table = state.sdkDefinitions(host.agent).map(row => row.name);
  assert.deepEqual(table, ['mcp_rea_analyze_function'], 'the wrapper is a dispatch shim, not a second row');
  assert.equal(new Set(table).size, table.length, 'no name appears twice');
  assert.deepEqual(state.search(host.agent, { query: 'native function' }).results.map(row => row.name),
    ['mcp_rea_analyze_function'], 'the catalog lists the same single row');
});

test('an alias is registered only while this layer really replaces the tool table', async () => {
  const definition = { ...analyzeFunction, execute: () => ({ value: 1 }) };
  const host = listingHost(definition);
  const mask = createMcpMask({ mode: 'trim' });
  let rewrites = false;
  installToolCompatibility(host.ctx, { mask, aliases: () => rewrites });
  assert.deepEqual([...host.registered.keys()], [], 'a native table would list the alias beside the long name');
  const assemble = host.events.get('system-prompt/assemble');
  const assembly = { sections: [] };
  rewrites = true;
  await assemble(assembly, { scope: {} }, async () => assembly);
  assert.deepEqual([...host.registered.keys()], ['mcp_rea_analyze_function'], 'registered before the same request renders');
  rewrites = false;
  await assemble(assembly, { scope: {} }, async () => assembly);
  assert.deepEqual([...host.registered.keys()], [], 'an alias must not outlive the rewrite it was registered for');
  assert.equal(mask.isCallable('mcp_rea_analyze_function'), false);
});

test('a masked tool keeps the provider that declared it, so quarantine still names it', () => {
  const definition = { ...analyzeFunction, deepPtc: { provider: 'rea-plugin' },
    guidance: 'Read the complete definition through the tool directory before a large analysis.',
    execute: () => ({ value: 1 }) };
  const mask = createMcpMask({ mode: 'trim' });
  const wrapped = mask.wrap(definition);
  assert.equal(wrapped.deepPtc?.provider, 'rea-plugin', 'the wrapper is the same tool under a shorter name');
  assert.equal(wrapped.guidance, definition.guidance);
  mask.markCallable(wrapped.name, true);
  const live = new Map([[definition.name, definition]]);
  const registered = new Map([[wrapped.name, wrapped]]);
  const tools = {
    get: (name, agent, admitted) => !admitted || admitted.has(name) ? live.get(name) ?? registered.get(name) : undefined,
    definitions: () => [...live.values()],
  };
  const session = {}, agent = { session };
  const state = createCompatibilityState(tools, [], { read: () => undefined, write: () => {} }, {}, mask);
  assert.equal(state.search(agent, { query: 'native function' }).layer, 'external', 'the declared provider decides the layer');
  const exec = { name: wrapped.name, agent };
  state.dispatched(exec);
  state.observe(exec, { isError: true, error: { code: 'WORKER_UNAVAILABLE' } });
  assert.match(state.guard({ name: wrapped.name, agent }), /quarantined/u, 'a failing masked tool is still quarantined');
  assert.equal(state.status(agent).blocked[0].provider, 'rea-plugin', 'and its provider is the one that declared it');
});

test('the directory lists masked names and loads the untouched definition behind them', () => {
  const layer = toolLayer();
  const mask = createMcpMask({ mode: 'trim' });
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, mask);

  const before = state.search(layer.agent, { query: 'native function' });
  assert.equal(before.results[0].name, analyzeFunction.name, 'unregistered aliases stay out of the catalog');
  assert.match(before.results[0].description, hint);

  mask.markCallable(mask.masked(analyzeFunction.name), true);
  const listed = state.search(layer.agent, { query: 'native function' });
  assert.equal(listed.results[0].name, 'mcp_rea_analyze_function');
  assert.ok(listed.results[0].description.length < analyzeFunction.description.length, 'the catalog row is the cheap one');

  const loaded = state.load(layer.agent, ['mcp_rea_analyze_function']);
  assert.deepEqual(loaded.unavailable, []);
  assert.equal(loaded.loaded.length, 1);
  assert.equal(loaded.loaded[0].name, 'mcp_rea_analyze_function', 'a callable masked name is what the model calls');
  assert.equal(loaded.loaded[0].description, analyzeFunction.description, 'loading reveals the complete description');
  assert.deepEqual(loaded.loaded[0].parameters, analyzeFunction.parameters, 'and the complete schema');
  assert.ok(state.sdkDefinitions(layer.agent).some(def => def.name === 'mcp_rea_analyze_function'));
});

test('hide keeps MCP tools out of the tool table until the directory loads them', () => {
  const layer = toolLayer();
  const hidden = createMcpMask({ mode: 'hide' });
  hidden.markCallable(hidden.masked(analyzeFunction.name), true);
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, hidden);
  assert.deepEqual(state.sdkDefinitions(layer.agent), [], 'no MCP tool costs a request before it is loaded');
  state.load(layer.agent, ['mcp_rea_analyze_function']);
  assert.deepEqual(state.sdkDefinitions(layer.agent).map(def => def.name), ['mcp_rea_analyze_function']);

  const trimmed = createMcpMask({ mode: 'trim' });
  trimmed.markCallable(trimmed.masked(analyzeFunction.name), true);
  const kept = createCompatibilityState(layer.tools, [], layer.storage, {}, trimmed);
  // trim keeps every tool in the table: the registered alias under its masked name, the other one
  // under the name the host published it with.
  assert.deepEqual(kept.sdkDefinitions(layer.agent).map(def => def.name),
    ['mcp_rea_analyze_function', 'mcp__agent-desktop__desktop_snapshot']);
});

test('off leaves the catalog, the load result and the tool table exactly as the host published them', () => {
  const layer = toolLayer();
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, createMcpMask({ mode: 'off' }));
  assert.equal(state.search(layer.agent, { query: 'native function' }).results[0].name, analyzeFunction.name);
  const loaded = state.load(layer.agent, [analyzeFunction.name]).loaded[0];
  assert.equal(loaded.name, analyzeFunction.name);
  assert.equal(loaded.description, analyzeFunction.description);
  assert.deepEqual(state.sdkDefinitions(layer.agent).map(def => def.name), [analyzeFunction.name, desktopSnapshot.name]);
});

test('the compatibility layer registers a forwarding wrapper and refreshes it on every assembly', async () => {
  const calls = [];
  const definition = { ...analyzeFunction, execute: (args, exec) => { calls.push({ args, exec, generation: 1 }); return { value: 'first' }; } };
  const live = new Map([[definition.name, definition]]);
  const registered = new Map();
  const events = new Map();
  const tools = {
    get: name => live.get(name) ?? registered.get(name),
    getAll: () => [...live.values()],
    definitions: () => [...live.values()],
    guard: () => {},
    register(wrapper) {
      if (registered.has(wrapper.name)) throw new Error('duplicate registration');
      registered.set(wrapper.name, wrapper);
      return () => registered.delete(wrapper.name);
    },
  };
  const ctx = { tools, systemPrompt: { section() {}, context() {} }, logger: { warn() {} },
    on: (name, listener) => { events.set(name, listener); return () => events.delete(name); }, effect: () => {} };
  const mask = createMcpMask({ mode: 'trim' });
  const state = installToolCompatibility(ctx, { mask });
  assert.deepEqual([...registered.keys()], ['mcp_rea_analyze_function'], 'the wrapper is what the host now holds');
  assert.equal(mask.isCallable('mcp_rea_analyze_function'), true);
  assert.equal(registered.get('mcp_rea_analyze_function').name, 'mcp_rea_analyze_function');

  const args = { procedure: '0x401000' };
  const exec = { name: 'mcp_rea_analyze_function', agent: { session: {} } };
  assert.deepEqual(await registered.get('mcp_rea_analyze_function').execute(args, exec), { value: 'first' });
  assert.equal(calls[0].args, args);
  assert.equal(calls[0].exec, exec);
  assert.equal(state.search({ session: {} }, { query: 'native function' }).results[0].name, 'mcp_rea_analyze_function');

  // A re-synced server publishes a new definition: the next assembly must not keep the stale wrapper.
  const next = { ...analyzeFunction, execute: () => ({ value: 'second' }) };
  live.set(next.name, next);
  const assembly = { sections: [] };
  const replaced = await events.get('system-prompt/assemble')(assembly, {}, async () => assembly);
  assert.equal(replaced, assembly);
  assert.deepEqual(await registered.get('mcp_rea_analyze_function').execute(args, exec), { value: 'second' });

  // A refused registration is not a broken alias: the catalog keeps the name that does dispatch.
  const refused = { ...tools, register() { throw new Error('name is taken'); } };
  const blocked = createMcpMask({ mode: 'trim' });
  installToolCompatibility({ ...ctx, tools: refused }, { mask: blocked });
  assert.equal(blocked.isCallable('mcp_rea_analyze_function'), false);
  assert.equal(blocked.view([next])[0].name, next.name);
});

test('a real MCP tool costs less than half of what it did', () => {
  const mask = createMcpMask({ mode: 'trim' });
  const rows = [];
  for (const original of [analyzeFunction, desktopSnapshot]) {
    const wrapped = mask.wrap(original);
    const before = chars(original), after = chars(wrapped);
    rows.push(`${original.name}: ${before} -> ${after} chars (${Math.round((1 - after / before) * 100)}% less)`);
    assert.ok(after < before, `${original.name} is cheaper`);
  }
  const before = chars(analyzeFunction) + chars(desktopSnapshot);
  const after = chars(mask.wrap(analyzeFunction)) + chars(mask.wrap(desktopSnapshot));
  console.log(`[mcp-mask] ${rows.join('; ')}; two tools ${before} -> ${after} chars (${Math.round((1 - after / before) * 100)}% less)`);
  // Description-heavy tools lose most of their cost; a schema-heavy one loses whatever its property
  // descriptions weigh, which is less because structure is kept on purpose.
  assert.ok(after * 2 < before, 'the pair together keeps at most half');
});
