import test from 'node:test';
import assert from 'node:assert/strict';
import { act } from '../lib/interaction/ledger.mjs';
import { LEDGER_EVENT, blankLedger, foldLedger, records, latestOf } from '../lib/interaction/ledger-state.mjs';
import { installContinuation } from '../lib/tasks/continuation.mjs';
import { blankTask } from '../lib/tasks/task-state.mjs';

const session = { id: 'review', header: { agentPreset: 'deeper-ptc', cwd: process.cwd() } };

async function duplicateAnswer() {
  let state = blankLedger();
  let seq = 0;
  const store = {
    read: () => state,
    enabled: () => true,
    append(_, data) { state = foldLedger(state, { type: LEDGER_EVENT, seq: ++seq, data }); },
  };
  store.append(session, records.show(state, 'card', {
    kind: 'question', title: 'Choose', questions: [{ id: 'q', prompt: 'Choose',
      options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }],
  }));
  const rev = latestOf(state, 'card').rev;
  const delivered = [];
  const agent = { session, steer: msg => delivered.push(msg.content[0].text) };
  const handlers = new Map([['question', { answer: ({ answer }) => ({ text: JSON.stringify(answer) }) }]]);
  const submit = (via, q) => act({}, {
    agent, rawInput: JSON.stringify({ id: 'card', rev, via, action: 'answer', answers: { q } }),
  }, store, { handlers });
  const result = await Promise.all([submit('chat', 'a'), submit('mobile', 'b')]);
  assert.equal(result.filter(row => row.kind === 'success').length, 1);
  assert.equal(delivered.length, 1);
  assert.deepEqual(JSON.parse(delivered[0]), latestOf(state, 'card').result.answers);
}

async function continuationAfterError() {
  let event, dispose;
  const calls = [];
  const state = { ...blankTask(), versions: [{ seq: 1, v: 1, items: [] }] };
  const agent = { session, status: 'idle', followup: msg => calls.push(msg) };
  const ctx = {
    get: () => new Map([[session.id, agent]]),
    effect: fn => { dispose = fn(); },
    on: (name, fn) => { if (name === 'session/event') event = fn; },
  };
  installContinuation(ctx, {
    read: () => state, applies: () => true, blocked: () => false,
  });
  try {
    event(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
    event(session, { type: 'turn/start', data: { turn: 2 } });
    event(session, { type: 'turn/end', data: { reason: { kind: 'error' } } });
    await new Promise(resolve => setTimeout(resolve, 950));
    assert.equal(calls.length, 0);
  } finally { dispose(); }
}

test('concurrent decisions deliver just one answer per card revision', duplicateAnswer);
test('an old continuation cannot reopen a failed turn', continuationAfterError);
