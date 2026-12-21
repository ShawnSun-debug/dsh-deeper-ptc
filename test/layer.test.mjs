// The shared layer pieces (lib/layer.mjs) keep the behaviour each layer had when it wrote them itself.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { bindRuntime, registerProjection, startLayer } from '../lib/core/layer.mjs';

// startLayer records every failure on disk, so a test that makes one fail must not write into the
// user's own diagnosis log: point DSH_HOME at a throwaway directory for this file.
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'deeper-ptc-layers-'));

function host({ refusals = 0, failApply } = {}) {
  const disposers = [];
  const warnings = [];
  let calls = 0;
  const ctx = {
    logger: { warn: (...args) => warnings.push(args) },
    effect(register) { const dispose = register(); disposers.push(dispose); return dispose; },
    sessionProjections: { async register(definition) {
      calls += 1;
      if (calls <= refusals) throw new Error(`refused ${calls}`);
      return { key: definition.key, disposed: false, dispose() { this.disposed = true; } };
    } },
    plugin(plugin) {
      const done = Promise.resolve().then(() => { if (failApply) throw new Error(failApply); return plugin.apply(ctx); });
      return { await: () => done };
    },
  };
  return { ctx, warnings, disposers, calls: () => calls, dispose: () => { for (const dispose of disposers.splice(0).reverse()) dispose(); } };
}

test('startLayer logs the layer\'s own message and never rejects', async () => {
  const failing = host({ failApply: 'no commands service' });
  await assert.doesNotReject(startLayer(failing.ctx, { name: 'x', apply() {} }, 'Deeper PTC: conversation cards are off (%s)', { wait: async () => {} }));
  assert.deepEqual(failing.warnings, [['Deeper PTC: conversation cards are off (%s)', 'no commands service']]);
  const working = host();
  await startLayer(working.ctx, { name: 'x', apply: () => {} }, 'unused (%s)');
  assert.deepEqual(working.warnings, []);
});

test('a failing layer waits between attempts instead of spinning, then logs once', async () => {
  const waits = [];
  const warnings = [];
  let attempts = 0;
  const ctx = {
    logger: { warn: (...args) => warnings.push(args) },
    plugin() { attempts += 1; return { await: async () => { throw new Error(`try ${attempts}`); } }; },
  };
  await startLayer(ctx, { name: 'x', inject: [], apply() {} }, 'layer failed (%s)', { wait: async ms => { waits.push(ms); } });
  assert.equal(attempts, 6, 'one attempt plus five retries');
  assert.deepEqual(waits, [100, 250, 500, 1000, 2000], 'the wait grows with each failed attempt');
  assert.deepEqual(warnings, [['layer failed (%s)', 'try 6']], 'the failure is reported once, after the last attempt');
});

test('a layer that fails once then mounts on the next attempt', async () => {
  const waits = [];
  let attempts = 0;
  let mounted = false;
  const ctx = {
    logger: { warn() { throw new Error('should not warn'); } },
    plugin() { attempts += 1; const n = attempts; return { await: async () => { if (n === 1) throw new Error('transient'); mounted = true; } }; },
  };
  await startLayer(ctx, { name: 'x', inject: [], apply() {} }, 'unused (%s)', { wait: async ms => { waits.push(ms); } });
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [100]);
  assert.equal(mounted, true);
});

// The host takes the apply result as an effect; anything but nothing or a dispose function is an
// "Invalid effect" that unloads the layer right after it installed (2.8.5: Deep Group lost its manager).
test('startLayer hands the host only nothing or a dispose function from apply', async () => {
  const dispose = () => {};
  const cases = [
    [() => ({ manager: {} }), undefined],
    [async () => ({ manager: {} }), undefined],
    [() => 'installed', undefined],
    [() => dispose, dispose],
    [async () => dispose, dispose],
    [() => undefined, undefined],
  ];
  for (const [apply, expected] of cases) {
    let seen = 'unset';
    const ctx = {
      logger: { warn() { throw new Error('should not fail'); } },
      plugin(plugin) { const done = Promise.resolve(plugin.apply({})).then(value => { seen = value; }); return { await: () => done }; },
    };
    await startLayer(ctx, { name: 'x', inject: ['a'], apply }, 'unused (%s)');
    assert.equal(seen, expected);
  }
});

// A live update re-mounts the plugin while the host is still re-providing its services. Mounting inside
// ctx.inject(...) is what makes the child context hold them; handing the inject handle back would be an
// "Invalid effect" that unloads the very layer it was meant to protect.
test('a layer mounts inside ctx.inject and never hands its handle back', async () => {
  const mounted = [];
  const injected = [];
  const child = { plugin: spec => { mounted.push(spec.name); return { await: async () => undefined }; } };
  const services = { commands: {}, sessionProjections: {}, tools: {} };
  const ctx = {
    logger: { warn() {} },
    get: name => services[name],
    inject(names, callback) { injected.push(names); callback(child); return { fork: true }; },
    plugin() { throw new Error('a layer with services must mount inside ctx.inject'); },
  };
  const result = startLayer(ctx, { name: 'x', inject: ['commands'], apply: () => {} }, 'unused (%s)');
  assert.deepEqual(injected, [['commands']]);
  assert.deepEqual(mounted, ['x'], 'the plugin is mounted, not just injected');
  const resolved = await result;
  assert.ok(resolved === undefined || typeof resolved === 'function', 'the effect is a dispose function or nothing');
});

// ctx.inject calls back only once its services exist, so at return time the mount has not happened yet.
// The row in lib/tools/tool-compatibility.mjs chains on the result immediately; handing back undefined
// threw there, failed that row, and dropped the whole preset to safe mode (no task or project tools).
test('a layer whose services are still missing hands back a promise, never undefined', async () => {
  const mounted = [];
  const child = { plugin: spec => { mounted.push(spec.name); return { await: async () => undefined }; } };
  let callback;
  const ctx = {
    logger: { warn() {} },
    get: () => undefined,
    inject(names, run) { callback = run; return { fork: true }; },
    plugin() { throw new Error('a layer with services mounts inside ctx.inject only'); },
  };
  const result = startLayer(ctx, { name: 'late', inject: ['commands'], apply: () => {} }, 'unused (%s)');
  assert.equal(typeof result?.then, 'function', 'the caller can chain on it right away');
  callback(child);
  assert.equal(await result, undefined, 'it settles with no effect, not with the inject handle');
  assert.deepEqual(mounted, ['late'], 'the deferred mount still happened');
});

test('registerProjection disposes with the layer, and retries only when asked', async () => {
  const once = host();
  const projection = await registerProjection(once.ctx, { key: 'k' });
  once.dispose();
  assert.equal(projection.disposed, true);

  const refusedOnce = host({ refusals: 1 });
  await assert.rejects(registerProjection(refusedOnce.ctx, { key: 'k' }), /refused 1/u, 'one attempt by default');

  const flaky = host({ refusals: 2 });
  const retries = [];
  const kept = await registerProjection(flaky.ctx, { key: 'k' }, { attempts: 4, backoffMs: 1, dispose: false,
    onRetry: (error, attempt, attempts, wait) => retries.push([error.message, attempt, attempts, wait]) });
  assert.deepEqual(retries, [['refused 1', 1, 4, 1], ['refused 2', 2, 4, 2]], 'the wait grows with each attempt');
  flaky.dispose();
  assert.equal(kept.disposed, false, 'dispose: false leaves it to the caller');

  const hopeless = host({ refusals: 9 });
  await assert.rejects(registerProjection(hopeless.ctx, { key: 'k' }, { attempts: 3, backoffMs: 0 }), /refused 3/u, 'the last refusal is thrown');
});

test('bindRuntime resets the bridge only while it still holds this install\'s values', () => {
  const bridge = { read: () => 'blank', append: undefined };
  const older = host();
  const newer = host();
  const read1 = () => 1;
  const read2 = () => 2;
  bindRuntime(older.ctx, bridge, { read: read1, append: 'a1' }, { read: () => 'blank', append: undefined });
  bindRuntime(newer.ctx, bridge, { read: read2, append: 'a2' }, { read: () => 'blank', append: undefined });
  older.dispose();
  assert.equal(bridge.read, read2, 'a reload keeps its own values');
  newer.dispose();
  assert.equal(bridge.read(), 'blank');
  assert.equal(bridge.append, undefined);
  const plain = {};
  const solo = host();
  bindRuntime(solo.ctx, plain, { api: 'x' });
  solo.dispose();
  assert.deepEqual(plain, { api: undefined }, 'by default every key goes back to undefined');
});

test('the preset diagnosis log skips consecutive identical lines', async () => {
  const { notePresetDiagnosis, layerFailureLog } = await import('../lib/core/layer-failures.mjs');
  const { readFileSync, rmSync } = await import('node:fs');
  const path = layerFailureLog();
  rmSync(path, { force: true });
  notePresetDiagnosis('preset deeper-ptc: rows=42 failed=[] pending=[]');
  notePresetDiagnosis('preset deeper-ptc: rows=42 failed=[] pending=[]');
  notePresetDiagnosis('preset deeper-ptc: rows=42 failed=[x] pending=[]');
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /rows=42 failed=\[\]/u);
  assert.match(lines[1], /failed=\[x\]/u);
});
