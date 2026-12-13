import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeBridge } from '../lib/core/runtime-bridge.mjs';

test('every copy of a module resolves one bridge, so a live update cannot split the binding', () => {
  const first = runtimeBridge('probe', { api: undefined });
  const second = runtimeBridge('probe', { api: undefined });
  assert.equal(first, second);
  first.api = 'bound';
  assert.equal(second.api, 'bound', 'a binding through one copy is visible to the other');
});

test('a bridge keeps the object it was created with', () => {
  const initial = { api: undefined, sleep: 'late' };
  assert.equal(runtimeBridge('probe-two', initial), initial);
  assert.equal(runtimeBridge('probe-two', { api: 'ignored' }), initial);
});
