// Verify repeated-denial escalation wiring across confirm, plan-runtime, card-wait and hold gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDenialTracker } from '../lib/tasks/denial-tracker.mjs';
import { installConfirmGate } from '../lib/tasks/task-gate.mjs';
import { installPlanRuntimeGate } from '../lib/plan/plan-runtime.mjs';
import { installGate, CARD_WAITS } from '../lib/interaction/gate.mjs';
import { installExecutionGate, HELD } from '../lib/tasks/execution-control.mjs';
import { blankTask, records } from '../lib/tasks/task-state.mjs';

function makeCtx() {
  const listeners = new Map();
  return {
    on(name, fn) {
      const list = listeners.get(name) ?? [];
      list.push(fn);
      listeners.set(name, list);
      return () => {};
    },
    effect(fn) { return fn?.(); },
    logger: { debug() {} },
    emitPre(exec, next = () => ({ kind: 'allow' })) {
      const fns = listeners.get('tools/pre-execute') ?? [];
      return fns[0](exec, next);
    },
  };
}

test('installConfirmGate escalates on repeated denials and keeps first denial clean', () => {
  const ctx = makeCtx();
  const tracker = createDenialTracker();
  const session = { id: 's-confirm' };
  const state = { ...blankTask(), draft: { v: 1, items: [] } };
  installConfirmGate(ctx, {
    applies: () => true,
    enabled: () => true,
    tasks: { api: { read: () => state } },
    tracker,
  });

  const first = ctx.emitPre({ name: 'bash', arguments: { command: 'ls' }, agent: { session } });
  const second = ctx.emitPre({ name: 'bash', arguments: { command: 'ls' }, agent: { session } });
  assert.equal(first.kind, 'deny');
  assert.doesNotMatch(first.reason, /REPEATED_DENIAL/u);
  assert.match(second.reason, /REPEATED_DENIAL #2 \(TASK_UNCONFIRMED\)/u);
});

test('installPlanRuntimeGate escalates repeated unapproved propose calls', () => {
  const ctx = makeCtx();
  const tracker = createDenialTracker();
  const session = { id: 's-plan' };
  installPlanRuntimeGate(ctx, {
    enabled: () => true,
    applies: () => true,
    plans: () => ({ status: 'none' }),
    tracker,
  });

  const exec = { name: 'task', arguments: { action: 'propose' }, agent: { session } };
  const first = ctx.emitPre(exec);
  const second = ctx.emitPre(exec);
  assert.doesNotMatch(first.reason, /REPEATED_DENIAL/u);
  assert.match(second.reason, /REPEATED_DENIAL #2 \(PLAN_UNAPPROVED\)/u);
});

test('installGate and installExecutionGate escalate only when tracker is supplied', () => {
  const session = { id: 's-wait' };
  const cardCtx = makeCtx();
  installGate(cardCtx, {
    awaiting: () => true,
    applies: () => true,
    tracker: createDenialTracker(),
  });
  const firstCard = cardCtx.emitPre({ name: 'write', arguments: {}, agent: { session } });
  const secondCard = cardCtx.emitPre({ name: 'write', arguments: {}, agent: { session } });
  assert.equal(firstCard.reason, CARD_WAITS);
  assert.match(secondCard.reason, /REPEATED_DENIAL #2 \(CARD_WAITS\)/u);

  const holdCtx = makeCtx();
  const heldState = { ...blankTask(), hold: { source: 'panel', reason: 'pause', seq: 1 } };
  installExecutionGate(holdCtx, {
    applies: () => true,
    tasks: { api: { enabled: () => true, read: () => heldState } },
    tracker: createDenialTracker(),
  });
  const firstHold = holdCtx.emitPre({ name: 'write', arguments: {}, agent: { session } });
  const secondHold = holdCtx.emitPre({ name: 'write', arguments: {}, agent: { session } });
  assert.equal(firstHold.reason, HELD);
  assert.match(secondHold.reason, /REPEATED_DENIAL #2 \(EXECUTION_HELD\)/u);
  assert.ok(records);
});
