import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompatibilityState } from '../lib/tools/tool-policy.mjs';
import { createMcpMask } from '../lib/tools/mcp-mask.mjs';
import { getTool, listTools } from '../lib/tools/tool-service.mjs';

const defs = [
  { name: 'mcp__rea__analyze_function', description: 'Inspect one native function by symbol.', parameters: { type: 'object' } },
  { name: 'mcp__agent-desktop__desktop_snapshot', description: 'Capture the accessibility tree.', parameters: { type: 'object' } },
];
const directory = { isOfficial: () => false, isExternal: name => String(name).startsWith('mcp__'), providerOf: () => 'rea' };

test('listing asks every plausible scope and keeps the richest answer', () => {
  const agent = { session: { id: 's1' } };
  agent.ctx = { name: 'agent-ctx' };
  // A scope-less registry answers for the unscoped root: only run_code, exactly what the live host returned.
  const service = { getAll: scope => (scope === agent.ctx ? defs : [{ name: 'run_code' }]) };
  assert.deepEqual(listTools(service, agent), defs);
});

test('listing falls back to definitions with the tool set', () => {
  const seen = [];
  const service = { definitions: (agent, toolSet) => { seen.push([agent, toolSet]); return defs; } };
  assert.deepEqual(listTools(service, 'a', 'ts'), defs);
  assert.deepEqual(seen, [['a', 'ts']]);
});

test('a service with neither method lists nothing instead of throwing', () => {
  assert.deepEqual(listTools({}, 'a'), []);
  assert.equal(getTool({}, 'x', 'a'), undefined);
});

test('the directory still searches a host that only offers getAll', () => {
  const service = { getAll: () => defs, get: name => defs.find(def => def.name === name) };
  // The pre-fix call shape: this is exactly what threw in the running host.
  assert.throws(() => service.definitions({}, undefined), TypeError);
  const state = createCompatibilityState(service, [], {}, directory, undefined);
  const result = state.search({ session: { id: 's1' } }, { action: 'search', query: 'snapshot' }, undefined);
  assert.ok(result.total > 0, 'the directory must find the MCP tool');
});

test('a masked host listing carries the short name on a getAll-only registry', () => {
  const mask = createMcpMask({ mode: 'trim' });
  const wrapped = mask.wrap(defs[0]);
  mask.markCallable(wrapped.name, true);
  const service = { getAll: () => defs, get: name => defs.find(def => def.name === name) };
  const state = createCompatibilityState(service, [], {}, directory, mask);
  // compact=false keeps external tools in the table, which is the case masking has to cover.
  const names = state.sdkDefinitions({ session: { id: 's1' } }, undefined, false).map(def => def.name);
  assert.ok(names.includes('mcp_rea_analyze_function'), `expected the masked name, got ${names.join(', ')}`);
  assert.ok(!names.includes('mcp__rea__analyze_function'), 'the long host name must not survive');
});

test('0.3.0-rc.4 PTC roots use visible() and registered() to expose scoped tools beyond run_code without leaking unscoped globals', () => {
  const scope = { id: 'ptc-scope' };
  const agent = { ctx: scope };
  const unscoped = [...defs, { name: 'hidden_global_bash' }, { name: 'hidden_global_todo' }];
  const service = {
    getAll: () => [{ name: 'run_code' }],
    get: name => (name === 'run_code' ? { name: 'run_code' } : undefined),
    visible: s => new Map((s === scope ? defs : s === undefined ? unscoped : []).map(def => [def.name, def])),
    registered: (name, s) => (s === scope ? defs.find(def => def.name === name) : s === undefined ? { name } : undefined),
  };
  assert.deepEqual(listTools(service, agent), defs);
  assert.deepEqual(getTool(service, defs[0].name, agent), defs[0]);
});
