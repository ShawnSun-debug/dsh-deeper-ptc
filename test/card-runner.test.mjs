import assert from 'node:assert/strict';
import test from 'node:test';
import { runCardCommand } from '../lib/cards/card-runner.mjs';
import { deriveDeepPtc, environmentText, normalizeDisabledShellTools } from '../lib/preset/model.mjs';
import { touchesExecution } from '../lib/preset/preset-health.mjs';
import snapshot from '../lib/preset/preset.json' with { type: 'json' };

test('card commands enter the host pipeline with the owning session and obey the outcome', async () => {
  const agent = { id: 'existing-wsl-session' };
  const signal = new AbortController().signal;
  const invocation = { agent, signal, commandId: 'button-1', command: 'pwd', description: 'Show working directory' };
  let names = ['bash'];
  const ctx = { tools: { definitions(scope) { assert.equal(scope, agent); return names.map(name => ({ name })); } } };
  let result = { value: { kind: 'foreground', exitCode: 0 } };
  class ToolExecutionPipeline {
    constructor(context, source) {
      assert.equal(context, ctx);
      assert.equal(typeof source?.get, 'function');
    }
  }
  const load = async () => ({
    ToolExecutionPipeline,
    executeToolBatch: async (input, pipeline) => {
      assert.ok(pipeline instanceof ToolExecutionPipeline);
      assert.equal(input.agent, agent);
      assert.equal(input.signal, signal);
      assert.equal(input.calls[0].name, 'bash');
      assert.deepEqual(JSON.parse(input.calls[0].arguments), {
        command: 'pwd', description: 'Show working directory', timeoutMs: 30_000,
      });
      return { results: [{ result }] };
    },
  });
  assert.deepEqual(await runCardCommand(ctx, invocation, load), { command: 'ok' });
  result = { isError: true, error: { message: 'Permission declined' } };
  await assert.rejects(runCardCommand(ctx, invocation, load), /Permission declined/u);
  result = { value: { kind: 'promoted', jobId: 'job-4' } };
  assert.deepEqual(await runCardCommand(ctx, invocation, load), { command: 'background', jobId: 'job-4' });
  names = ['bash', 'pwsh'];
  await assert.rejects(runCardCommand(ctx, invocation, load), /single active Harness shell tool/u);
});

test('disabledShellTools hides the Deeper PTC shell tool row (#23)', () => {
  assert.deepEqual(normalizeDisabledShellTools([' PWSH ', 'powershell', 'fish', 3]), ['pwsh']);
  assert.deepEqual(normalizeDisabledShellTools(undefined), []);
  const terminal = preset => {
    let found;
    const visit = rows => rows.forEach(row => { if (row.name === 'dsh-deeper-ptc/terminal') found = row; if (row.group) visit(row.config); });
    visit(preset.plugins);
    return found;
  };
  const instructions = preset => preset.plugins.find(row => row.group)?.config.find(row => row.id === 'execution-instructions');
  const shown = deriveDeepPtc(snapshot, { environment: 'powershell' }, 'win32');
  assert.equal(terminal(shown.preset).disabled, undefined, 'an empty list changes nothing');
  const hidden = deriveDeepPtc(snapshot, { environment: 'powershell', disabledShellTools: ['pwsh'] }, 'win32');
  assert.equal(terminal(hidden.preset).disabled, true);
  assert.equal(hidden.report.disabledShellTool, 'pwsh');
  assert.equal(instructions(hidden.preset).config.shellToolHidden, true);
  // Another kind in the list does not touch the active shell.
  assert.equal(terminal(deriveDeepPtc(snapshot, { environment: 'powershell', disabledShellTools: ['bash'] }, 'win32').preset).disabled, undefined);
  // A disabled official row stays disabled.
  const official = structuredClone(snapshot);
  const visit = rows => rows.forEach(row => { if (row.id === 'tool-pwsh') row.disabled = true; if (row.group) visit(row.config); });
  visit(official.plugins);
  assert.equal(terminal(deriveDeepPtc(official, { environment: 'powershell' }, 'win32').preset).disabled, true);
  assert.match(environmentText('powershell', '', '', 'win32', true), /disabled by configuration/u);
  assert.doesNotMatch(environmentText('powershell', '', '', 'win32'), /disabled by configuration/u);
});

test('safe mode keeps the selected shell unless the execution rows failed', () => {
  const hasMapped = preset => JSON.stringify(preset.plugins).includes('dsh-deeper-ptc/executor');
  const kept = deriveDeepPtc(snapshot, { environment: 'wsl', wslDistribution: 'Ubuntu', safeMode: true, safeKeepsExecution: true, safeModeReason: 'tool-jobs (x): boom' }, 'win32');
  assert.ok(hasMapped(kept.preset), 'WSL stays selected');
  assert.equal(kept.report.environment, 'wsl');
  assert.match(kept.preset.description, /Safe mode: tool-jobs/u);
  assert.ok(!JSON.stringify(kept.preset.plugins).includes('dsh-deeper-ptc/guard'), 'the rest of Deeper PTC stays off');
  assert.ok(!JSON.stringify(kept.preset.plugins).includes('dsh-deeper-ptc/jobs-tool'));
  const official = deriveDeepPtc(snapshot, { environment: 'wsl', safeMode: true }, 'win32');
  assert.ok(!hasMapped(official.preset));
  assert.equal(official.report.environment, 'official');
  assert.ok(touchesExecution('executor (dsh-deeper-ptc/executor): cannot load'));
  assert.ok(touchesExecution('execution (cordis:group): never started'));
  assert.ok(touchesExecution('tool-bash (dsh-deeper-ptc/terminal): boom'));
  assert.ok(!touchesExecution('tool-jobs (dsh-deeper-ptc/jobs-tool): boom'));
  assert.ok(!touchesExecution('reachability (dsh-deeper-ptc/guard): boom'));
});

test('card commands accept the bundled fl_bash tool result shape', async () => {
  const agent = { id: 'fl-bash-session' };
  const invocation = { agent, signal: new AbortController().signal, commandId: 'button-2', command: 'echo ok', description: 'Say ok' };
  let result = { value: { exitCode: 0, stdout: 'ok\n', stderr: '', timedOut: false, truncated: false } };
  const ctx = { tools: { definitions(scope) { assert.equal(scope, agent); return [{ name: 'fl_bash' }]; } } };
  let seen;
  const load = async () => ({
    ToolExecutionPipeline: class {},
    executeToolBatch: async input => {
      assert.equal(input.calls[0].name, 'fl_bash');
      seen = JSON.parse(input.calls[0].arguments);
      return { results: [{ result }] };
    },
  });
  assert.deepEqual(await runCardCommand(ctx, invocation, load), { command: 'ok' });
  assert.deepEqual(seen, { command: 'echo ok', description: 'Say ok', timeoutMs: 30_000 });
  result = { value: { exitCode: 3, stderr: 'first line\nsecond line', timedOut: false } };
  await assert.rejects(runCardCommand(ctx, invocation, load), /first line/u);
  result = { value: { exitCode: 124, stderr: '', timedOut: true } };
  await assert.rejects(runCardCommand(ctx, invocation, load), /cancelled or timed out/u);
});
