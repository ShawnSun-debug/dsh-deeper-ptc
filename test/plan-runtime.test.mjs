import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_DENIAL_CODE, installPlanRuntimeGate, planRefusal } from '../lib/plan/plan-runtime.mjs';

function makeHarness() {
  const listeners = [];
  const ctx = {
    on: (event, fn) => {
      if (event === 'tools/pre-execute') listeners.push(fn);
      return () => {};
    },
  };
  const run = async exec => {
    let called = false;
    const result = await listeners[0](exec, () => { called = true; return { kind: 'allow' }; });
    return { result, called };
  };
  return { ctx, run };
}

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const proposeExec = { name: 'task', arguments: { action: 'propose' }, agent: { session } };

test('planRefusal returns undefined for approved and off, and structured denials otherwise', () => {
  assert.equal(planRefusal({ status: 'approved' }, proposeExec), undefined);
  assert.equal(planRefusal({ status: 'off' }, proposeExec), undefined);

  for (const status of ['none', 'pending', 'rejected', 'unknown']) {
    const text = planRefusal({ status }, proposeExec);
    assert.equal(typeof text, 'string');
    assert.ok(text.includes(`DENIED[${PLAN_DENIAL_CODE}]`), `${status} header`);
    assert.ok(text.includes('blocked_tool: task(action=propose)'), `${status} blocked_tool`);
    assert.ok(text.includes(`phase: plan-${status}`), `${status} phase`);
    assert.ok(text.includes('next_allowed_calls:'), `${status} next_allowed_calls`);
    assert.ok(text.includes('do_not:'), `${status} do_not`);
    assert.ok(text.includes('shells_blocked:'), `${status} shells_blocked`);
  }

  assert.match(planRefusal({ status: 'pending' }, proposeExec), /wait for the user's answer/u);
  assert.match(planRefusal({ status: 'none' }, proposeExec), /ui_card kind='question' title='计划审批'/u);
  assert.match(planRefusal({ status: 'rejected' }, proposeExec), /ui_card kind='question' title='计划审批'/u);
  assert.match(planRefusal({ status: 'unknown' }, proposeExec), /plan state unreadable; fail closed/u);
  assert.match(planRefusal(undefined, proposeExec), /phase: plan-unknown/u);
  assert.match(planRefusal({ status: 'unexpected' }, proposeExec), /phase: plan-unknown/u);
});

test('installPlanRuntimeGate gates only task(action=propose) in enabled applicable sessions', async () => {
  let plan = { status: 'none' };
  let enabled = true;
  let applies = true;
  const h = makeHarness();
  installPlanRuntimeGate(h.ctx, {
    enabled: () => enabled,
    applies: () => applies,
    plans: () => plan,
  });

  // Denied for none, pending, rejected, unknown.
  for (const status of ['none', 'pending', 'rejected', 'unknown']) {
    plan = { status };
    const out = await h.run(proposeExec);
    assert.equal(out.called, false);
    assert.equal(out.result.kind, 'deny');
    assert.ok(out.result.reason.includes(`phase: plan-${status}`));
  }

  // Allowed for approved and off.
  for (const status of ['approved', 'off']) {
    plan = { status };
    const out = await h.run(proposeExec);
    assert.equal(out.called, true);
    assert.deepEqual(out.result, { kind: 'allow' });
  }

  // Other tools and task actions pass even when unapproved.
  plan = { status: 'none' };
  for (const exec of [
    { name: 'task', arguments: { action: 'file', items: [] }, agent: { session } },
    { name: 'task', arguments: { action: 'read' }, agent: { session } },
    { name: 'ui_card', arguments: { kind: 'question', title: '计划审批' }, agent: { session } },
    { name: 'read', arguments: { path: 'a.txt' }, agent: { session } },
    { name: 'task', arguments: { action: 'propose' }, agent: {} },
  ]) {
    const out = await h.run(exec);
    assert.equal(out.called, true);
    assert.deepEqual(out.result, { kind: 'allow' });
  }

  // Disabled or not applicable -> pass.
  enabled = false;
  assert.equal((await h.run(proposeExec)).called, true);
  enabled = true;
  applies = false;
  assert.equal((await h.run(proposeExec)).called, true);
});

test('installPlanRuntimeGate fails closed on enabled/plans throws and skips on applies throw', async () => {
  const h = makeHarness();
  installPlanRuntimeGate(h.ctx, {
    enabled: () => { throw new Error('settings error'); },
    applies: () => true,
    plans: () => { throw new Error('read error'); },
  });
  const denied = await h.run(proposeExec);
  assert.equal(denied.called, false);
  assert.equal(denied.result.kind, 'deny');
  assert.match(denied.result.reason, /phase: plan-unknown/u);
  assert.match(denied.result.reason, /plan state unreadable; fail closed/u);

  const h2 = makeHarness();
  installPlanRuntimeGate(h2.ctx, {
    enabled: () => true,
    applies: () => { throw new Error('preset error'); },
    plans: () => ({ status: 'none' }),
  });
  const skipped = await h2.run(proposeExec);
  assert.equal(skipped.called, true);
});
