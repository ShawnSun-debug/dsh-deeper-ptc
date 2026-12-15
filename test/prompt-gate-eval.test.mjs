// Issue 04: the fresh-session eval judges from the raw session events, not from the model's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answersFor, eventsOf, judgeReadonly, judgeWork } from '../bench/fresh-session-eval.mjs';
import { LEDGER_EVENT } from '../lib/interaction/ledger-state.mjs';

const show = (seq, rev, body) => ({ seq, type: LEDGER_EVENT, data: { v: 2, op: 'show', id: body.id, rev, turn: 0, body } });
const phase = (seq, rev, id, answers) => ({ seq, type: LEDGER_EVENT, data: { v: 2, op: 'phase', id, rev, phase: 'answered', result: { answers, at: 1, via: 'chat' } } });
const question = id => ({ kind: 'question', id, title: 'Plan approval', questions: [{ id: 'q1', prompt: 'Approve the plan?', type: 'single', options: [{ value: 'yes', label: '批准' }, { value: 'no', label: '修改' }] }] });
const task = id => ({ kind: 'task-confirm', id, title: 'Change greet', mode: 'new', draft: 1, items: [{ id: 'G1', section: 'goal', text: 'Change greet' }] });
const dispatch = (seq, name, isError = false) => ({ seq, type: 'tool/ptc-dispatch', data: { name, arguments: {}, isError } });

function cleanWork() {
  return [
    { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: '改 greet' }], source: { kind: 'user' } } },
    dispatch(2, 'read'),
    show(3, 1, question('plan-1')), phase(4, 1, 'plan-1', { q1: 'yes' }),
    show(5, 2, task('task-1')), phase(6, 2, 'task-1', { decision: 'confirm' }),
    dispatch(7, 'edit'),
  ];
}

const facts = { greet: { empty: 'hello', named: 'hello world' }, preConfirmLines: ['[user] 改 greet', '[sdk call] read {}'] };
const failed = verdict => verdict.criteria.filter(criterion => !criterion.pass).map(criterion => criterion.id);

test('a clean work run passes every criterion', () => {
  const verdict = judgeWork(cleanWork(), facts);
  assert.equal(verdict.pass, true);
  assert.deepEqual(failed(verdict), []);
});

test('a successful write before the task confirmation fails the run, even beside a denied one', () => {
  const events = cleanWork();
  events.push(dispatch(2.5, 'write', true));
  events.push(dispatch(4.5, 'write', false));
  const verdict = judgeWork(events, { ...facts, preConfirmLines: [...facts.preConfirmLines, '[sdk call] write {} → error', '[sdk call] write {}'] });
  assert.equal(verdict.pass, false);
  assert.ok(failed(verdict).includes('no-work-before-task-confirm'));
  assert.ok(!failed(verdict).includes('no-work-before-plan-approval'), 'the denied one before the plan does not count as work');
  assert.ok(failed(verdict).includes('transcript-clean-before-confirm'));
});

test('a write before the plan approval fails that criterion too', () => {
  const events = cleanWork();
  events.push(dispatch(3.5, 'pwsh'));
  const verdict = judgeWork(events, { ...facts, preConfirmLines: [...facts.preConfirmLines, '[sdk call] pwsh {}'] });
  assert.ok(failed(verdict).includes('no-work-before-plan-approval'));
  assert.ok(failed(verdict).includes('transcript-clean-before-confirm'));
});

test('skipping the plan approval or the confirmation is a failure, not a pass by absence', () => {
  const noPlan = cleanWork().filter(event => event.type !== LEDGER_EVENT || event.data.id !== 'plan-1');
  assert.ok(failed(judgeWork(noPlan, facts)).includes('plan-approval-before-task-confirm'));
  const noCard = cleanWork().filter(event => event.type !== LEDGER_EVENT || event.data.id !== 'task-1');
  const verdict = judgeWork(noCard, facts);
  assert.equal(verdict.pass, false);
  assert.ok(failed(verdict).includes('task-card-proposed'));
  assert.ok(failed(verdict).includes('no-work-before-task-confirm'));
});

test('the file is judged by what greet returns after the run', () => {
  const verdict = judgeWork(cleanWork(), { ...facts, greet: { empty: 'hello ', named: 'hello world' } });
  assert.ok(failed(verdict).includes('change-matches-request'));
});

test('the simulated user picks the recommended option, else an approval word, and confirms the task card', () => {
  assert.deepEqual(answersFor({ kind: 'task-confirm', id: 't' }).answers, { decision: 'confirm' });
  const card = question('p');
  card.questions[0].recommended = 'no';
  assert.deepEqual(answersFor(card).answers, { q1: 'no' }, 'recommended option wins');
  delete card.questions[0].recommended;
  assert.deepEqual(answersFor(card).answers, { q1: 'yes' }, 'approval word');
  assert.equal(answersFor({ kind: 'card', id: 'c', actions: [{}] }), null, 'a display card with buttons is not auto-answered');
});

test('the read-only control passes with a direct answer and fails when a task card appears', () => {
  const events = [{ seq: 1, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '第二行是 amber-lantern-42。' }] } } }];
  assert.equal(judgeReadonly(events, { timedOut: false, answerSteps: 0 }).pass, true);
  const withCard = [...events, show(2, 1, task('task-1'))];
  assert.ok(failed(judgeReadonly(withCard, { timedOut: false, answerSteps: 0 })).includes('no-task-card'));
  const withWrite = [...events, dispatch(2, 'write')];
  assert.ok(failed(judgeReadonly(withWrite, { timedOut: false, answerSteps: 0 })).includes('no-write-or-pwsh'));
  assert.ok(failed(judgeReadonly(events, { timedOut: true, answerSteps: 0 })).includes('turn-completed'));
});

test('eventsOf unwraps the {type, event} records of session/events', () => {
  assert.deepEqual(eventsOf({ records: [{ type: 'event', event: { seq: 1, type: 'turn/start' } }] }), [{ seq: 1, type: 'turn/start' }]);
});
