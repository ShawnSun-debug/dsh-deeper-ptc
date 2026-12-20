import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESCALATION_THRESHOLD,
  createDenialTracker,
  defaultDenialTracker,
} from '../lib/tasks/denial-tracker.mjs';

function createEventCtx() {
  const listeners = new Map();
  let offCalls = 0;
  const ctx = {
    on(eventName, handler) {
      let set = listeners.get(eventName);
      if (!set) listeners.set(eventName, set = new Set());
      set.add(handler);
      return () => {
        offCalls += 1;
        set.delete(handler);
      };
    },
    emit(eventName, ...args) {
      for (const handler of listeners.get(eventName) ?? []) handler(...args);
    },
    listenerCount(eventName) {
      return listeners.get(eventName)?.size ?? 0;
    },
    get offCalls() {
      return offCalls;
    },
  };
  return ctx;
}

test('ESCALATION_THRESHOLD defaults to 2 and first denial leaves note unchanged', () => {
  assert.equal(ESCALATION_THRESHOLD, 2);
  assert.equal(typeof defaultDenialTracker.note, 'function');

  const tracker = createDenialTracker();
  const session = { id: 's1' };

  assert.equal(tracker.count(session, 'PHASE_UNCONFIRMED'), 0);
  assert.equal(tracker.note(session, 'PHASE_UNCONFIRMED', 'base reason'), 'base reason');
  assert.equal(tracker.count(session, 'PHASE_UNCONFIRMED'), 1);

  assert.equal(
    tracker.note(session, 'PHASE_UNCONFIRMED', 'base reason'),
    'base reason; REPEATED_DENIAL #2 (PHASE_UNCONFIRMED): stop calling blocked tools immediately; execute next_allowed_calls or end this turn.',
  );
  assert.equal(
    tracker.note(session, 'PHASE_UNCONFIRMED', ''),
    'REPEATED_DENIAL #3 (PHASE_UNCONFIRMED): stop calling blocked tools immediately; execute next_allowed_calls or end this turn.',
  );
  assert.equal(tracker.count(session, 'PHASE_UNCONFIRMED'), 3);
});

test('tracks codes independently per session and isolates sessions', () => {
  const tracker = createDenialTracker();
  const s1 = { id: 's1' };
  const s2 = { id: 's2' };

  assert.equal(tracker.record(s1, 'PLAN_GATE'), 1);
  assert.equal(tracker.record(s1, 'TASK_GATE'), 1);
  assert.equal(tracker.record(s2, 'PLAN_GATE'), 1);
  assert.equal(tracker.count(s1, 'PLAN_GATE'), 1);
  assert.equal(tracker.count(s1, 'TASK_GATE'), 1);
  assert.equal(tracker.count(s2, 'PLAN_GATE'), 1);
  assert.equal(tracker.count(s2, 'TASK_GATE'), 0);

  tracker.clear(s1);
  assert.equal(tracker.count(s1, 'PLAN_GATE'), 0);
  assert.equal(tracker.count(s1, 'TASK_GATE'), 0);
  assert.equal(tracker.count(s2, 'PLAN_GATE'), 1);
});

test('handles missing/non-object sessions and custom threshold safely', () => {
  const tracker = createDenialTracker({ threshold: 3 });
  assert.equal(tracker.record(null, 'CODE'), 1);
  assert.equal(tracker.record(undefined, 'CODE'), 1);
  assert.equal(tracker.record('not-an-object', 'CODE'), 1);
  assert.equal(tracker.count(null, 'CODE'), 0);
  tracker.reset(null);
  tracker.clear('not-an-object');

  const session = { id: 's1' };
  assert.equal(tracker.note(session, 'CODE', 'base'), 'base');
  assert.equal(tracker.note(session, 'CODE', 'base'), 'base');
  assert.match(tracker.note(session, 'CODE', 'base'), /^base; REPEATED_DENIAL #3 \(CODE\):/u);
});

test('bindLifecycle resets on turn/start, valid user/message, and session/disposed only', () => {
  const tracker = createDenialTracker();
  const ctx = createEventCtx();
  const s1 = { id: 's1' };
  const s2 = { id: 's2' };

  const dispose = tracker.bindLifecycle(ctx);
  assert.equal(ctx.listenerCount('session/event'), 1);
  assert.equal(ctx.listenerCount('session/disposed'), 1);

  // turn/start resets only that session
  tracker.record(s1, 'PLAN_GATE');
  tracker.record(s2, 'PLAN_GATE');
  ctx.emit('session/event', s1, { type: 'turn/start' });
  assert.equal(tracker.count(s1, 'PLAN_GATE'), 0);
  assert.equal(tracker.count(s2, 'PLAN_GATE'), 1);

  // system / job / host notices do NOT reset counts
  ctx.emit('session/event', s2, { type: 'user/message', data: { source: { kind: 'deeper-ptc-system', channel: 'notice' } } });
  ctx.emit('session/event', s2, { type: 'user/message', data: { source: { kind: 'job' } } });
  ctx.emit('session/event', s2, { type: 'user/message', data: { source: { kind: 'agent-message' } } });
  assert.equal(tracker.count(s2, 'PLAN_GATE'), 1);

  // valid user chat resets
  ctx.emit('session/event', s2, { type: 'user/message', data: { source: { kind: 'user' } } });
  assert.equal(tracker.count(s2, 'PLAN_GATE'), 0);

  // valid card answer resets
  tracker.record(s2, 'PHASE_UNCONFIRMED');
  ctx.emit('session/event', s2, { type: 'user/message', data: { source: { kind: 'deeper-ptc-card' } } });
  assert.equal(tracker.count(s2, 'PHASE_UNCONFIRMED'), 0);

  // non-append user/message surfaceOp does not reset
  tracker.record(s2, 'PHASE_UNCONFIRMED');
  ctx.emit('session/event', s2, { type: 'user/message', surfaceOp: 'replace', data: { source: { kind: 'user' } } });
  assert.equal(tracker.count(s2, 'PHASE_UNCONFIRMED'), 1);

  // session/disposed cleans up
  ctx.emit('session/disposed', s2);
  assert.equal(tracker.count(s2, 'PHASE_UNCONFIRMED'), 0);

  // disposer detaches cleanly and is idempotent
  dispose();
  dispose();
  assert.equal(ctx.listenerCount('session/event'), 0);
  assert.equal(ctx.listenerCount('session/disposed'), 0);
  assert.equal(ctx.offCalls, 2);

  // no-op when ctx.on is absent
  const noop = tracker.bindLifecycle(null);
  assert.equal(typeof noop, 'function');
  noop();
});
