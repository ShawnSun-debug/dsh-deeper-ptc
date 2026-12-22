// The runtime refuses a run_code program that changes something outside the conversation while the
// task card allows no work or the user paused execution (lib/environment/program-effects.mjs,
// lib/environment/guard.mjs, lib/tasks/task-gate.mjs, lib/environment/rules.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { programSideEffectIssue } from '../lib/environment/program-effects.mjs';
import { reachabilityGuard } from '../lib/environment/rules.mjs';
import { apply } from '../lib/environment/guard.mjs';
import { TASK_EVENT, blankTask, foldTask, records } from '../lib/tasks/task-state.mjs';
import { taskRuntime } from '../lib/tasks/task-tool.mjs';

const CONFIG = { foregroundSeconds: 30, maxPollsPerProgram: 3, maxQuestionSeconds: 300 };

test('a program that changes something by itself is found; tool calls and pure work are not', () => {
  const found = [
    "const fs = require('node:fs');",
    "import { readFileSync } from 'node:fs/promises';",
    "const cp = require('child_process');",
    "await import('node:worker_threads');",
    "await import('node:net');",
    "eval('1 + 1');",
    "const fn = new Function('return 1');",
    "await import('./helper.mjs');",
  ];
  for (const code of found) assert.ok(programSideEffectIssue(code), code);
  const allowed = [
    'return 1 + 2;',
    'await tools.read({ file_path: "a" });',
    'await tools.bash({ command: "ls", description: "list" });',
    'const note = "node:fs is a module name in a sentence";',
    'const parts = "from the docs".split(" ");',
  ];
  for (const code of allowed) assert.equal(programSideEffectIssue(code), undefined, code);
});

test('the reachability guard refuses a side-effecting program only while execution is blocked', () => {
  const guard = reachabilityGuard(CONFIG, () => undefined, undefined, { sideEffectsBlocked: session => session?.blocked === true });
  const call = (code, blocked) => ({ name: 'run_code', arguments: { code }, agent: { session: { id: 's1', blocked } } });
  assert.match(guard(call("await import('node:fs')", true)) ?? '', /side effects/u);
  assert.equal(guard(call("await import('node:fs')", false)), undefined, 'a confirmed card allows it');
  assert.equal(guard(call('await tools.read({ file_path: "a" })', true)), undefined, 'a nested tool call is gated one by one');
  assert.equal(guard(call('return 1', true)), undefined, 'a program that only computes runs');
  const failing = reachabilityGuard(CONFIG, () => undefined, undefined, { sideEffectsBlocked: () => { throw new Error('no state'); } });
  assert.equal(failing(call("await import('node:fs')", true)), undefined, 'an unreadable state allows the call');
});
test('the installed guard reads the real task card: a pending card refuses, a confirmed one allows', () => {
  const prior = taskRuntime.api;
  const guards = [];
  const ctx = { logger: { warn() {} }, tools: { guard: fn => guards.push(fn) }, systemPrompt: { section: () => () => {} }, get: () => undefined };
  try {
    let state = foldTask(blankTask(), { type: TASK_EVENT, seq: 1, data: records.draft({ items: [{ id: 'G1', section: 'goal', text: 'x' }], next: {} }, []) });
    taskRuntime.api = { enabled: () => true, read: () => state, async append() {} };
    apply(ctx, {});
    assert.equal(guards.length, 1, 'one guard is installed');
    const exec = { name: 'run_code', arguments: { code: "await import('node:fs')" }, agent: { session: { id: 's1', header: { agentPreset: 'deeper-ptc' } } } };
    assert.match(String(guards[0](exec)), /side effects/u, 'a pending card refuses the program');
    state = foldTask(blankTask(), { type: TASK_EVENT, seq: 1, data: records.confirm([{ id: 'G1', section: 'goal', text: 'x' }], 'new') });
    assert.equal(guards[0](exec), undefined, 'a confirmed card allows the program');
    const other = { ...exec, agent: { session: { id: 's2', header: { agentPreset: 'standard' } } } };
    assert.equal(guards[0](other), undefined, 'a conversation outside Deeper PTC is untouched');
    assert.equal(guards[0]({ ...exec, arguments: { code: 'await tools.read({ file_path: "a" })' } }), undefined, 'a tool call stays the gate\'s business');
  } finally { taskRuntime.api = prior; }
});

