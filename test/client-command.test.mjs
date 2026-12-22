import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandHelpers } from '../src/client/command.js';

function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve(run()).finally(() => { globalThis.fetch = original; });
}

test('runCommand sends a hidden command to the plugin route and keeps its result shape', async () => {
  const helpers = createCommandHelpers({ commandText: text => String(text) });
  const posts = [];
  let executed = 0;
  const child = { remote: { commands: { execute: async () => { executed += 1; return { ok: true, value: { result: { kind: 'success' } } }; } } } };
  await withFetch(async (url, init) => {
    if ((init?.method ?? 'GET') === 'GET') return { ok: true, json: async () => ({ ok: true, visible: false }) };
    posts.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ ok: true, result: { kind: 'success', text: 'ok' } }) };
  }, async () => {
    const result = await helpers.runCommand(child, 's1', '/deeper-ptc-sleep {"action":"on"}');
    assert.equal(result.ok, true);
    assert.equal(executed, 0, 'the host registry is not asked while commands are hidden');
    assert.deepEqual(posts, [{ sessionId: 's1', line: '/deeper-ptc-sleep {"action":"on"}' }]);
    assert.deepEqual(helpers.commandResult(result), { kind: 'success', text: 'ok' });
  });
});

test('runCommand keeps calling the host command while the interface shows them', async () => {
  const helpers = createCommandHelpers({ commandText: text => String(text) });
  let executed = 0;
  const child = { remote: { commands: { execute: async (sessionId, line) => {
    executed += 1;
    assert.equal(sessionId, 's1');
    assert.equal(line, '/deeper-ptc-creative {"action":"off"}');
    return { ok: true, value: { result: { kind: 'success', text: 'off' } } };
  } } } };
  await withFetch(async () => ({ ok: true, json: async () => ({ ok: true, visible: true }) }), async () => {
    const result = await helpers.runCommand(child, 's1', '/deeper-ptc-creative {"action":"off"}');
    assert.equal(executed, 1);
    assert.deepEqual(helpers.commandResult(result), { kind: 'success', text: 'off' });
  });
});

test('runCommand falls back to the route when a cache says visible but the host lost the command', async () => {
  const helpers = createCommandHelpers({ commandText: text => String(text) });
  let reads = 0;
  let posts = 0;
  const child = { remote: { commands: { execute: async () => ({ ok: false, error: { message: 'unknown command' } }) } } };
  await withFetch(async (url, init) => {
    if ((init?.method ?? 'GET') === 'GET') {
      reads += 1;
      return { ok: true, json: async () => ({ ok: true, visible: reads === 1 }) };
    }
    posts += 1;
    return { ok: true, json: async () => ({ ok: true, result: { kind: 'success' } }) };
  }, async () => {
    const result = await helpers.runCommand(child, 's1', '/deeper-ptc-sleep');
    assert.equal(result.ok, true);
    assert.equal(reads, 2, 'a failed command re-reads the switch before choosing the route');
    assert.equal(posts, 1);
  });
});
