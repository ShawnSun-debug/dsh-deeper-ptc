import assert from 'node:assert/strict';
import test from 'node:test';
import { promptDifferences } from '../scripts/contract.mjs';

const piece = (title, body) => ['<!-- piece: ' + title + ' -->', '````text', body, '````', ''].join('\n');
const reachability = body => piece('Section deeper-ptc:reachability (guard) — root', body);
const environment = body => piece('Section deeper-ptc:execution-environment (environment) — root', body);

test('cross-platform prompt comparison normalizes platform lines in reachability and execution environment', () => {
  const recorded = reachability('Guard the session.\n- A foreground command running > 30 s or on a user message moves to a background job by itself (early = reply to user).\nKeep it short.');
  const current = reachability('Guard the session.\n- fl_bash executes commands directly and has no background mode (bounded by timeoutMs); split long work.\nKeep it short.');
  assert.deepEqual(promptDifferences(recorded, current, { crossPlatform: true }), []);
  assert.deepEqual(promptDifferences(environment('Execution environment: Windows PowerShell'), environment('Execution environment: Linux Bash'), { crossPlatform: true }), []);
});

test('cross-platform prompt comparison still catches non-platform wording drift in reachability', () => {
  const recorded = reachability('Guard the session.\nConfirm the shell is ready before long work.');
  const current = reachability('Guard the session.\nConfirm the shell before long work.');
  assert.deepEqual(promptDifferences(recorded, current, { crossPlatform: true }), [
    'prompt piece changed: Section deeper-ptc:reachability (guard) — root',
  ]);
});

test('same-platform prompt comparison keeps platform text strict while normalizing machine facts', () => {
  assert.deepEqual(promptDifferences(environment('Execution environment: Linux Bash'), environment('Execution environment: Windows PowerShell')), [
    'prompt piece changed: Section deeper-ptc:execution-environment (environment) — root',
  ]);
  const env = text => piece('Section deeper-ptc:env-context (index) — root', text);
  assert.deepEqual(promptDifferences(env('- 系统：linux\n- 硬件：8GB'), env('- 系统：windows\n- 硬件：16GB')), []);
});
