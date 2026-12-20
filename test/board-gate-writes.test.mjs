// Issue 02: while a card waits for the user or a lasting hold is in force, every board action that
// changes something is refused (board list/get stay read-only). The pre-confirmation whitelist is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isMutating } from '../lib/interaction/mutating.mjs';
import { CARD_WAITS, installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';
import { HELD, advancesWork, installExecutionGate } from '../lib/tasks/execution-control.mjs';
import { PENDING, installConfirmGate, pushesWork } from '../lib/tasks/task-gate.mjs';
import { PRE_CARD, READ_ONLY, REFUSED, unconfirmedAccess } from '../lib/interaction/unconfirmed-policy.mjs';
import { TASK_EVENT, blankTask, foldTask, records } from '../lib/tasks/task-state.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const WRITES = ['post', 'claim', 'update', 'release', 'complete', 'reopen', 'delete'];
const READS = ['list', 'get'];
const GOALS = [
  { id: 'G1', section: 'goal', text: 'Gate board writes' },
  { id: 'A1', section: 'acceptance', text: 'Tests pass' },
];
const allow = () => ({ kind: 'allow' });

function taskLog() {
  let seq = 0;
  let state = blankTask();
  return {
    record: record => { seq += 1; state = foldTask(state, { type: TASK_EVENT, data: record, seq }); return seq; },
    state: () => state,
  };
}

function awaitingGate() {
  const listeners = new Map();
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {}; }, effect() {}, logger: { debug() {} } };
  const outbox = createOutbox({ awaiting: () => true });
  installGate(ctx, { awaiting: () => true, busy: () => false, applies: () => true, outbox, pollMs: 100000 });
  const pre = listeners.get('tools/pre-execute');
  return (name, args = {}) => pre({ name, arguments: args, agent: { id: 'a1', session } }, allow);
}

function holdGate(task) {
  const listeners = new Map();
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {}; } };
  installExecutionGate(ctx, { applies: () => true, tasks: { api: { enabled: () => true, read: () => task } } });
  const pre = listeners.get('tools/pre-execute');
  return (name, args = {}) => pre({ name, arguments: args, agent: { session } }, allow);
}

function confirmGate(task) {
  const listeners = new Map();
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {}; } };
  installConfirmGate(ctx, { applies: () => true, tasks: { api: { enabled: () => true, read: () => task } } });
  const pre = listeners.get('tools/pre-execute');
  return (name, args = {}) => pre({ name, arguments: args, agent: { session } }, allow);
}

test('isMutating treats only board list/get as read-only', () => {
  for (const action of READS) assert.equal(isMutating('board', { action, id: 'T1' }), false, `board ${action}`);
  for (const action of WRITES) assert.equal(isMutating('board', { action, id: 'T1', expected: 1 }), true, `board ${action}`);
  for (const action of ['made-up', 'LIST', 'get ', '', undefined, null, 42]) {
    assert.equal(isMutating('board', { action }), true, `board action ${String(action)}`);
  }
  assert.equal(isMutating('board', {}), true, 'a board call without an action changes state');
  assert.equal(isMutating('board'), true, 'a board call without arguments changes state');
  assert.equal(isMutating('board', null), true);
  assert.equal(isMutating('read', {}), false, 'known read-only tools stay read-only');
  assert.equal(isMutating('bash', {}), true, 'known work tools stay mutating');
});

test('pushesWork and advancesWork follow isMutating for the board', () => {
  for (const action of READS) {
    assert.equal(pushesWork('board', { action }), false, `pushesWork board ${action}`);
    assert.equal(advancesWork('board', { action }), false, `advancesWork board ${action}`);
  }
  for (const action of [...WRITES, 'made-up']) {
    assert.equal(pushesWork('board', { action }), true, `pushesWork board ${action}`);
    assert.equal(advancesWork('board', { action }), true, `advancesWork board ${action}`);
  }
});

test('while a card awaits the user, the card gate refuses every board write and lets list/get through', () => {
  const at = awaitingGate();
  for (const action of WRITES) {
    const decision = at('board', { action, id: 'T1', expected: 1 });
    assert.equal(decision.kind, 'deny', `board ${action}`);
    assert.equal(decision.reason, CARD_WAITS, `board ${action} reason`);
  }
  for (const args of [{ action: 'made-up' }, { action: undefined }, {}]) {
    const decision = at('board', args);
    assert.equal(decision.kind, 'deny', `board ${JSON.stringify(args)}`);
    assert.equal(decision.reason, CARD_WAITS);
  }
  for (const action of READS) {
    assert.deepEqual(at('board', { action, id: 'T1' }), { kind: 'allow' }, `board ${action}`);
  }
  assert.equal(at('read', { file_path: 'x' }).kind, 'allow', 'other read-only tools stay open');
});

test('while the user holds execution, the hold gate refuses every board write and lets list/get through', () => {
  const l = taskLog();
  l.record(records.confirm(GOALS, 'new'));
  const before = holdGate(l.state());
  for (const action of WRITES) {
    assert.equal(before('board', { action, id: 'T1', expected: 1 }).kind, 'allow', `without a hold board ${action}`);
  }
  l.record(records.hold({ source: 'panel', reason: 'wait' }));
  const at = holdGate(l.state());
  for (const action of WRITES) {
    const decision = at('board', { action, id: 'T1', expected: 1 });
    assert.equal(decision.kind, 'deny', `board ${action}`);
    assert.equal(decision.reason, HELD, `board ${action} reason`);
  }
  for (const args of [{ action: 'made-up' }, { action: undefined }, {}]) {
    const decision = at('board', args);
    assert.equal(decision.kind, 'deny', `board ${JSON.stringify(args)}`);
    assert.equal(decision.reason, HELD);
  }
  for (const action of READS) {
    assert.deepEqual(at('board', { action, id: 'T1' }), { kind: 'allow' }, `board ${action}`);
  }
  assert.equal(at('read', { file_path: 'x' }).kind, 'allow', 'other read-only tools stay open');
});

test('before the task card is confirmed the board whitelist is unchanged', () => {
  assert.equal(unconfirmedAccess('board', { action: 'list' }), READ_ONLY);
  assert.equal(unconfirmedAccess('board', { action: 'get', id: 'T1' }), READ_ONLY);
  assert.equal(unconfirmedAccess('board', { action: 'claim', id: 'T1' }), PRE_CARD);
  for (const action of ['post', 'update', 'release', 'complete', 'reopen', 'delete', 'made-up']) {
    assert.equal(unconfirmedAccess('board', { action }), REFUSED, `board ${action}`);
  }
  assert.equal(unconfirmedAccess('board', {}), REFUSED);

  const l = taskLog();
  l.record(records.draft({ items: GOALS, next: { G: 2, C: 1, A: 2, K: 1 } }, []));
  const at = confirmGate(l.state());
  assert.equal(at('board', { action: 'claim', id: 'T1' }).kind, 'allow', 'claim stays open before confirmation');
  for (const action of READS) assert.equal(at('board', { action, id: 'T1' }).kind, 'allow', `board ${action}`);
  for (const action of ['post', 'update', 'release', 'complete', 'reopen', 'delete', 'made-up']) {
    const decision = at('board', { action, id: 'T1' });
    assert.equal(decision.kind, 'deny', `board ${action}`);
    assert.equal(decision.reason, PENDING.replace('blocked_tool: (unspecified)', 'blocked_tool: board'), `board ${action} reason`);
  }
  assert.equal(at('board', {}).kind, 'deny');
});
