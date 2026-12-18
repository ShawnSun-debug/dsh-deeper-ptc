import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import template from '../lib/preset/preset.json' with { type: 'json' };
import {
  availableEnvironments, assertExecutionPolicy, configuredPreset, deriveDeepPtc, environmentText, normalizeDistribution,
  PRESET_META, resolveEnvironment, shellArgv, SHELL_ROWS, supportsFlBash,
} from '../lib/preset/model.mjs';
import { isMutating } from '../lib/interaction/mutating.mjs';
import { unconfirmedAccess, REFUSED } from '../lib/interaction/unconfirmed-policy.mjs';
import { presetLifecycle } from '../lib/core/lifecycle.mjs';
import { assertDerivation, check } from '../scripts/check.mjs';
import { loadOfficialPreset, parseOfficialPreset } from '../lib/preset/upstream.mjs';

test('auto selects fl_bash on Windows x64 and keeps the native defaults elsewhere', () => {
  assert.equal(resolveEnvironment('auto', 'win32', 'x64'), 'fl-bash');
  assert.equal(resolveEnvironment('auto', 'win32', 'arm64'), 'powershell');
  assert.equal(resolveEnvironment('auto', 'darwin', 'x64'), 'zsh');
  assert.equal(resolveEnvironment('auto', 'linux', 'x64'), 'bash');
  assert.throws(() => resolveEnvironment('wsl', 'darwin'), /unavailable/);
  assert.equal(resolveEnvironment('bash', 'win32'), 'bash');
  assert.throws(() => resolveEnvironment('fl-bash', 'win32', 'arm64'), /unavailable/);
  assert.throws(() => resolveEnvironment('fl-bash', 'linux', 'x64'), /unavailable/);
  assert.throws(() => resolveEnvironment('unknown', 'win32'), /unavailable/);
  assert.equal(supportsFlBash('win32', 'x64'), true);
  assert.equal(supportsFlBash('win32', 'arm64'), false);
  assert.ok(availableEnvironments('win32', 'x64').includes('fl-bash'));
  assert.equal(availableEnvironments('win32', 'arm64').includes('fl-bash'), false);
});

test('fl-bash is the Windows x64 default execution environment with its own tool row', () => {
  const { preset, report } = deriveDeepPtc(template, { environment: 'auto', hostArch: 'x64' }, 'win32');
  assert.equal(report.environment, 'fl-bash');
  const group = preset.plugins.find(row => row.id === 'execution');
  assert.deepEqual(group.isolate, { shell: true, deepPtcCardShell: true });
  assert.equal(group.config.some(row => row.name === 'dsh-deeper-ptc/executor' || row.name === 'dsh-deeper-ptc/terminal'), false);
  const tool = group.config.find(row => row.name === 'dsh-deeper-ptc/fl-bash');
  assert.deepEqual(tool.config, { enabled: true });
  assert.equal(group.config.find(row => row.id === 'execution-instructions').config.environment, 'fl-bash');
  assert.equal(preset.plugins.some(row => row.id === 'tool-pwsh' || row.id === 'tool-bash'), false, 'official shell rows are replaced');
  assert.equal(preset.plugins.find(row => row.name === 'dsh-deeper-ptc/guard').config.flBash, true);
  assert.match(environmentText('fl-bash'), /Use the fl_bash tool/u);
  assert.deepEqual(report.replacedShellRows.sort(), ['tool-bash (@deepseek-ai/dsh-tool-bash)', 'tool-pwsh (@deepseek-ai/dsh-tool-pwsh)']);

  const manual = deriveDeepPtc(template, { environment: 'powershell', hostArch: 'x64' }, 'win32');
  assert.ok(manual.preset.plugins.find(row => row.id === 'execution').config.some(row => row.name === '@deepseek-ai/dsh-pwsh-sandbox'));
  const arm = deriveDeepPtc(template, { environment: 'auto', hostArch: 'arm64' }, 'win32');
  assert.equal(arm.report.environment, 'powershell');
  assert.equal(arm.preset.plugins.some(row => JSON.stringify(row).includes('dsh-deeper-ptc/fl-bash')), false);
  assert.equal(arm.preset.plugins.find(row => row.name === 'dsh-deeper-ptc/guard').config.flBash, undefined);
  assert.equal(isMutating('fl_bash', { command: 'echo hi' }), true);
  assert.equal(unconfirmedAccess('fl_bash', { command: 'echo hi' }), REFUSED);
});

test('WSL keeps command text and host cwd as distinct argv, including spaces and quotes', () => {
  const spec = { workdir: 'C:\\project with spaces\\中文', command: 'printf "%s\\n" "$HOME"; echo \'hello\'' };
  assert.deepEqual(shellArgv('wsl', spec, ' Ubuntu ', 'win32'),
    ['wsl.exe', '--distribution', 'Ubuntu', '--cd', spec.workdir, '--exec', 'bash', '-lc', spec.command]);
  assert.deepEqual(shellArgv('wsl', spec, '', 'win32').slice(0, 2), ['wsl.exe', '--cd']);
  assert.throws(() => normalizeDistribution('Ubuntu\nother'), /control/);
  assert.throws(() => normalizeDistribution(' --exec'), /dash/);
});

test('WSL fails before execution in confined or missing policies', () => {
  assertExecutionPolicy('wsl', { mode: 'danger-full-access' });
  for (const mode of ['read-only', 'workspace-write', 'unknown'])
    assert.throws(() => assertExecutionPolicy('wsl', { mode }), /No command was executed/);
  assert.throws(() => assertExecutionPolicy('wsl'), /No command was executed/);
  assert.doesNotThrow(() => assertExecutionPolicy('zsh', { mode: 'workspace-write' }));
});

test('native Windows Bash maps an explicit executable and retains official rows without one', () => {
  const exe = 'C:/Program Files/dsh-ops/niubash/winuxcmd/bin/bash.exe';
  const spec = { command: 'printf "%s" "$PWD"', workdir: 'C:/workspace' };
  const { preset, report } = deriveDeepPtc(template, {
    environment: 'bash', shellExecutable: exe, pluginLab: true,
    creativePlugins: template.plugins.filter(row => SHELL_ROWS.ids.includes(row.id)),
  }, 'win32');
  const group = preset.plugins.find(row => row.id === 'execution');
  assert.equal(group.config[0].config.shellExecutable, exe);
  assert.equal(group.config[1].config.upstream, '@deepseek-ai/dsh-tool-bash');
  assert.equal(preset.plugins.some(row => row.id === 'tool-pwsh'), false);
  assert.equal(report.environment, 'bash');
  assert.deepEqual(shellArgv('bash', spec, '', 'win32', exe), [exe, '-c', spec.command]);
  assert.throws(() => assertExecutionPolicy('bash', { mode: 'workspace-write' }, 'win32'), /No command was executed/);
  assert.doesNotThrow(() => assertExecutionPolicy('bash', { mode: 'danger-full-access' }, 'win32'));

  const fallback = deriveDeepPtc(template, { environment: 'bash' }, 'win32');
  assert.equal(fallback.report.environment, 'official');
  assert.deepEqual(fallback.report.replacedShellRows, []);
  assert.ok(fallback.preset.plugins.some(row => row.id === 'tool-pwsh'));
});

test('macOS Zsh uses an explicit native binary and preserves source literally', () => {
  const spec = { command: 'print -r -- "$ZSH_VERSION"', workdir: '/tmp/project' };
  assert.deepEqual(shellArgv('zsh', spec, '', 'darwin'), ['/bin/zsh', '-lc', spec.command]);
  assert.deepEqual(shellArgv('zsh', spec, '', 'linux'), ['zsh', '-lc', spec.command]);
});

test('environment selection isolates executors and leaves every other official tool intact', () => {
  const before = structuredClone(template);
  const upstream = loadOfficialPreset({ presetPath: new URL('fixtures/ptc-0.2.2-rc.1.patch.yml', import.meta.url) }).preset;
  for (const platform of ['win32', 'darwin', 'linux']) for (const environment of availableEnvironments(platform, 'x64')) {
    const shellExecutable = platform === 'win32' && environment === 'bash' ? 'C:/niubash/bash.exe' : '';
    const preset = configuredPreset(upstream, { environment, wslDistribution: 'Ubuntu', shellExecutable, hostArch: 'x64' }, platform);
    const group = preset.plugins.find(row => row.id === 'execution');
    assert.deepEqual(group.isolate, { shell: true, deepPtcCardShell: true });
    assert.equal(group.config.filter(row => row.id.startsWith('tool-')).length, 1);
    if (resolveEnvironment(environment, platform, 'x64') === 'powershell')
      assert.equal(group.config[0].name, '@deepseek-ai/dsh-pwsh-sandbox');
    assert.equal(preset.plugins.some(row => SHELL_ROWS.ids.includes(row.id)), false, 'official shell rows replaced');
  }
  assert.deepEqual(template, before);
});

test('official composition changes are inherited instead of tripping a drift gate', () => {
  const upstream = parseOfficialPreset(readFileSync(new URL('fixtures/ptc-0.2.2-rc.1.patch.yml', import.meta.url), 'utf8'));
  const { preset, report } = deriveDeepPtc(upstream, { environment: 'wsl', wslDistribution: '' }, 'win32');
  assertDerivation(upstream, preset, { environment: 'wsl' });
  assert.equal(JSON.stringify(preset.plugins).includes('dsh-tool-subagent-control/list-agents'), false);
  assert.ok(preset.plugins.some(row => row.name === '@deepseek-ai/dsh-tool-executor-ptc'), 'new official executor inherited');
  assert.deepEqual(report.replacedShellRows.sort(), ['tool-bash (@deepseek-ai/dsh-tool-bash)', 'tool-pwsh (@deepseek-ai/dsh-tool-pwsh)']);
  assert.deepEqual(report.wrapped.sort(), ['tool-ask-user (@deepseek-ai/dsh-tool-ask-user)', 'tool-jobs (@deepseek-ai/dsh-tool-jobs)']);

  const changed = structuredClone(upstream);
  changed.plugins.find(row => row.id === 'tool-web').config.fetch = false;
  changed.plugins.push({ id: 'tool-future', name: '@deepseek-ai/dsh-tool-future' });
  const drifted = deriveDeepPtc(changed, { environment: 'wsl', wslDistribution: '' }, 'win32').preset;
  assert.equal(drifted.plugins.find(row => row.id === 'tool-web').config.fetch, false);
  assert.ok(drifted.plugins.some(row => row.id === 'tool-future'));
  assertDerivation(changed, drifted, { environment: 'wsl' });
});

test('registry updates serialize and retain captured per-session definitions', async () => {
  const live = new Map();
  const retired = [];
  let environment = 'wsl';
  const lifecycle = presetLifecycle(async definition => {
    assert.equal(live.has(definition.id), false);
    live.set(definition.id, definition);
    return async () => { retired.push(definition); live.delete(definition.id); };
  }, () => configuredPreset(template, { environment, wslDistribution: 'Ubuntu' }, 'win32'), () => {});
  await lifecycle.refresh();
  const existingSessionDefinition = live.get('deeper-ptc');
  environment = 'powershell';
  await Promise.all([lifecycle.refresh(), lifecycle.refresh()]);
  assert.equal(live.get('deeper-ptc').plugins.find(row => row.id === 'execution').config[0].name,
    '@deepseek-ai/dsh-pwsh-sandbox');
  assert.equal(existingSessionDefinition.plugins.find(row => row.id === 'execution').config[0].config.environment, 'wsl');
  assert.ok(retired.includes(existingSessionDefinition));
  environment = 'invalid';
  await assert.rejects(lifecycle.refresh(), /unavailable/);
  assert.ok(live.has('deeper-ptc'));
  await lifecycle.dispose();
  assert.equal(live.size, 0);
});

test('teardown during asynchronous registration releases the late definition exactly once', async () => {
  let complete;
  let markStarted;
  let releases = 0;
  const started = new Promise(resolve => { complete = resolve; });
  const registrationStarted = new Promise(resolve => { markStarted = resolve; });
  const lifecycle = presetLifecycle(() => { markStarted(); return started; }, () => ({ id: PRESET_META.id }), () => {});
  const refresh = lifecycle.refresh();
  await registrationStarted;
  const disposal = lifecycle.dispose();
  complete(async () => { releases++; });
  await Promise.all([refresh, disposal]);
  assert.equal(releases, 1);
});

test('a rejected registration restores the last usable preset', async () => {
  let revision = 1;
  let active;
  const lifecycle = presetLifecycle(async definition => {
    if (definition === 2) throw new Error('registration failed');
    active = definition;
    return () => { active = undefined; };
  }, () => revision, () => {});
  await lifecycle.refresh();
  revision = 2;
  await assert.rejects(lifecycle.refresh(), /registration failed/u);
  assert.equal(active, 1);
  revision = 3;
  await lifecycle.refresh();
  assert.equal(active, 3);
  await lifecycle.dispose();
  assert.equal(active, undefined);
});

test('bundled fl_bash 1.0.6 keeps its upstream binary checksum and packaged resources', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.exports['./fl-bash'], './lib/environment/fl-bash.mjs');
  assert.ok(manifest.files.includes('vendor'));
  assert.ok(manifest.files.includes('THIRD_PARTY_NOTICES.md'));
  const expected = readFileSync(new URL('../vendor/win32-x64/flash-sh.exe.sha256', import.meta.url), 'utf8').trim().split(/\s+/u)[0].toLowerCase();
  const actual = createHash('sha256').update(readFileSync(new URL('../vendor/win32-x64/flash-sh.exe', import.meta.url))).digest('hex');
  assert.equal(actual, expected);
  assert.equal(actual, 'dcd36207e32f0fda1b701c24dee946d5d071a976794266f4540526ec1fdd8051');
  for (const name of ['LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md', 'THIRD_PARTY_LICENSE_TEXTS.txt'])
    assert.ok(existsSync(new URL(`../vendor/win32-x64/${name}`, import.meta.url)), name);
  for (const name of ['fl-bash.js', 'fl-bash/standby.js', 'environment/fl-bash.mjs'])
    assert.ok(existsSync(new URL(`../lib/${name}`, import.meta.url)), name);
  const upstream = await import('../lib/fl-bash.js');
  assert.equal(typeof upstream.createPlugin, 'function');
  assert.match(upstream.DEFAULT_BIN.replaceAll('\\', '/'), /vendor\/win32-x64\/flash-sh\.exe$/u);
  const adapter = await import('../lib/environment/fl-bash.mjs');
  assert.equal(typeof adapter.apply, 'function');
  assert.equal(adapter.inject.includes('tools'), true);
});

test('package and verified fixture checks pass', () => {
  const { version } = check();
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
});
