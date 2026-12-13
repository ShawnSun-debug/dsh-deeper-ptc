// The card lifecycle at the one card command and the one decision channel: a chat message retires the
// cards it wrote past (lib/interaction/unanswered.mjs), only the current revision takes a decision,
// every decision leaves a receipt the next request can read, an idle cancellation is written into the
// conversation instead of opening a model round, and a lasting hold keeps externally started rounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { act, ledgerRuntime } from '../lib/interaction/ledger.mjs';
import { UNANSWERED, DISMISSED, LEDGER_EVENT, blankLedger, foldLedger, isWaiting, latestOf, records, waiting }
  from '../lib/interaction/ledger-state.mjs';
import { RESULT_TAG, cardResult, sendResult } from '../lib/interaction/card-result.mjs';
import { registerCardHandlers } from '../lib/cards/card-handlers.mjs';
import { installUnanswered } from '../lib/interaction/unanswered.mjs';
import { CARD_SOURCE, isValidInteraction } from '../lib/interaction/sources.mjs';
import { installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const question = { kind: 'question', title: 'Which?', questions: [{ id: 'q', prompt: 'Which?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };
const logger = { warn() {} };

function ledger() {
  let state = blankLedger();
  let seq = 0;
  const store = {
    enabled: () => true,
    read: () => state,
    async append(_session, record) { state = foldLedger(state, { type: LEDGER_EVENT, seq: ++seq, data: record }); },
    async post(_session, id, body, extra = {}) {
      await store.append(session, records.show(state, id, body, extra));
      return { state, version: latestOf(state, id) };
    },
  };
  return store;
}

const runtimeOf = store => ({ store, handlers: new Map(), sources: new Set() });

function gateHarness() {
  const listeners = new Map();
  const ctx = { on: (name, fn) => listeners.set(name, fn), effect() {}, logger: { debug() {} } };
  let waits = false, holding = false;
  const outbox = createOutbox({ awaiting: () => waits || holding });
  installGate(ctx, { awaiting: () => waits, held: () => holding, applies: () => true, outbox, pollMs: 5 });
  const inbox = { nextStep: [], nextTurn: [],
    claim(where) { const key = where === 'next-step' ? 'nextStep' : 'nextTurn'; const out = inbox[key]; inbox[key] = []; return out; } };
  const agent = { id: 'a1', session, inbox, steer: message => inbox.nextStep.push(message) };
  return { listeners, inbox, agent, outbox, listener: listeners.get('agent/pre-step'),
    set: (w, h) => { waits = w; holding = h; } };
}

const msg = (kind, text = kind) => ({ id: text, source: { kind }, content: [{ type: 'text', text }] });

// The receipt is its own block: the view text stays exactly what the model view module wrote.
function receiptOf(message) {
  assert.equal(message.content.length, 2, 'the view and its receipt are separate blocks');
  const block = message.content[1];
  assert.equal(block.type, 'text');
  assert.ok(block.text.startsWith(RESULT_TAG + ' '), block.text);
  return JSON.parse(block.text.slice(RESULT_TAG.length + 1));
}

test('a question answer leaves a receipt the next request can read', async () => {
  const store = ledger();
  const off = registerCardHandlers();
  try {
    const { version } = await store.post(session, 'q', question);
    const sent = [];
    const agent = { session, steer: message => { sent.push(message); return true; } };
    const outcome = await act({ logger }, { agent, rawInput: JSON.stringify({ id: 'q', rev: version.rev, action: 'answer', answers: { q: 'a' }, via: 'chat' }) }, store);
    assert.equal(outcome.kind, 'success');
    assert.equal(sent.length, 1);
    assert.match(sent[0].content[0].text, /^\[Card answer: q /u);
    assert.equal(sent[0].source.kind, CARD_SOURCE);
    assert.equal(isValidInteraction(sent[0]), true, 'the decision is a valid interaction for the next step');
    assert.deepEqual(receiptOf(sent[0]), { v: 1, kind: 'question', id: 'q', rev: version.rev, via: 'chat', event: 'answered', answers: { q: 'a' } });
    assert.equal(latestOf(store.read(), 'q').phase, 'answered');
  } finally { off(); }
});

test('a pressed button carries what was chosen and how it went', async () => {
  const store = ledger();
  const off = registerCardHandlers();
  try {
    const { version } = await store.post(session, 'b', { title: 'Apply?', note: 'Two fixes', actions: [{ id: 'go', label: 'Go', reply: true }] });
    const sent = [];
    const agent = { session, steer: message => { sent.push(message); return true; } };
    const outcome = await act({ logger }, { agent, rawInput: JSON.stringify({ id: 'b', rev: version.rev, action: 'act', key: 'go', via: 'chat' }) }, store);
    assert.equal(outcome.kind, 'success');
    assert.equal(sent.length, 1);
    const receipt = receiptOf(sent[0]);
    assert.equal(receipt.event, 'selected');
    assert.equal(receipt.action, 'go');
    assert.equal(receipt.label, 'Go');
    assert.equal(receipt.kind, 'card');
    assert.equal(receipt.via, 'chat');
    assert.equal(receipt.rev, version.rev);
    assert.equal(typeof receipt.at, 'number');
  } finally { off(); }
});

test('a close written in the user\'s words leaves a receipt with the comment', async () => {
  const store = ledger();
  const { version } = await store.post(session, 'b', { title: 'Apply?', note: 'Two fixes', actions: [{ id: 'go', label: 'Go', reply: true }] });
  const sent = [];
  const agent = { session, steer: message => { sent.push(message); return true; } };
  const outcome = await act({ logger }, { agent, rawInput: JSON.stringify({ id: 'b', rev: version.rev, action: 'dismiss', said: '先不执行', via: 'chat' }) }, store);
  assert.equal(outcome.kind, 'success');
  assert.deepEqual(receiptOf(sent[0]), { v: 1, kind: 'card', id: 'b', rev: version.rev, via: 'chat', event: 'dismissed', comment: '先不执行' });
  assert.equal(latestOf(store.read(), 'b').phase, DISMISSED);
});

test('only the current revision takes a decision; an old button or notice cannot resubmit', async () => {
  const store = ledger();
  const first = (await store.post(session, 'q', question)).version;
  const current = (await store.post(session, 'q', { ...question, title: 'Which one?' })).version;
  const sent = [];
  const agent = { session, steer: message => { sent.push(message); return true; } };
  const runtime = { ...runtimeOf(store), handlers: new Map([['question', { answer: ({ answer }) => ({ text: `answer ${answer.q}` }) }]]) };
  const submit = (rev, via) => act({ logger }, { agent, rawInput: JSON.stringify({ id: 'q', rev, action: 'answer', answers: { q: 'a' }, via }) }, store, runtime);
  for (const via of ['chat', 'notice']) {
    const refused = await submit(first.rev, via);
    assert.equal(refused.kind, 'error');
    assert.match(refused.text, /newer version/u);
  }
  assert.equal(sent.length, 0, 'a superseded revision delivers nothing');
  assert.equal((await submit(current.rev, 'chat')).kind, 'success');
  assert.equal(sent.length, 1);
  const again = await submit(current.rev, 'notice');
  assert.equal(again.kind, 'error');
  assert.match(again.text, /already handled/u);
  assert.equal(sent.length, 1, 'a settled revision cannot be submitted twice');
});

test('a message the user writes instead retires every card that was waiting', async () => {
  const store = ledger();
  await store.post(session, 'a', question);
  await store.post(session, 'b', { kind: 'question', title: 'Also?', questions: [{ id: 'x', prompt: 'Also?', options: [{ value: 'y', label: 'Y' }, { value: 'n', label: 'N' }] }] });
  assert.equal(waiting(store.read()).length, 2);
  const calls = [];
  const runtime = runtimeOf(store);
  const commands = {
    async execute(callAgent, line) {
      const raw = line.slice(line.indexOf(' ') + 1);
      calls.push(JSON.parse(raw));
      return { result: await act({ logger }, { agent: callAgent, rawInput: raw }, store, runtime) };
    },
  };
  let listener;
  const ctx = {
    effect: register => register(),
    on: (name, fn) => { if (name === 'session/event') listener = fn; },
    get: name => name === 'agents' ? { get: id => id === session.id ? agent : undefined } : commands,
    logger,
  };
  const agent = { session, steer: () => true };
  const off = installUnanswered(ctx, { applies: () => true });
  // The listener settles through the profile-level ledger the installed layer binds.
  const wired = ledgerRuntime.store;
  ledgerRuntime.store = store;
  try {
    listener(session, { type: 'user/message', data: { source: { kind: 'deeper-ptc-system' } } });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(calls.length, 0, 'a notice never retires a card');
    listener(session, { type: 'user/message', data: { source: { kind: 'user' } } });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.action, 'unanswer');
      assert.equal(call.via, 'message');
      assert.equal(call.sessionId, session.id);
    }
    assert.equal(waiting(store.read()).length, 0);
    assert.equal(latestOf(store.read(), 'a').phase, UNANSWERED);
    assert.equal(latestOf(store.read(), 'b').phase, UNANSWERED);
    assert.equal(isWaiting(latestOf(store.read(), 'a')), false, 'the card can no longer be answered');
  } finally { ledgerRuntime.store = wired; off?.(); }
});

test('an idle cancellation is written into the session and opens no round', async () => {
  const appended = [];
  const steered = [];
  const target = {
    status: 'idle',
    session: { id: session.id, append(type, data, options) { appended.push({ type, data, options }); return { seq: 9 }; } },
    steer(message) { steered.push(message); return true; },
  };
  const receipt = cardResult({ kind: 'task-confirm', id: 'task-1', rev: 7, task: 3 }, 'chat', 'cancelled', { status: 'dropped', continue: false });
  assert.equal(await sendResult(target, { text: 'The task was cancelled.', summary: '取消任务', receipt }), true);
  assert.deepEqual(steered, [], 'a goodbye does not open a model round');
  assert.equal(appended.length, 1);
  assert.equal(appended[0].type, 'user/message');
  assert.deepEqual(appended[0].options, { surfaceOp: 'append' });
  const message = appended[0].data;
  assert.equal(message.role, 'user');
  assert.equal(message.source.kind, CARD_SOURCE);
  assert.equal(message.source.form, 'notice');
  assert.equal(message.source.summary, '取消任务');
  assert.deepEqual(receiptOf(message), { v: 1, ...receipt });
});

// The contract the task layer uses when the user drops a task: the view names the event and the details,
// the ledger turns them into the receipt, and an idle agent gets the receipt in its next input.
test('a handler that cancels while the agent is idle writes the receipt into the session', async () => {
  const store = ledger();
  const appended = [];
  const steered = [];
  const agent = {
    status: 'idle',
    session: { id: session.id, append(type, data, options) { appended.push({ type, data, options }); return { seq: 3 }; } },
    steer(message) { steered.push(message); return true; },
  };
  const runtime = { ...runtimeOf(store), handlers: new Map([['question', {
    answer: () => ({ text: 'The user dropped the task.', event: 'cancelled', details: { status: 'dropped', continue: false } }),
  }]]) };
  const { version } = await store.post(session, 'q', question);
  const outcome = await act({ logger }, { agent, rawInput: JSON.stringify({ id: 'q', rev: version.rev, action: 'answer', answers: { q: 'a' }, via: 'chat' }) }, store, runtime);
  assert.equal(outcome.kind, 'success');
  assert.deepEqual(steered, [], 'the cancellation starts no round');
  assert.equal(appended.length, 1);
  const receipt = receiptOf(appended[0].data);
  assert.equal(receipt.event, 'cancelled');
  assert.equal(receipt.status, 'dropped');
  assert.equal(receipt.continue, false);
  assert.equal(receipt.via, 'chat');
  assert.equal(latestOf(store.read(), 'q').phase, 'answered');
});

test('a cancellation while a step is open enters that step; a session that cannot append falls back', async () => {
  const steered = [];
  const running = {
    status: 'running',
    session: { id: session.id, append() { throw new Error('the step is open: nothing is appended'); } },
    steer(message) { steered.push(message); return true; },
  };
  const receipt = cardResult({ kind: 'task-confirm', id: 'task-2', rev: 3 }, 'chat', 'cancelled', { status: 'dropped' });
  assert.equal(await sendResult(running, { text: 'Cancelled.', receipt }), true);
  assert.equal(steered.length, 1);
  assert.deepEqual(receiptOf(steered[0]), { v: 1, ...receipt });
  const bare = { status: 'idle', session: { id: session.id }, steer(message) { steered.push(message); return true; } };
  assert.equal(await sendResult(bare, { text: 'Cancelled.', receipt }), true);
  assert.equal(steered.length, 2, 'without session.append the message is steered as before');
  assert.equal(await sendResult(undefined, { text: 'nobody there' }), false);
});

test('a lasting hold keeps a round that would open without the user', async () => {
  const g = gateHarness();
  g.set(false, true);
  let entered = false;
  const pending = g.listener({ agent: g.agent, messages: [msg('job', 'job done')], turn: 2, step: 1 },
    async () => { entered = true; return { kind: 'enter', messages: [] }; });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(entered, false, 'a finished job does not open a round during a hold');
  g.inbox.nextStep.push(msg('user', 'resume please'));
  g.listeners.get('agent/inbox/inserted')({ agent: g.agent });
  const decision = await pending;
  assert.deepEqual(decision.messages.map(message => message.id), ['resume please', 'job done'], 'the user first, then what arrived');
});

test('a hold keeps the user\'s own turn and later steps of it, and queues notices behind the user', async () => {
  const g = gateHarness();
  g.set(false, true);
  await g.outbox.notify(g.agent, 'toggle', 'switched', undefined, { wake: false });
  assert.equal(g.outbox.pending(session.id), 1, 'a hold queues a notice that would otherwise open a round');
  let entered = 0;
  const decision = await g.listener({ agent: g.agent, messages: [msg('user', 'do it')], turn: 3, step: 1 },
    async () => { entered += 1; return { kind: 'enter', messages: [] }; });
  assert.equal(entered, 1, 'the turn the user opened goes on');
  assert.equal(decision.messages[0].id, 'do it');
  assert.match(decision.messages.at(-1).content[0].text, /switched/u);
  assert.equal(g.outbox.pending(session.id), 0);
  await g.listener({ agent: g.agent, messages: [msg('job', 'later')], turn: 3, step: 2 },
    async () => { entered += 1; return { kind: 'enter', messages: [] }; });
  assert.equal(entered, 2, 'a later step of the same turn is not held');
});

test('a decision without a receipt keeps the old single-block message', async () => {
  const steered = [];
  const agent = { status: 'running', session, steer: message => { steered.push(message); return true; } };
  await sendResult(agent, { text: 'plain', summary: 's' });
  assert.equal(steered.length, 1);
  assert.deepEqual(steered[0].content, [{ type: 'text', text: 'plain' }]);
  assert.equal(steered[0].source.kind, CARD_SOURCE);
});
