// The persona source end to end through buildPreset: what a conversation gets for its prompt, and the
// one warning a broken document costs. The virtual DSH does not persist plugin warnings, so the host
// logger is the observable here.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import snapshot from '../lib/preset/preset.json' with { type: 'json' };
import { FUSION_PERSONA, personaSourcePath } from '../lib/preset/persona-source.mjs';
import { buildPreset } from '../lib/preset/preset-build.mjs';

const dir = mkdtempSync(join(tmpdir(), 'dpt-persona-build-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name, text) => { const path = join(dir, name); writeFileSync(path, text, 'utf8'); return path; };
const bundled = snapshot.plugins.find(row => row.id === 'persona' || row.name === '@deepseek-ai/dsh-persona').config;
// The derivation rejects a shell the host cannot run: PowerShell only exists on Windows.
const nativeEnvironment = process.platform === 'win32' ? 'powershell' : process.platform === 'darwin' ? 'zsh' : 'bash';

// Every setting the derivation reads, without a Cordis config object.
function stubConfig(overrides = {}) {
  const settings = { environment: nativeEnvironment, wslDistribution: '', shellExecutable: '', foregroundSeconds: 30,
    toolCompatibility: true, toolPreferences: [], compactToolCatalog: true, disabledShellTools: [], toolOverrides: [], ...overrides };
  return new Proxy({}, { get: (_target, key) => ({ get: () => settings[key] }) });
}

function stubHost(warnings) {
  return {
    logger: { info() {}, warn: (...args) => warnings.push(args.map(String).join(' ')), error() {}, debug() {} },
    agentPresets: {
      readDocument: async () => { throw new Error('no document in this test'); },
      register: async () => () => {},
      compositionInventory: async () => [],
    },
  };
}

const health = { safeMode: false, reason: '', keepsExecution: false };
const personaRow = preset => preset.plugins.find(row => row.id === 'persona' || row.name === '@deepseek-ai/dsh-persona');

test('a broken persona document costs one warning and the preset still builds on the bundled text', async () => {
  const warnings = [];
  const broken = file('broken-build.json', '{ "suffix": ');
  const config = stubConfig({ personaSource: broken });
  const first = personaRow(await buildPreset(stubHost(warnings), config, { ...health }));
  assert.equal(first.config.suffix, bundled.suffix, 'the bundled persona is used');
  assert.equal(first.config.prefix, bundled.prefix);
  const personaLines = warnings.filter(line => /persona source/u.test(line));
  assert.equal(personaLines.length, 1, 'exactly one warning: ' + JSON.stringify(warnings));
  assert.match(personaLines[0], /is not valid JSON/u);

  // A second build for the same problem stays quiet: presets are rebuilt on every settings change.
  await buildPreset(stubHost(warnings), config, { ...health });
  assert.equal(warnings.filter(line => /persona source/u.test(line)).length, 1, 'no repeated warning');
});

test('a readable persona document reaches the preset without a warning', async () => {
  const warnings = [];
  const path = file('good-build.json', '{"suffix":"FUSED SUFFIX"}');
  const preset = await buildPreset(stubHost(warnings), stubConfig({ personaSource: path }), { ...health });
  const row = personaRow(preset);
  assert.equal(row.config.suffix, 'FUSED SUFFIX');
  assert.equal(row.config.prefix, bundled.prefix);
  assert.equal(warnings.filter(line => /persona source/u.test(line)).length, 0);
});

test('the shipped fusion persona is the default, and the switch restores the bundled one', async () => {
  const fusion = JSON.parse((await import('node:fs')).readFileSync(FUSION_PERSONA, 'utf8'));
  const on = personaRow(await buildPreset(stubHost([]), stubConfig({}), { ...health }));
  assert.equal(on.config.suffix, fusion.suffix.trim(), 'a new conversation gets the fusion persona');
  assert.equal(on.config.prefix, fusion.prefix);

  const off = personaRow(await buildPreset(stubHost([]), stubConfig({ personaFusion: false }), { ...health }));
  assert.equal(off.config.suffix, bundled.suffix, 'turning the switch off restores the bundled text');
  assert.equal(off.config.prefix, bundled.prefix);
});

test('a configured persona source wins over the shipped fusion file', () => {
  assert.equal(personaSourcePath({ personaSource: 'D:/x.json', personaFusion: true }), 'D:/x.json');
  assert.equal(personaSourcePath({ personaSource: '  ', personaFusion: true }), FUSION_PERSONA);
  assert.equal(personaSourcePath({ personaSource: '', personaFusion: false }), '');
});

test('the powershell environment builds the persona preset on Windows',
  { skip: process.platform !== 'win32' && 'PowerShell is only available on Windows' }, async () => {
    const warnings = [];
    const preset = await buildPreset(stubHost(warnings),
      stubConfig({ environment: 'powershell', personaFusion: false }), { ...health });
    const row = personaRow(preset);
    assert.equal(row.config.suffix, bundled.suffix);
    assert.equal(row.config.prefix, bundled.prefix);
    assert.equal(warnings.filter(line => /persona source/u.test(line)).length, 0);
  });
