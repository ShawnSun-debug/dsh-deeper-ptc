// Two-attempt preset identity: native deeper-ptc first, then the base id the caller
// actually accepts (ptc, or cordis for a creative-mode row). Creative preset
// loading must never depend on composedPreset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decidePresetId, packageProbe, installPresetCompat, inspectCaller } from '../lib/preset/preset-compat.mjs';
import { loadCreativePreset } from '../lib/preset/upstream.mjs';

const opts = { nativeIds: ['deeper-ptc'], fallback: 'ptc' };

function fakePackage(root, name, code) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  writeFileSync(join(dir, 'lib.js'), code);
  return dir;
}

test('layer 1 keeps the native id for host, declaring and unrestricted callers', () => {
  assert.equal(decidePresetId('deeper-ptc', opts, { host: true }), 'deeper-ptc');
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, declares: true, restricted: true }), 'deeper-ptc');
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, restricted: false, accepts: [] }), 'deeper-ptc');
});

test('layer 2 uses the base id the restricted caller accepts', () => {
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, restricted: true, accepts: ['ptc'] }), 'ptc');
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, restricted: true, accepts: ['cordis'] }), 'cordis');
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, restricted: true, accepts: ['cordis', 'ptc'] }), 'ptc');
  assert.equal(decidePresetId('deeper-ptc', opts, { host: false, restricted: true, accepts: [] }), 'ptc');
});

test('normal ptc, creative and other presets are returned unchanged', () => {
  assert.equal(decidePresetId('ptc', opts, { host: false, restricted: true, accepts: ['cordis'] }), 'ptc');
  assert.equal(decidePresetId('cordis', opts, { host: false, restricted: true, accepts: [] }), 'cordis');
  assert.equal(decidePresetId('standard', opts, { host: false }), 'standard');
});

test('probe collects the preset ids a restricted plugin accepts', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-probe-'));
  try {
    const opsLike = fakePackage(root, 'ops-like', "export const MODE_PRESET = { ptc: 'ptc', standard: 'standard' };\n");
    const creative = fakePackage(root, 'creative-row', "export const gate = preset => preset === 'cordis';\n");
    const declares = fakePackage(root, 'declares-native', "export const PRESETS = ['deeper-ptc', 'ptc'];\n");
    assert.deepEqual(packageProbe(opsLike, 'deeper-ptc'), { declares: false, restricted: true, accepts: ['ptc', 'standard'] });
    assert.deepEqual(packageProbe(creative, 'deeper-ptc'), { declares: false, restricted: true, accepts: ['cordis'] });
    assert.equal(packageProbe(declares, 'deeper-ptc').declares, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a plugin published as build output only is still probed', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-dist-'));
  try {
    const dir = join(root, 'compiled');
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'compiled', main: 'dist/index.js' }));
    writeFileSync(join(dir, 'dist', 'index.js'), "if (ctx.agentPresets.composedPreset(agent) !== 'ptc') return;\n");
    assert.deepEqual(packageProbe(dir, 'deeper-ptc'), { declares: false, restricted: true, accepts: ['ptc'] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('only code that tests a preset id is restricted, and only a literal declares the native id', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-markers-'));
  try {
    const unrelated = fakePackage(root, 'unrelated', 'const activePreset = ctx.agentPresets.composedPreset(agent);\nconst dark = theme==="standard";\n');
    const prose = fakePackage(root, 'prose', "// TODO: support 'deeper-ptc' later.\n/* A note about \"deeper-ptc\". */\nexport const gate = preset => ['ptc', 'standard'].includes(preset);\n");
    const reversed = fakePackage(root, 'reversed', "export const gate = preset => 'ptc' == preset;\n");
    const alias = fakePackage(root, 'alias', "const p=ctx.agentPresets.composedPreset(agent); if(p==='ptc') start();\n");
    const membership = fakePackage(root, 'membership', "const gate = presetId => new Set(['ptc', 'cordis']).has(presetId);\n");
    const switchGate = fakePackage(root, 'switch-gate', "switch (session.agentPreset) { case 'ptc': start(); }\n");
    const commentedGate = fakePackage(root, 'commented-gate', "// if (preset === 'ptc') return;\nconst preset = ctx.agentPresets.composedPreset(agent);\n");
    const unrelatedInfo = packageProbe(unrelated, 'deeper-ptc');
    assert.equal(unrelatedInfo.restricted, false, 'a comparison that is not about presets');
    assert.equal(decidePresetId('deeper-ptc', opts, unrelatedInfo), 'deeper-ptc');
    assert.deepEqual(packageProbe(prose, 'deeper-ptc'), { declares: false, restricted: true, accepts: ['ptc', 'standard'] });
    assert.equal(decidePresetId('deeper-ptc', opts, packageProbe(prose, 'deeper-ptc')), 'ptc');
    assert.equal(packageProbe(reversed, 'deeper-ptc').restricted, true);
    assert.equal(packageProbe(alias, 'deeper-ptc').restricted, true);
    assert.equal(packageProbe(membership, 'deeper-ptc').restricted, true);
    assert.equal(packageProbe(switchGate, 'deeper-ptc').restricted, true);
    assert.equal(packageProbe(commentedGate, 'deeper-ptc').restricted, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a plugin updated in place is probed again', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-update-'));
  try {
    const dir = fakePackage(root, 'updated', "export const gate = preset => preset === 'ptc';\n");
    assert.equal(packageProbe(dir, 'deeper-ptc').declares, false);
    assert.equal(packageProbe(dir, 'deeper-ptc'), packageProbe(dir, 'deeper-ptc'), 'cached while the manifest is unchanged');
    writeFileSync(join(dir, 'lib.js'), "export const PRESETS = ['deeper-ptc', 'ptc'];\n");
    utimesSync(join(dir, 'package.json'), new Date(), new Date(Date.now() + 60_000));
    assert.equal(packageProbe(dir, 'deeper-ptc').declares, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('host frames are recognised by official package path, not by a similar name', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-host-'));
  try {
    const dir = fakePackage(root, 'my-dsh-subagent-helper', "export const gate = preset => preset === 'ptc';\n");
    const frames = file => ['Error', '    at composedPreset (file:///x/preset-compat.mjs:1:1)', `    at gate (${file}:1:1)`].join('\n');
    assert.equal(inspectCaller(frames('file://' + join(dir, 'lib.js')), 'deeper-ptc').host, false);
    assert.equal(inspectCaller(frames('file:///opt/app/node_modules/@deepseek-ai/dsh-subagent/lib/index.js'), 'deeper-ptc').host, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('official plugins see the base id by role, while host internals and the app bundle keep the exact id', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-official-'));
  try {
    const bundled = join(root, 'app.asar', 'dsh', 'node_modules');
    const write = (dir, name, source) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '0.2.2-rc.2' }));
      writeFileSync(join(dir, 'lib.js'), source);
      return join(dir, 'lib.js');
    };
    // Computer use compares a configured 'ptc' with composedPreset; another official plugin only reads it.
    // Neither file is read: the official role decides, whatever form the gate takes.
    const cua = write(join(bundled, '@deepseek-ai', 'dsh-cua'), '@deepseek-ai/dsh-cua',
      'if (presetCtx.agentPresets.composedPreset(agent.ctx) !== config.agentPreset) return;\n');
    const reader = write(join(bundled, '@deepseek-ai', 'dsh-tool-manager'), '@deepseek-ai/dsh-tool-manager',
      'export const preset = ctx.agentPresets.composedPreset(agent.ctx);\n');
    // A subagent spawn passes the identity on to its child, so it must stay exact.
    const subagent = write(join(bundled, '@deepseek-ai', 'dsh-subagent', 'lib'), '@deepseek-ai/dsh-subagent',
      'const agentPreset = parent.ctx.get("agentPresets")?.composedPreset(parent.ctx);\n');
    // The application's own bundled code, outside any installed package.
    const app = write(join(root, 'app.asar'), '@deepseek-ai/dsh-desktop', 'composedPreset(ctx);\n');
    const frames = file => ['Error', '    at composedPreset (file:///x/preset-compat.mjs:1:1)', `    at sync (${file}:1:1)`].join('\n');
    for (const file of [cua, reader]) {
      const info = inspectCaller(frames(pathToFileURL(file).href), 'deeper-ptc');
      assert.equal(info.host, false);
      assert.equal(info.official, true);
      assert.equal(info.restricted, undefined, 'official plugins are not probed');
      assert.equal(decidePresetId('deeper-ptc', opts, info), 'ptc');
      assert.equal(decidePresetId('standard', opts, info), 'standard', 'only Deeper PTC sessions are masked');
      assert.equal(decidePresetId('deeper-ptc', { ...opts, support: { [info.packageName]: 'native' } }, info), 'deeper-ptc',
        'an explicit support override still wins');
    }
    for (const file of [subagent, app]) {
      assert.equal(inspectCaller(frames(pathToFileURL(file).href), 'deeper-ptc').host, true, file);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the Cordis service proxy frame is skipped, so the real caller is classified', () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-proxy-'));
  try {
    const dir = fakePackage(root, 'ops-like', "export const gate = preset => preset === 'ptc';\n");
    const stack = ['Error',
      '    at composedPreset (file:///usr/local/lib/preset-compat.mjs:1:1)',
      '    at Object.apply (file:///C:/app/app.asar/node_modules/@deepseek-ai/cordis/lib/index.js:122:36)',
      '    at presetOf (file://' + join(dir, 'lib.js') + ':1:1)',
      '    at new apply (file:///C:/app/probe/index.mjs:1:1)',
    ].join('\n');
    const info = inspectCaller(stack, 'deeper-ptc');
    assert.equal(info.host, false);
    assert.equal(info.packageName, 'ops-like');
    assert.equal(info.restricted, true);
    assert.deepEqual(info.accepts, ['ptc']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('third-party callers share the native and alias layers only in Deeper PTC sessions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'deeper-ptc-identity-'));
  let lookups = 0;
  const registry = { composedPreset(ctx) { lookups++; return ctx.preset; } };
  const compat = installPresetCompat({ agentPresets: registry }, opts);
  try {
    const legacy = fakePackage(root, 'ptc-tool', '');
    const native = fakePackage(root, 'deeper-ptc-aware-tool', '');
    const host = fakePackage(root, '@deepseek-ai/dsh-tool-schedule', '');
    writeFileSync(join(legacy, 'entry.mjs'), `
      export function identify(registry, agent) {
        const preset = registry.composedPreset(agent.ctx);
        return { preset, enabled: preset === 'ptc' };
      }
    `);
    writeFileSync(join(native, 'entry.mjs'), `
      export function identify(registry, agent) {
        const preset = registry.composedPreset(agent.ctx);
        return { preset, enabled: ['deeper-ptc', 'ptc'].includes(preset) };
      }
    `);
    writeFileSync(join(host, 'entry.mjs'), `
      export const identify = (registry, agent) => registry.composedPreset(agent.ctx);
      export const invoke = (plugin, registry, agent) => plugin(registry, agent);
    `);
    const legacyPlugin = await import(pathToFileURL(join(legacy, 'entry.mjs')));
    const nativePlugin = await import(pathToFileURL(join(native, 'entry.mjs')));
    const official = await import(pathToFileURL(join(host, 'entry.mjs')));

    for (const preset of ['deeper-ptc', 'ptc', 'standard', 'minimal', 'cordis', 'custom', undefined]) {
      const session = { header: Object.freeze({ agentPreset: preset }) };
      const agent = { ctx: { preset }, session };
      const visible = preset === 'deeper-ptc' ? 'ptc' : preset;
      const expected = { preset: visible, enabled: visible === 'ptc' };
      const before = lookups;
      assert.deepEqual(legacyPlugin.identify(registry, agent), expected);
      assert.deepEqual(official.invoke(legacyPlugin.identify, registry, agent), expected);
      assert.deepEqual(nativePlugin.identify(registry, agent), {
        preset, enabled: preset === 'deeper-ptc' || preset === 'ptc',
      });
      assert.equal(official.identify(registry, agent), preset);
      assert.equal(lookups - before, 4);
      assert.equal(agent.session.header.agentPreset, preset);
    }
  } finally {
    compat.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

test('a failed caller inspection keeps the native preset ID', () => {
  const registry = { composedPreset: () => 'deeper-ptc' };
  const compat = installPresetCompat({ agentPresets: registry }, opts);
  const prepare = Error.prepareStackTrace;
  try {
    Error.prepareStackTrace = () => { throw new Error('stack unavailable'); };
    assert.equal(registry.composedPreset(), 'deeper-ptc');
  } finally {
    Error.prepareStackTrace = prepare;
    compat.dispose();
  }
});

test('install is idempotent and dispose restores the original method', () => {
  const registry = { composedPreset() { return 'deeper-ptc'; } };
  const ctx = { agentPresets: registry };
  const first = installPresetCompat(ctx, opts);
  const second = installPresetCompat(ctx, opts);
  assert.equal(first.owner, true);
  assert.equal(second.owner, false);
  assert.equal(Object.hasOwn(registry, 'composedPreset'), true);
  first.dispose();
  assert.equal(registry.composedPreset(), 'deeper-ptc');
});

test('the patch stays installed while another mount is alive and the last dispose restores it', () => {
  const original = () => 'deeper-ptc';
  const registry = { composedPreset: original };
  const ctx = { agentPresets: registry };
  const first = installPresetCompat(ctx, opts);
  const second = installPresetCompat(ctx, opts);
  const patched = registry.composedPreset;
  assert.notEqual(patched, original);
  first.dispose();
  assert.equal(registry.composedPreset, patched, 'disposing the owner hands the patch to the other mount');
  second.dispose();
  assert.equal(registry.composedPreset, original, 'the last mount restores the original method');
});

test('creative preset loading never consults composedPreset', async () => {
  let called = false;
  const registry = {
    composedPreset() { called = true; throw new Error('creative loading must not use composedPreset'); },
    async list() { return [{ id: 'future', name: '创造模式' }]; },
    async readDocument(id) {
      assert.equal(id, 'future');
      return { content: '- id: tool-added\n  name: "@someone/renamed"\n' };
    },
  };
  const loaded = await loadCreativePreset(registry);
  assert.equal(called, false);
  assert.deepEqual(loaded.plugins, [{ id: 'tool-added', name: '@someone/renamed' }]);
});

test('diagnostics go to the installing plugin\'s logger, never to a fixed file path', async () => {
  const { installPresetCompat } = await import('../lib/preset/preset-compat.mjs');
  const lines = [];
  const registry = { composedPreset: () => 'ptc' };
  const compat = installPresetCompat({ agentPresets: registry, logger: { debug: (...args) => lines.push(args.join(' ')) } }, { enabled: true });
  compat.dispose();
  assert.ok(lines.some(line => line.includes('installed')), 'the install is logged through the host logger');
  const source = (await import('node:fs')).readFileSync(new URL('../lib/preset/preset-compat.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /appendFileSync|[A-Z]:[\\/]Users/u);
});
