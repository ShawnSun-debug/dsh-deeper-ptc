import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAN_TITLE,
  PLAN_TITLE_PATTERN,
  derivePlan,
  isPlanCard,
  planDecision,
  planStatus,
} from '../lib/plan/plan-state.mjs';
import {
  ANSWERED,
  DISMISSED,
  FAILED,
  OPEN,
  STOPPED,
  UNANSWERED,
  blankLedger,
  foldLedger,
  records,
} from '../lib/interaction/ledger-state.mjs';
import { LEDGER_EVENT } from '../lib/interaction/ledger-state.mjs';

function makePlanCard(overrides = {}) {
  return {
    id: 'p1',
    rev: 1,
    turn: 1,
    anchor: 1,
    posted: 10,
    kind: 'question',
    title: `${PLAN_TITLE}：重构模块`,
    phase: OPEN,
    questions: [
      {
        id: 'decision',
        prompt: '是否批准该计划？',
        type: 'single',
        options: [
          { value: 'approve', label: '批准' },
          { value: 'revise', label: '修改' },
        ],
      },
    ],
    ...overrides,
  };
}

function makeLedger(versions) {
  return { ...blankLedger(), seq: Math.max(0, ...versions.map(v => v.rev)), versions };
}

test('PLAN_TITLE and isPlanCard match Chinese and English plan approval titles only', () => {
  assert.equal(PLAN_TITLE, '计划审批');
  assert.equal(PLAN_TITLE_PATTERN.test('计划审批：修复 bug'), true);
  assert.equal(PLAN_TITLE_PATTERN.test('  Plan Approval - step 2'), true);
  assert.equal(PLAN_TITLE_PATTERN.test('PLAN APPROVAL'), true);
  assert.equal(PLAN_TITLE_PATTERN.test('选择部署方案'), false);
  assert.equal(PLAN_TITLE_PATTERN.test('关于计划审批的说明'), false);

  assert.equal(isPlanCard(makePlanCard()), true);
  assert.equal(isPlanCard(makePlanCard({ title: '  plan approval: refactor' })), true);
  assert.equal(isPlanCard(makePlanCard({ title: '普通问题' })), false);
  assert.equal(isPlanCard(makePlanCard({ kind: 'card' })), false);
  assert.equal(isPlanCard(makePlanCard({ kind: 'task-confirm' })), false);
  assert.equal(isPlanCard(makePlanCard({ title: undefined })), false);
  assert.equal(isPlanCard(null), false);
});

test('planDecision approves clear approve options and fails closed on amend/reject/free text', () => {
  const approved = makePlanCard({
    phase: ANSWERED,
    result: { answers: { decision: 'approve' } },
  });
  assert.equal(planDecision(approved), 'approved');

  const labelOnlyApprove = makePlanCard({
    phase: ANSWERED,
    questions: [{
      id: 'q1',
      prompt: '确认吗？',
      type: 'single',
      options: [
        { value: 'o1', label: '同意执行' },
        { value: 'o2', label: '修改后再来' },
      ],
    }],
    result: { answers: { q1: 'o1' } },
  });
  assert.equal(planDecision(labelOnlyApprove), 'approved');

  const yesApprove = makePlanCard({
    phase: ANSWERED,
    questions: [{
      id: 'q1',
      prompt: 'Proceed?',
      type: 'single',
      options: [
        { value: 'yes', label: 'Go ahead' },
        { value: 'no', label: 'Not now' },
      ],
    }],
    result: { answers: { q1: 'yes' } },
  });
  assert.equal(planDecision(yesApprove), 'approved');

  const noReject = { ...yesApprove, result: { answers: { q1: 'no' } } };
  assert.equal(planDecision(noReject), 'rejected');

  const amend = makePlanCard({
    phase: ANSWERED,
    result: { answers: { decision: 'revise' } },
  });
  assert.equal(planDecision(amend), 'rejected');

  const mixedWords = makePlanCard({
    phase: ANSWERED,
    questions: [{
      id: 'q1',
      prompt: '确认吗？',
      type: 'single',
      options: [
        { value: 'o1', label: '批准但需修改' },
        { value: 'o2', label: '拒绝' },
      ],
    }],
    result: { answers: { q1: 'o1' } },
  });
  assert.equal(planDecision(mixedWords), 'rejected');

  const freeTextCustom = makePlanCard({
    phase: ANSWERED,
    result: { answers: { decision: { custom: '批准吧' } } },
  });
  assert.equal(planDecision(freeTextCustom), 'rejected');

  const unknownValue = makePlanCard({
    phase: ANSWERED,
    result: { answers: { decision: 'something-else' } },
  });
  assert.equal(planDecision(unknownValue), 'rejected');

  const missingAnswer = makePlanCard({ phase: ANSWERED, result: { answers: {} } });
  assert.equal(planDecision(missingAnswer), 'rejected');
});

test('derivePlan picks newest rev after last task close and maps card phases', () => {
  assert.deepEqual(derivePlan(makeLedger([]), undefined), { status: 'none' });

  // Non-plan card ignored.
  assert.deepEqual(derivePlan(makeLedger([makePlanCard({ title: '其他问题' })]), undefined), { status: 'none' });

  // Waiting plan card -> pending.
  assert.deepEqual(derivePlan(makeLedger([makePlanCard({ id: 'p1', rev: 1, phase: OPEN })]), undefined), {
    status: 'pending',
    card: 'p1',
  });

  // Settled approved and rejected.
  assert.deepEqual(
    derivePlan(makeLedger([makePlanCard({ id: 'p1', rev: 1, phase: ANSWERED, result: { answers: { decision: 'approve' } } })]), undefined),
    { status: 'approved', card: 'p1' },
  );
  assert.deepEqual(
    derivePlan(makeLedger([makePlanCard({ id: 'p1', rev: 1, phase: ANSWERED, result: { answers: { decision: 'revise' } } })]), undefined),
    { status: 'rejected', card: 'p1' },
  );

  // Dismissed / unanswered / stopped / failed -> none with card id.
  for (const phase of [DISMISSED, UNANSWERED, STOPPED, FAILED]) {
    assert.deepEqual(
      derivePlan(makeLedger([makePlanCard({ id: 'p1', rev: 1, phase })]), undefined),
      { status: 'none', card: 'p1' },
    );
  }

  // Superseded version of same id is replaced by latest rev.
  assert.deepEqual(
    derivePlan(makeLedger([
      makePlanCard({ id: 'p1', rev: 1, posted: 10, phase: ANSWERED, result: { answers: { decision: 'approve' } } }),
      makePlanCard({ id: 'p1', rev: 2, posted: 12, phase: DISMISSED }),
    ]), undefined),
    { status: 'none', card: 'p1' },
  );

  // Approval posted before or at last task close is ignored.
  const oldApproval = makePlanCard({ id: 'p1', rev: 1, posted: 10, phase: ANSWERED, result: { answers: { decision: 'approve' } } });
  assert.deepEqual(derivePlan(makeLedger([oldApproval]), { closed: { status: 'done', seq: 10 } }), { status: 'none' });
  assert.deepEqual(derivePlan(makeLedger([oldApproval]), { closed: { status: 'dropped', seq: 15 } }), { status: 'none' });

  // Newer plan card after close wins by rev.
  const newPending = makePlanCard({ id: 'p2', rev: 3, posted: 20, phase: OPEN });
  assert.deepEqual(
    derivePlan(makeLedger([oldApproval, newPending]), { closed: { status: 'done', seq: 15 } }),
    { status: 'pending', card: 'p2' },
  );
});

test('derivePlan works with real foldLedger records for stored option values', () => {
  let state = blankLedger();
  const show = records.show(state, 'plan-1', {
    kind: 'question',
    title: '计划审批：调整脚本',
    questions: [{
      id: 'q1',
      prompt: '是否批准？',
      type: 'single',
      options: [
        { value: 'ok', label: '批准' },
        { value: 'edit', label: '修改' },
      ],
    }],
  });
  state = foldLedger(state, { type: LEDGER_EVENT, seq: 5, data: show });
  assert.deepEqual(derivePlan(state, undefined), { status: 'pending', card: 'plan-1' });

  const version = state.versions[0];
  const phase = records.phase(version, ANSWERED, { answers: { q1: 'ok' }, at: 1 });
  state = foldLedger(state, { type: LEDGER_EVENT, seq: 6, data: phase });
  assert.deepEqual(derivePlan(state, undefined), { status: 'approved', card: 'plan-1' });
  assert.deepEqual(derivePlan(state, { closed: { status: 'done', seq: 6 } }), { status: 'none' });
});

test('planStatus returns off when store missing or question disabled, and unknown when reads throw', () => {
  assert.deepEqual(planStatus({}, { ledger: {} }), { status: 'off' });
  assert.deepEqual(planStatus({}, { ledger: { store: { enabled: kind => kind !== 'question', read: () => blankLedger() } } }), { status: 'off' });

  assert.deepEqual(planStatus({}, {
    ledger: { store: { enabled: () => true, read: () => { throw new Error('boom'); } } },
    tasks: { api: { read: () => ({}) } },
  }), { status: 'unknown' });

  assert.deepEqual(planStatus({}, {
    ledger: { store: { enabled: () => true, read: () => blankLedger() } },
    tasks: { api: { read: () => { throw new Error('task boom'); } } },
  }), { status: 'unknown' });

  const approvedLedger = makeLedger([
    makePlanCard({ id: 'p9', rev: 2, posted: 10, phase: ANSWERED, result: { answers: { decision: 'approve' } } }),
  ]);
  assert.deepEqual(planStatus({}, {
    ledger: { store: { enabled: () => true, read: () => approvedLedger } },
    tasks: { api: { read: () => ({}) } },
  }), { status: 'approved', card: 'p9' });
});
