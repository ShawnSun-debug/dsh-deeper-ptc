import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDiagnosis } from '../lib/preset/preset-health.mjs';
import { deriveDeepPtc, presetDescription, PRESET_META } from '../lib/preset/model.mjs';
import snapshot from '../lib/preset/preset.json' with { type: 'json' };

test('only failed rows count against the preset; waiting rows are kept', () => {
  assert.deepEqual(classifyDiagnosis(undefined), { failed: [], pending: [] });
  const waiting = 'reachability (dsh-deeper-ptc/guard): waiting for tools, systemPrompt';
  assert.deepEqual(classifyDiagnosis(waiting), { failed: [], pending: [waiting] });
  const failed = 'tool-jobs (dsh-deeper-ptc/jobs-tool): Cannot find module x';
  const never = 'execution (cordis:group): never started';
  assert.deepEqual(classifyDiagnosis(`${failed}\n${waiting}\r\n${never}\n`), { failed: [failed, never], pending: [waiting] });
});

test('the published name and description are language-neutral status text', () => {
  assert.equal(PRESET_META.name, 'deeper-ptc');
  assert.equal(presetDescription({ kind: 'environment', environment: 'powershell' }), 'deeper-ptc · PowerShell');
  assert.equal(presetDescription({ kind: 'environment', environment: 'wsl', distribution: 'Ubuntu' }), 'deeper-ptc · WSL (Ubuntu)');
  assert.equal(presetDescription({ kind: 'environment', environment: 'zsh', distribution: 'Ubuntu' }), 'deeper-ptc · Zsh');
  assert.equal(presetDescription({ kind: 'official' }), 'deeper-ptc · 官方 Shell Official shell');
  assert.equal(presetDescription({ kind: 'safe' }), 'deeper-ptc · 安全模式 Safe mode');
  assert.equal(presetDescription({ kind: 'safe', reason: ' a\n b ' }), 'deeper-ptc · 安全模式 Safe mode: a b');
  assert.ok(presetDescription({ kind: 'safe', reason: 'x'.repeat(900) }).length < 450);
});

test('safe mode publishes its reason', () => {
  const { preset } = deriveDeepPtc(snapshot, { environment: 'powershell', safeMode: true, safeModeReason: 'tool-jobs (m): boom' }, 'win32');
  assert.equal(preset.description, 'deeper-ptc · 安全模式 Safe mode: tool-jobs (m): boom');
});
