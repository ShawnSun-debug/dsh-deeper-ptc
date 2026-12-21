// The interaction core on its own: the ledger fold and views, the one card command, the gate before
// every model step, and the notice queue behind the user.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANSWERED, LEDGER_EVENT, UNANSWERED, archivedReason, blankLedger, foldLedger, isWaiting, latestOf, records, waiting }
  from '../lib/interaction/ledger-state.mjs';
import { act, awaitingUser, install, ledgerRuntime, registerHandler } from '../lib/interaction/ledger.mjs';
import { CARD_WAITS, installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';
import { CARD_SOURCE, PROJECT_SOURCE, SYSTEM_SOURCE, isValidInteraction } from '../lib/interaction/sources.mjs';
import { PARENT_SOURCE } from '../lib/interaction/parent-questions.mjs';
import { memoryLedger } from './harness.mjs';
import { gateHarness, gateMessage as msg } from './harness.mjs';
import { postStored } from '../lib/cards/card-post.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const display = { title: 'Results', note: '48 rows' };
const buttons = { title: 'Apply?', note: 'Two fixes', actions: [{ id: 'go', label: 'Go', reply: true }] };
const question = { kind: 'question', title: 'Which?', questions: [{ id: 'q', prompt: 'Which?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };

test('the ledger keeps every version; only the newest takes actions, and a waiting card stays answerable in later turns', async () => {
  const store = memoryLedger();
  store.turn(1);
  await store.post(session, 'd', display);
  await store.post(session, 'b', buttons);
  await store.post(session, 'q', question);
  assert.deepEqual(waiting(store.read()).map(v => v.id), ['b', 'q'], 'a display card never waits; buttons and questions do');
  const first = latestOf(store.read(), 'q');
  await store.post(session, 'q', { ...question, title: 'Which one?' });
  assert.equal(store.read().versions.filter(v => v.id === 'q').length, 2, 'showing a card again adds a version');
  assert.equal(archivedReason(store.read(), first), 'superseded');
  assert.equal(waiting(store.read()).length, 2, 'only the newest version of a card counts');

  store.turn(2);
  assert.equal(archivedReason(store.read(), latestOf(store.read(), 'd')), 'earlier-turn', 'a display card is history after its turn');
  assert.equal(archivedReason(store.read(), latestOf(store.read(), 'q')), undefined, 'a waiting card is still answerable');
  await store.append(session, records.phase(latestOf(store.read(), 'q'), ANSWERED, { answers: { q: 'a' }, at: 1, via: 'chat' }));
  const answered = latestOf(store.read(), 'q');
  assert.equal(isWaiting(answered), false);
  assert.equal(answered.result.via, 'chat', 'the surface that settled it is kept');
  assert.equal(archivedReason(store.read(), answered), 'earlier-turn', 'once settled, a card from an earlier turn is archived');
  await store.append(session, records.dismiss(latestOf(store.read(), 'b')));
  assert.equal(archivedReason(store.read(), latestOf(store.read(), 'b')), 'dismissed');
  assert.equal(waiting(store.read()).length, 0);
});

test('a malformed record changes nothing; a question for the parent keeps its address', async () => {
  const store = memoryLedger();
  const before = store.read();
  await store.append(session, { v: 2, op: 'show', id: '', rev: 1, body: display });
  await store.append(session, { v: 2, op: 'show', id: 'x', rev: 1, body: { kind: 'question', questions: [] } });
  await store.append(session, { v: 9, op: 'show', id: 'x', rev: 1, body: display });
  await store.append(session, { v: 2, op: 'phase', id: 'nope', rev: 7, phase: ANSWERED });
  assert.deepEqual(store.read().versions, before.versions);
  await store.post(session, 'p', question, { to: 'parent' });
  assert.equal(latestOf(store.read(), 'p').to, 'parent');
  await store.post(session, 'u', question, { to: 'someone' });
  assert.equal(latestOf(store.read(), 'u').to, undefined, 'only the parent is a recipient');
});

test('a fork owns only the cards posted after it started', () => {
  let state = { ...blankLedger(), delegated: true, own: 3 };
  state = foldLedger(state, { type: LEDGER_EVENT, seq: 2, data: records.show(state, 'inherited', buttons) });
  state = foldLedger(state, { type: LEDGER_EVENT, seq: 4, data: records.show(state, 'own', buttons) });
  assert.deepEqual(waiting(state).map(v => v.id), ['own']);
});

test('the card command settles a card only from a user surface, delivers the decision before recording it, and leaves the card open when a handler fails', async () => {
  const store = memoryLedger();
  const runtime = { store, handlers: new Map(), sources: new Set() };
  const order = [];
  const agent = { session, steer: message => order.push(['steer', message.source.kind, isWaiting(latestOf(store.read(), 'q'))]) };
  const ctx = { logger: { warn() {} } };
  const { version } = await store.post(session, 'q', question);
  const line = extra => ({ agent, rawInput: JSON.stringify({ id: 'q', rev: version.rev, action: 'answer', answers: { q: 'b' }, sessionId: session.id, ...extra }) });

  assert.match((await act(ctx, line({}), store, runtime)).text, /Only the user/u, 'no surface, no answer');
  assert.match((await act(ctx, line({ via: 'chat', sessionId: 'other' }), store, runtime)).text, /another conversation/u);
  assert.match((await act(ctx, { agent, rawInput: JSON.stringify({ id: 'q', rev: version.rev, action: 'unanswer', via: 'chat' }) }, store, runtime)).text, /Only the user/u,
    'unanswered comes only from the chat message');
  assert.match((await act(ctx, line({ via: 'chat', answers: { q: 'zzz' } }), store, runtime)).text, /option/u);

  runtime.handlers.set('question', { answer: () => { throw new Error('cannot apply'); } });
  assert.deepEqual(await act(ctx, line({ via: 'chat' }), store, runtime), { kind: 'error', text: 'cannot apply' });
  assert.equal(isWaiting(latestOf(store.read(), 'q')), true, 'a failed handler keeps the card open');

  runtime.handlers.set('question', { answer: () => ({ text: 'answered b', summary: 'b' }) });
  assert.equal((await act(ctx, line({ via: 'chat' }), store, runtime)).kind, 'success');
  assert.deepEqual(order, [['steer', CARD_SOURCE, true]], 'the agent has the decision while the card still waits');
  assert.equal(latestOf(store.read(), 'q').phase, ANSWERED);
  assert.match((await act(ctx, line({ via: 'chat' }), store, runtime)).text, /already handled/u);

  const { version: later } = await store.post(session, 'q2', question);
  const unanswer = { agent, rawInput: JSON.stringify({ id: 'q2', rev: later.rev, action: 'unanswer', via: 'message' }) };
  assert.equal((await act(ctx, unanswer, store, runtime)).kind, 'success');
  assert.equal(latestOf(store.read(), 'q2').phase, UNANSWERED);
  assert.match((await act(ctx, unanswer, store, runtime)).text, /wrote in the chat/u);
});

test('a turned-off kind cannot be answered and does not wait; outside sources wait like cards', async () => {
  const store = memoryLedger();
  const { version } = await store.post(session, 'q', question);
  const runtime = { store: { ...store, enabled: kind => kind !== 'question' }, handlers: new Map(), sources: new Set() };
  assert.equal(awaitingUser(session, runtime), false);
  const result = await act({}, { agent: { session }, rawInput: JSON.stringify({ id: 'q', rev: version.rev, action: 'answer', answers: { q: 'a' }, via: 'chat' }) }, runtime.store, runtime);
  assert.match(result.text, /turned off/u);
  runtime.sources.add({ waiting: () => [{ key: 'proposal', title: 'Rule' }] });
  assert.equal(awaitingUser(session, runtime), true);
  const off = registerHandler('probe', {});
  assert.equal(ledgerRuntime.handlers.has('probe'), true);
  off();
  assert.equal(ledgerRuntime.handlers.has('probe'), false);
});

test('only the user\'s chat, their card decisions and project decisions are valid interactions', () => {
  for (const kind of ['user', CARD_SOURCE, PROJECT_SOURCE, 'deeper-ptc-brief']) assert.equal(isValidInteraction({ source: { kind } }), true, kind);
  for (const kind of [SYSTEM_SOURCE, PARENT_SOURCE, 'agent-message', 'job', 'schedule', undefined]) assert.equal(isValidInteraction({ source: { kind } }), false, String(kind));
});

// ---- The gate ---------------------------------------------------------------------------------

const activeTimeouts = () => process.getActiveResourcesInfo().filter(name => name === 'Timeout').length;

test('the gate holds a step while a card waits, until the user writes; their message goes first', async () => {
  const g = gateHarness();
  g.set(true);
  let done = false;
  const pending = g.step([msg('job', 'job done')]).then(decision => { done = true; return decision; });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(done, false, 'a job result does not continue the work');
  g.inbox.nextStep.push(msg(PARENT_SOURCE, 'parent answer'));
  g.wake();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(done, false, 'information never releases a card the user owes');
  g.inbox.nextStep.push(msg('user', 'do b'));
  g.wake();
  const decision = await pending;
  assert.deepEqual(decision.messages.map(m => m.id), ['do b', 'job done', 'parent answer']);
});

test('a settled card releases the held step with what arrived; nothing waits, nothing is held', async () => {
  const g = gateHarness();
  g.set(true);
  const pending = g.step([]);
  g.inbox.nextStep.push(msg(PARENT_SOURCE, 'parent answer'));
  g.set(false);
  const decision = await pending;
  assert.deepEqual(decision.messages.map(m => m.id), ['parent answer'], 'a subagent wakes on its parent\'s answer once the card settles');
  let called = false;
  const listener = g.listeners.get('agent/pre-step');
  await listener({ agent: g.agent, messages: [msg('job')] }, async () => { called = true; return { kind: 'enter', messages: [] }; });
  assert.equal(called, true);
});

test('long work holds the step as well; stopping ends the wait without the model', async () => {
  const g = gateHarness();
  g.set(false, { busy: true });
  const controller = new AbortController();
  let entered = false;
  const pending = g.listeners.get('agent/pre-step')({ agent: g.agent, messages: [], signal: controller.signal }, async () => { entered = true; return { kind: 'enter', messages: [] }; });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(entered, false);
  controller.abort();
  await pending;
  assert.equal(entered, true, 'the host decides what an aborted step does');
});

test('a held step is kept alive by its ref\'d poll timer and clears it when the card settles', async () => {
  const g = gateHarness();
  g.set(true);
  const before = activeTimeouts();
  const pending = g.step([]);
  assert.equal(activeTimeouts(), before + 1, 'the poll timer holds the event loop while the step waits');
  g.set(false);
  assert.deepEqual(await pending, { kind: 'enter', messages: [] });
  assert.equal(activeTimeouts(), before, 'the timer is cleared once the wait settles');
});

test('aborting or disposing the gate releases the held step and its poll timer', async () => {
  const before = activeTimeouts();
  const g = gateHarness();
  g.set(false, { busy: true });
  const controller = new AbortController();
  const aborted = g.listeners.get('agent/pre-step')({ agent: g.agent, messages: [], signal: controller.signal }, async () => ({ kind: 'enter', messages: [] }));
  assert.equal(activeTimeouts(), before + 1);
  controller.abort();
  await aborted;
  assert.equal(activeTimeouts(), before, 'aborting clears the timer');

  const listeners = new Map();
  let dispose;
  const ctx = { on: (name, fn) => listeners.set(name, fn), effect: factory => { dispose = factory(); }, logger: { debug() {} } };
  let waits = true;
  const outbox = createOutbox({ awaiting: () => waits });
  installGate(ctx, { awaiting: () => waits, applies: () => true, outbox, pollMs: 50 });
  const inbox = { nextStep: [], nextTurn: [], claim() { return []; } };
  const agent = { id: 'a2', session: { id: 's2', header: { agentPreset: 'deeper-ptc' } }, inbox };
  const held = listeners.get('agent/pre-step')({ agent, messages: [], turn: 1 }, async () => ({ kind: 'enter', messages: [] }));
  assert.equal(activeTimeouts(), before + 1);
  dispose();
  await held;
  assert.equal(activeTimeouts(), before, 'disposing clears the timer');
});

test('while a card waits, tools that change something are refused; reading stays available', () => {
  const g = gateHarness();
  const pre = g.listeners.get('tools/pre-execute');
  const allow = () => ({ kind: 'allow' });
  g.set(true);
  assert.deepEqual(pre({ name: 'bash', agent: g.agent }, allow), { kind: 'deny', reason: CARD_WAITS });
  assert.deepEqual(pre({ name: 'project_cards', arguments: { action: 'write' }, agent: g.agent }, allow).kind, 'deny');
  assert.equal(pre({ name: 'project_cards', arguments: { action: 'read' }, agent: g.agent }, allow).kind, 'allow');
  assert.equal(pre({ name: 'read', agent: g.agent }, allow).kind, 'allow');
  for (const method of ['getCapabilities', 'listApps', 'findApps', 'getApp', 'listWindows', 'screenshot', 'getState', 'listActions', 'getActionSchema']) {
    assert.equal(pre({ name: 'cua', arguments: { method }, agent: g.agent }, allow).kind, 'allow', `cua.${method}`);
  }
  for (const method of ['click', 'typeText', 'performAction', 'launchApp']) {
    assert.equal(pre({ name: 'cua', arguments: { method }, agent: g.agent }, allow).kind, 'deny', `cua.${method}`);
  }
  g.set(false);
  assert.equal(pre({ name: 'bash', agent: g.agent }, allow).kind, 'allow');
});

test('a conversation the gate does not cover is never held', async () => {
  const g = gateHarness({ applies: () => false });
  g.set(true);
  const decision = await g.step([]);
  assert.deepEqual(decision, { kind: 'enter', messages: [] });
});

// ---- The notice queue -------------------------------------------------------------------------

test('notices go at once when nothing waits, queue behind the user while a card waits, and a quiet notice waits for a valid interaction', async () => {
  let waits = false;
  const outbox = createOutbox({ awaiting: () => waits });
  const sent = [];
  const agent = { session, steer: message => sent.push(message) };
  assert.equal(await outbox.notify(agent, 'task', 'reminder'), 'sent');
  assert.equal(sent.length, 1);
  assert.match(sent[0].content[0].text, /^\[Deeper PTC · task\]\nreminder$/u);
  assert.equal(sent[0].source.kind, SYSTEM_SOURCE);

  waits = true;
  assert.equal(await outbox.notify(agent, 'continue', 'round 1', undefined, { key: 'round' }), 'queued');
  assert.equal(await outbox.notify(agent, 'continue', 'round 2', undefined, { key: 'round' }), 'queued');
  assert.equal(await outbox.notify(agent, 'toggle', 'deep sleep on', undefined, { wake: false }), 'queued');
  assert.equal(outbox.pending(session.id), 2, 'a notice with the same key replaces the queued one');
  waits = false;
  assert.equal(await outbox.notify(agent, 'toggle', 'quiet', undefined, { wake: false }), 'queued', 'a quiet notice never opens a turn');

  const woke = outbox.drain(session.id, false);
  assert.deepEqual(woke.map(m => m.content[0].text.split('\n')[1]), ['round 2'], 'without the user only waking notices go');
  assert.equal(outbox.pending(session.id), 2);
  const behind = outbox.drain(session.id, true);
  assert.deepEqual(behind.map(m => m.content[0].text.split('\n')[1]), ['deep sleep on', 'quiet'], 'the rest travel behind the user, in order');
  assert.equal(outbox.pending(session.id), 0);
});

test('the gate appends queued notices after the user\'s decision', async () => {
  const g = gateHarness();
  g.set(true);
  await g.outbox.notify(g.agent, 'toggle', 'switched', undefined, { wake: false });
  const pending = g.step([]);
  g.inbox.nextStep.push(msg('user', 'go on'));
  g.wake();
  const decision = await pending;
  assert.equal(decision.messages[0].id, 'go on');
  assert.match(decision.messages[1].content[0].text, /switched/u);
});

test('ledger projection records sessionId on init and uses stateVersion 8', async () => {
  let registered;
  const ctx = {
    sessionProjections: {
      async register(spec) {
        registered = spec;
        return { stateOf: () => undefined };
      },
    },
    commands: { register() {} },
    on() { return () => {}; },
    effect(fn) { return fn(); },
  };
  await install(ctx, async () => async () => {});
  assert.equal(registered.stateVersion, 8);
  const main = registered.init({ id: 'session-A' });
  assert.equal(main.sessionId, 'session-A');
  assert.equal(main.delegated, undefined);
  assert.doesNotThrow(() => registered.stateSchema.parse(main));
  assert.equal(registered.init({}).sessionId, undefined);
  const sub = registered.init({ id: 'sub-1', parentSession: 'session-A', delegationDepth: 1 }, 5);
  assert.equal(sub.sessionId, 'sub-1');
  assert.equal(sub.delegated, true);
  assert.equal(sub.own, 5);
});

test('cards posted together run one after another and keep distinct revisions and ids', async () => {
  const states = new Map();
  let definition;
  let seq = 0;
  const disposers = [];
  const ctx = { logger: { warn() {} }, commands: { register() {} },
    effect(register) { const dispose = register(); if (typeof dispose === 'function') disposers.push(dispose); },
    sessionProjections: { async register(def) { definition = def; return { dispose() {}, stateOf: session => states.get(session.id) }; } } };
  const appendRecord = async (session, event, data) => {
    // An async append lets the second concurrent post read before the first fold lands.
    await new Promise(resolve => setTimeout(resolve, 2));
    states.set(session.id, foldLedger(states.get(session.id) ?? definition.init({ id: session.id }), { type: event, seq: ++seq, data }));
  };
  const store = await install(ctx, async () => appendRecord);
  try {
    const [first, second] = await Promise.all([store.post(session, 'q', question), store.post(session, 'b', buttons)]);
    assert.notEqual(first.version.rev, second.version.rev, 'each post gets its own revision');
    assert.deepEqual(store.read(session).versions.map(version => version.id).sort(), ['b', 'q'], 'both cards survive');
    const [left, right] = await Promise.all([
      postStored(store, session, undefined, display), postStored(store, session, undefined, display)]);
    assert.notEqual(left.version.id, right.version.id, 'omitted ids are chosen inside the lock');
    assert.equal(store.read(session).seq, 4);
  } finally {
    for (const dispose of disposers.reverse()) dispose();
  }
});
