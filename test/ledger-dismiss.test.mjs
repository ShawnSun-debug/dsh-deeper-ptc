// A task that closes takes the cards that asked about it with it: once the task is dropped or done, the
// conversation keeps no card waiting for an answer nobody will use. The fold is pure, so every case here
// is one event stream (lib/interaction/ledger-state.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANSWERED, DISMISSED, LEDGER_EVENT, OPEN, STOPPING, UNANSWERED, blankLedger, foldLedger, latestOf, ledgerDigest, records, waiting }
  from '../lib/interaction/ledger-state.mjs';
import { ledgerDigestWithClosed } from '../lib/interaction/dismissed-digest.mjs';
import { waitingCards } from '../lib/interaction/ledger.mjs';
import { TASK_EVENT, records as taskRecords } from '../lib/tasks/task-state.mjs';
import { memoryLedger } from './harness.mjs';

const session = { id: 's1' };

const question = { kind: 'question', title: 'Which?', questions: [{ id: 'q', prompt: 'Which?',
  options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };
const buttons = { title: 'Apply the fix?', note: 'Two files', actions: [{ id: 'go', label: 'Go', reply: true }] };
const taskAsk = { kind: 'task-ask', title: 'Two things to settle',
  questions: [{ id: 'g', prompt: 'Which goal first?', type: 'text', group: 'goal' }] };
const taskConfirm = { kind: 'task-confirm', title: 'Confirm the task', mode: 'new', draft: 1,
  items: [{ id: 'G1', section: 'goal', text: 'Close the cards' }, { id: 'A1', section: 'acceptance', text: 'The fold closes them' }] };
const taskAdjust = { kind: 'task-adjust', title: 'Change the task', base: 1,
  rows: [{ op: 'edit', id: 'A1', before: 'The fold closes them', after: 'The fold closes them at once' }] };
const sleepConfirm = { kind: 'sleep-confirm', title: 'Start the unattended run?', task: 1,
  rows: [{ label: 'G1', value: 'Close the cards' }] };

// Every card kind a task owns, under the id each case posts it as.
const TASK_CARDS = [['ask', taskAsk], ['confirm', taskConfirm], ['adjust', taskAdjust], ['sleep', sleepConfirm]];

// One conversation log: cards and task records in the order the session would hold them.
function conversation() {
  const store = memoryLedger();
  const step = (type, data) => {
    const event = store.event({ type, data });
    return { state: store.read(), seq: event.seq };
  };
  return {
    post(id, body) {
      step(LEDGER_EVENT, records.show(store.read(), id, body));
      assert.ok(latestOf(store.read(), id), `the card ${id} was stored`);
    },
    phase(id, phase) { step(LEDGER_EVENT, records.phase(latestOf(store.read(), id), phase)); },
    close(status, card) { return step(TASK_EVENT, taskRecords.close(card === undefined ? { status } : { status, card })); },
    event(type, data) { return step(type, data); },
    state: () => store.read(),
  };
}

const runtimeOf = state => ({ store: { read: () => state, enabled: () => true } });
const idsOf = versions => versions.map(version => version.id);

test('a dropped task closes the task cards waiting on it and leaves the conversation\'s own cards alone', () => {
  const c = conversation();
  for (const [id, body] of TASK_CARDS) c.post(id, body);
  c.post('question', question);
  c.post('buttons', buttons);
  assert.equal(waiting(c.state()).length, 6, 'all six wait before the task closes');

  const { seq } = c.close('dropped');
  const state = c.state();

  for (const [id] of TASK_CARDS) {
    const card = latestOf(state, id);
    assert.equal(card.phase, DISMISSED, `${id} is closed`);
    assert.deepEqual(card.dismissed, { reason: 'task-ended', status: 'dropped', seq }, `${id} says why it closed`);
  }
  assert.deepEqual(idsOf(waiting(state)), ['question', 'buttons'], 'what the user still owes an answer to');
  assert.deepEqual(idsOf(waitingCards(session, runtimeOf(state))), ['question', 'buttons'], 'no closed card is offered for answering');
  assert.deepEqual(idsOf(ledgerDigest(state)), ['question', 'buttons'], 'the model reads only the live cards');
  assert.equal(latestOf(state, 'question').dismissed, undefined, 'a question of the user\'s own carries no task reason');
});

test('the card the close was decided from is left to record its own answer', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  c.post('ask', taskAsk);
  c.post('adjust', taskAdjust);
  const { seq } = c.close('dropped', 'adjust');
  const state = c.state();
  assert.equal(latestOf(state, 'adjust').phase, OPEN, 'the deciding card is not closed under itself');
  assert.equal(latestOf(state, 'adjust').dismissed, undefined, 'no task-ended reason is stamped on it');
  assert.deepEqual(idsOf(waiting(state)), ['adjust'], 'it waits only for the answer already on its way');
  for (const id of ['confirm', 'ask']) {
    assert.equal(latestOf(state, id).phase, DISMISSED, `${id} is closed with the task`);
    assert.deepEqual(latestOf(state, id).dismissed, { reason: 'task-ended', status: 'dropped', seq });
  }
  // The card's answer is recorded next and settles it: the answer is the only outcome it carries.
  c.phase('adjust', ANSWERED);
  const settled = latestOf(c.state(), 'adjust');
  assert.equal(settled.phase, ANSWERED);
  assert.equal(settled.dismissed, undefined);
  assert.equal(waiting(c.state()).length, 0);
});

test('a completed task closes them the same way', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  c.post('question', question);
  const { seq } = c.close('done');
  const state = c.state();
  assert.equal(latestOf(state, 'confirm').phase, DISMISSED);
  assert.deepEqual(latestOf(state, 'confirm').dismissed, { reason: 'task-ended', status: 'done', seq });
  assert.deepEqual(idsOf(waiting(state)), ['question'], 'the question card of the conversation is untouched');
});

test('the model still learns which cards a finished task closed', () => {
  const c = conversation();
  for (const [id, body] of TASK_CARDS) c.post(id, body);
  c.post('question', question);
  c.close('dropped');
  const state = c.state();
  assert.deepEqual(idsOf(ledgerDigest(state)), ['question'], 'the live digest still carries only the live cards');
  const digest = ledgerDigestWithClosed(state);
  assert.deepEqual(idsOf(digest), ['question', 'ask', 'confirm', 'adjust', 'sleep'], 'the closed cards are appended, once each');
  for (const id of ['ask', 'confirm', 'adjust', 'sleep']) {
    assert.deepEqual(digest.find(row => row.id === id), { id, title: latestOf(state, id).title, reason: 'task-ended', status: 'dropped' },
      `${id} says why it closed`);
  }
  assert.equal(digest.find(row => row.id === 'question').waits, true, 'a live card keeps its digest row');
  assert.deepEqual(ledgerDigestWithClosed(blankLedger()), [], 'a conversation without cards adds nothing');
  assert.equal(ledgerDigestWithClosed(state).filter(row => row.id === 'ask').length, 1, 'a closed card is not also a live one');
});

test('only a close moves the cards: other task records leave the state as it was', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  const before = c.state();
  assert.equal(c.event(TASK_EVENT, taskRecords.confirm([{ id: 'G1', section: 'goal', text: 'Close the cards' }], 'new')).state, before,
    'a task confirmation leaves the waiting cards');
  assert.equal(c.close('confirmed').state, before, 'a status that is neither done nor dropped closes nothing');
  assert.equal(latestOf(c.state(), 'confirm').phase, 'open');
  assert.equal(waiting(c.state()).length, 1);
});

test('a repeated close changes nothing', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  c.post('question', question);
  const first = c.close('dropped').state;
  assert.equal(c.close('dropped').state, first, 'the second close leaves the state exactly as it was');
  assert.deepEqual(idsOf(waiting(first)), ['question']);
});

test('a card that already has its own outcome keeps it', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  c.post('ask', taskAsk);
  c.post('adjust', taskAdjust);
  c.phase('confirm', DISMISSED);
  c.phase('ask', UNANSWERED);
  c.phase('adjust', ANSWERED);
  c.close('dropped');
  const state = c.state();
  assert.equal(latestOf(state, 'confirm').phase, DISMISSED);
  assert.equal(latestOf(state, 'confirm').dismissed, undefined, 'the card keeps the closing the user gave it');
  assert.equal(latestOf(state, 'ask').phase, UNANSWERED, 'a card the user wrote past stays written past');
  assert.equal(latestOf(state, 'adjust').phase, ANSWERED, 'an answered card keeps its answer');
  assert.equal(latestOf(state, 'ask').dismissed, undefined);
  assert.equal(waiting(state).length, 0, 'nothing waits on the closed task');
});

test('a card whose command is still running keeps waiting for its outcome', () => {
  const c = conversation();
  c.post('confirm', taskConfirm);
  // The fold accepts any phase for any kind, so this is the guard against closing a running card.
  c.phase('confirm', STOPPING);
  c.close('dropped');
  assert.equal(latestOf(c.state(), 'confirm').phase, STOPPING, 'a button that runs is not closed under it');
  assert.equal(latestOf(c.state(), 'confirm').dismissed, undefined, 'nothing was stamped on it');
  assert.equal(waiting(c.state()).length, 1);
});
