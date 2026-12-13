// The interruption note: a chat message that writes past waiting cards tells the next request which
// revisions it locked and in the user's own words, and asks for them on fresh cards; while nothing is
// written past, the part is not there at all (lib/context/card-interruption.mjs, lib/interaction/unanswered.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { act } from '../lib/interaction/ledger.mjs';
import { LEDGER_EVENT, UNANSWERED, blankLedger, foldLedger, latestOf, records, waiting } from '../lib/interaction/ledger-state.mjs';
import { installUnanswered } from '../lib/interaction/unanswered.mjs';
import { INTERRUPTION_PART } from '../lib/context/card-interruption.mjs';
import { liveParts } from '../lib/context/context-parts.mjs';

const logger = { warn() {} };
const question = { kind: 'question', title: 'Which?', questions: [{ id: 'q', prompt: 'Which?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };
const also = { kind: 'question', title: 'Also?', questions: [{ id: 'x', prompt: 'Also?', options: [{ value: 'y', label: 'Y' }, { value: 'n', label: 'N' }] }] };

function ledger() {
  let state = blankLedger();
  let seq = 0;
  const store = {
    enabled: () => true,
    read: () => state,
    async append(_session, record) { state = foldLedger(state, { type: LEDGER_EVENT, seq: ++seq, data: record }); },
    async post(_session, id, body, extra = {}) {
      await store.append(_session, records.show(state, id, body, extra));
      return { state, version: latestOf(state, id) };
    },
  };
  return store;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const userMessage = (text, seq = 1) => ({ type: 'user/message', seq, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } });
const assistantReply = (seq = 2) => ({ type: 'assistant/message', seq, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'noted' }] } } });

function harness() {
  const store = ledger();
  const runtime = { store, handlers: new Map(), sources: new Set() };
  const session = { id: 's-interrupt', header: { agentPreset: 'deeper-ptc' } };
  const agent = { session, steer: () => true };
  const commands = {
    async execute(callAgent, line) {
      const raw = line.slice(line.indexOf(' ') + 1);
      return { result: await act({ logger }, { agent: callAgent, rawInput: raw }, store, runtime) };
    },
  };
  const disposers = [];
  let listener;
  const ctx = {
    logger,
    effect(register) { disposers.push(register()); },
    on(name, fn) { if (name === 'session/event') listener = fn; },
    get(name) { return name === 'agents' ? { get: id => id === session.id ? agent : undefined } : commands; },
    inject(_deps, callback) { callback({ systemPrompt: { context: () => () => {} }, effect: register => disposers.push(register()) }); },
  };
  installUnanswered(ctx, { applies: () => true, runtime });
  const part = () => liveParts({ agent }, () => {}).find(row => row.name === INTERRUPTION_PART);
  return { store, session, agent, part, emit: event => listener(session, event), dispose: () => { for (const off of disposers) off?.(); } };
}

test('without an interruption the part never appears', async () => {
  const quiet = harness();
  try {
    quiet.emit(userMessage('just thinking out loud'));
    await tick();
    assert.equal(quiet.part(), undefined, 'a message that writes past no card records no interruption');
  } finally { quiet.dispose(); }
  const notice = harness();
  try {
    await notice.store.post(notice.session, 'q', question);
    notice.emit({ type: 'user/message', seq: 1, data: { source: { kind: 'deeper-ptc-system' }, content: [{ type: 'text', text: 'notice' }] } });
    await tick();
    assert.equal(notice.part(), undefined, 'a notice is not the user: it unlocks no card');
    assert.deepEqual(waiting(notice.store.read()).map(version => version.id), ['q'], 'the card still waits');
  } finally { notice.dispose(); }
});

test('a message that writes past waiting cards names their revisions and the user’s words, and asks for fresh cards', async () => {
  const h = harness();
  try {
    const { version: first } = await h.store.post(h.session, 'q', question);
    const { version: second } = await h.store.post(h.session, 'also', also);
    assert.deepEqual(waiting(h.store.read()).map(version => version.id), ['q', 'also']);
    const said = 'Use B and skip the second question.';
    h.emit(userMessage(said));
    const part = h.part();
    assert.ok(part !== undefined, 'the next request carries the interruption');
    assert.equal(part.title, 'Chat interrupted a decision');
    for (const [id, version, kind] of [['q', first, 'question'], ['also', second, 'question']]) {
      assert.ok(part.text.includes(JSON.stringify({ id, rev: version.rev, kind })), id + ' rev ' + version.rev + ' is named');
    }
    assert.ok(part.text.includes(JSON.stringify(said)), 'the user’s own words are there');
    assert.match(part.text, /never a confirmation/u);
    assert.match(part.text, /re-ask every pending decision on a fresh card, the same id at a new revision/u);
    await tick();
    assert.equal(waiting(h.store.read()).length, 0, 'the cards are settled as unanswered');
    assert.equal(latestOf(h.store.read(), 'q').phase, UNANSWERED);
    assert.equal(latestOf(h.store.read(), 'also').phase, UNANSWERED);
    h.emit(assistantReply(9));
    assert.equal(h.part(), undefined, 'the note lasts one step: the model’s own response ends it');
  } finally { h.dispose(); }
});

test('a newer message only restates the cards it writes past, never one already settled', async () => {
  const h = harness();
  try {
    const { version } = await h.store.post(h.session, 'q', question);
    h.emit(userMessage('first thought', 1));
    await tick();
    h.emit(userMessage('second thought', 2));
    const part = h.part();
    assert.ok(part.text.includes(JSON.stringify({ id: 'q', rev: version.rev, kind: 'question' })), 'the locked revision stays named');
    assert.ok(part.text.includes(JSON.stringify('first thought')), 'the message that settled it is the one quoted');
    assert.ok(!part.text.includes(JSON.stringify('second thought')), 'a message with nothing left to settle records nothing');
  } finally { h.dispose(); }
});

test('a revision whose action is still running keeps its own outcome and is not named as locked', async () => {
  const h = harness();
  try {
    const { version: open } = await h.store.post(h.session, 'q', question);
    const { version: running } = await h.store.post(h.session, 'busy', also);
    await h.store.append(h.session, records.phase(running, 'stopping'));
    h.emit(userMessage('go ahead without me', 3));
    const part = h.part();
    assert.ok(part.text.includes(JSON.stringify({ id: 'q', rev: open.rev, kind: 'question' })), 'the open revision is locked');
    assert.ok(!part.text.includes('"id":"busy"'), 'the running one is left to settle itself');
    await tick();
    assert.equal(latestOf(h.store.read(), 'busy').phase, 'stopping');
    assert.equal(latestOf(h.store.read(), 'q').phase, UNANSWERED);
  } finally { h.dispose(); }
});
