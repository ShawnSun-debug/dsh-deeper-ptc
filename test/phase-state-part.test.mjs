import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHASE_STATE_BUDGET,
  PHASE_STATE_PART_NAME,
  PHASE_STATE_PART_ORDER,
  PHASE_STATE_TEXTS,
  installPhaseStatePart,
  phaseStateText,
  renderPhaseState,
  resolvePhaseState,
} from '../lib/plan/phase-state-part.mjs';

const emptyTaskState = () => ({ versions: [], messages: [] });
const confirmedTaskState = () => ({
  versions: [{ v: 1, seq: 1, items: [{ id: 'G1', section: 'goal', text: 'do work' }] }],
  messages: [],
});
const heldTaskState = () => ({
  ...confirmedTaskState(),
  hold: { reason: 'paused', source: 'panel', seq: 2 },
});

const tasksOf = state => ({ api: { read: () => state } });

function createMockCtx(presetForSession = () => 'deeper-ptc') {
  const contexts = [];
  const effects = [];
  const ctx = {
    get: name => (name === 'agentPresets' ? { presetForSession } : undefined),
    effect: fn => { effects.push(fn); },
    systemPrompt: {
      context: spec => {
        contexts.push(spec);
        return () => {
          const idx = contexts.indexOf(spec);
          if (idx >= 0) contexts.splice(idx, 1);
        };
      },
    },
  };
  return { ctx, contexts, effects };
}

test('PHASE_STATE_TEXTS covers all 7 states, is frozen, and stays within budget', () => {
  const expected = ['waiting', 'hold', 'confirmed', 'plan-pending', 'plan-approved', 'plan-needed', 'unconfirmed'];
  assert.equal(Object.isFrozen(PHASE_STATE_TEXTS), true);
  assert.deepEqual(Object.keys(PHASE_STATE_TEXTS).sort(), [...expected].sort());
  for (const state of expected) {
    const text = PHASE_STATE_TEXTS[state];
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0, `${state} text must be non-empty`);
    assert.ok(text.length <= PHASE_STATE_BUDGET, `${state} text exceeds budget (${text.length} > ${PHASE_STATE_BUDGET})`);
    assert.equal(renderPhaseState(state), text);
  }
  assert.equal(renderPhaseState('unknown-state'), PHASE_STATE_TEXTS.unconfirmed);
  assert.equal(renderPhaseState('toString'), PHASE_STATE_TEXTS.unconfirmed);
});

test('resolvePhaseState resolves all 7 states with fail-closed priority', () => {
  const session = { id: 's1' };

  // Missing session -> unconfirmed
  assert.equal(resolvePhaseState(null, { awaiting: () => true, tasks: tasksOf(heldTaskState()) }), 'unconfirmed');
  assert.equal(resolvePhaseState(undefined, { awaiting: () => true, tasks: tasksOf(heldTaskState()) }), 'unconfirmed');

  // waiting beats hold, confirmed, and plan states
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => true,
      tasks: tasksOf(heldTaskState()),
      plans: () => ({ status: 'pending' }),
    }),
    'waiting',
  );

  // hold beats confirmed and plan states
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: tasksOf(heldTaskState()),
      plans: () => ({ status: 'approved' }),
    }),
    'hold',
  );

  // confirmed beats plan states
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: tasksOf(confirmedTaskState()),
      plans: () => ({ status: 'none' }),
    }),
    'confirmed',
  );

  // plan-pending / plan-approved / plan-needed / off
  assert.equal(
    resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(emptyTaskState()), plans: () => ({ status: 'pending' }) }),
    'plan-pending',
  );
  assert.equal(
    resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(emptyTaskState()), plans: () => ({ status: 'approved' }) }),
    'plan-approved',
  );
  for (const status of ['none', 'rejected', 'unknown', undefined]) {
    assert.equal(
      resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(emptyTaskState()), plans: () => ({ status }) }),
      'plan-needed',
      `expected plan-needed for status=${String(status)}`,
    );
  }
  assert.equal(
    resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(emptyTaskState()), plans: () => ({ status: 'off' }) }),
    'unconfirmed',
  );

  // planGateEnabled: false skips plans lookup
  let planCalled = false;
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: tasksOf(emptyTaskState()),
      plans: () => { planCalled = true; return { status: 'pending' }; },
      planGateEnabled: false,
    }),
    'unconfirmed',
  );
  assert.equal(planCalled, false);

  // Draft task is pending (not confirmed), so falls through to plan gate
  const draftState = { draft: { items: [] }, versions: confirmedTaskState().versions, messages: [] };
  assert.equal(
    resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(draftState), plans: () => ({ status: 'pending' }) }),
    'plan-pending',
  );

  // phaseStateText matches renderPhaseState(resolvePhaseState(...))
  assert.equal(
    phaseStateText(session, { awaiting: () => false, tasks: tasksOf(confirmedTaskState()) }),
    PHASE_STATE_TEXTS.confirmed,
  );
});

test('resolvePhaseState fails closed when providers throw or return invalid values', () => {
  const session = { id: 's2' };

  // awaiting throws with confirmed task -> unconfirmed
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => { throw new Error('ledger boom'); },
      tasks: tasksOf(confirmedTaskState()),
      plans: () => ({ status: 'approved' }),
    }),
    'unconfirmed',
  );

  // awaiting throws with hold -> hold still wins
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => { throw new Error('ledger boom'); },
      tasks: tasksOf(heldTaskState()),
    }),
    'hold',
  );

  // tasks.api.read throws -> unconfirmed
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: { api: { read: () => { throw new Error('task boom'); } } },
      plans: () => ({ status: 'approved' }),
    }),
    'unconfirmed',
  );

  // tasks.api.read returns non-object or missing api -> unconfirmed
  assert.equal(resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf(null) }), 'unconfirmed');
  assert.equal(resolvePhaseState(session, { awaiting: () => false, tasks: tasksOf('bad') }), 'unconfirmed');
  assert.equal(resolvePhaseState(session, { awaiting: () => false, tasks: {} }), 'unconfirmed');

  // plans throws with planGateEnabled: true -> plan-needed
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: tasksOf(emptyTaskState()),
      plans: () => { throw new Error('plan boom'); },
      planGateEnabled: true,
    }),
    'plan-needed',
  );

  // non-function plans with planGateEnabled: true -> plan-needed
  assert.equal(
    resolvePhaseState(session, {
      awaiting: () => false,
      tasks: tasksOf(emptyTaskState()),
      plans: null,
      planGateEnabled: true,
    }),
    'plan-needed',
  );
});

test('installPhaseStatePart gates on Deeper PTC main sessions and fails closed on switch throws', () => {
  const { ctx, contexts } = createMockCtx(session => session?.preset);
  const mainSession = { id: 'main', preset: 'deeper-ptc', header: {} };
  const subSession = { id: 'sub', preset: 'deeper-ptc', header: { parentSession: 'main' } };
  const depthSubSession = { id: 'sub2', preset: 'deeper-ptc', header: { delegationDepth: 1 } };
  const otherSession = { id: 'other', preset: 'default', header: {} };

  let isEnabled = true;
  let isGateOn = true;
  const dispose = installPhaseStatePart(ctx, {
    enabled: () => isEnabled,
    planGate: () => isGateOn,
    awaiting: () => false,
    tasks: tasksOf(emptyTaskState()),
    plans: () => ({ status: 'none' }),
  });

  try {
    assert.equal(contexts.length, 1);
    const spec = contexts[0];
    assert.equal(spec.name, PHASE_STATE_PART_NAME);
    assert.equal(spec.order, PHASE_STATE_PART_ORDER);
    assert.equal(spec.order, 126);
    assert.equal(spec.required, true);
    assert.equal(spec.interpolate, false);

    assert.equal(spec.text({ agent: { session: mainSession } }), PHASE_STATE_TEXTS['plan-needed']);
    assert.equal(spec.text({ agent: { session: subSession } }), '');
    assert.equal(spec.text({ agent: { session: depthSubSession } }), '');
    assert.equal(spec.text({ agent: { session: otherSession } }), '');
    assert.equal(spec.text({ agent: undefined }), '');

    isGateOn = false;
    assert.equal(spec.text({ agent: { session: mainSession } }), PHASE_STATE_TEXTS.unconfirmed);

    isEnabled = false;
    assert.equal(spec.text({ agent: { session: mainSession } }), '');
  } finally {
    dispose();
  }
  assert.equal(contexts.length, 0);

  // Throwing enabled / planGate callbacks fail closed to true.
  const disposeThrow = installPhaseStatePart(ctx, {
    enabled: () => { throw new Error('enabled boom'); },
    planGate: () => { throw new Error('gate boom'); },
    awaiting: () => false,
    tasks: tasksOf(emptyTaskState()),
    plans: () => ({ status: 'none' }),
  });
  try {
    assert.equal(contexts[0].text({ agent: { session: mainSession } }), PHASE_STATE_TEXTS['plan-needed']);
  } finally {
    disposeThrow();
  }
});
