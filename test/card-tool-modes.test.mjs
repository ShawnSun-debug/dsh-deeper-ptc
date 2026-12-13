// ui_card is registered for the whole profile (lib/interaction/interaction.mjs), but only a Deeper PTC
// conversation holds the step after a card that asks (gate.mjs `applies`). On any other preset — safe
// mode, the official ptc preset — the question kind and the parent's answer are refused instead of
// claiming to wait, and a questions array without its kind is diagnosed as such.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardToolDefinition } from '../lib/cards/card-tools.mjs';
import { LEDGER_EVENT, blankLedger, foldLedger, isWaiting, latestOf, records } from '../lib/interaction/ledger-state.mjs';
import { parentRuntime } from '../lib/interaction/parent-questions.mjs';

// A ledger over the real fold, one state per conversation.
function ledger() {
  const states = new Map();
  let seq = 0;
  const read = session => states.get(session.id) ?? blankLedger();
  const store = {
    enabled: () => true,
    read,
    async append(session, record) { states.set(session.id, foldLedger(read(session), { type: LEDGER_EVENT, seq: ++seq, data: record })); },
    async post(session, id, body, extra = {}) {
      await store.append(session, records.show(read(session), id, body, extra));
      return { state: read(session), version: latestOf(read(session), id) };
    },
  };
  return { store };
}

const question = { kind: 'question', title: 'Which fixture?', questions: [{ id: 'dir', prompt: 'Which fixture?',
  options: [{ value: 'small', label: 'Small' }, { value: 'full', label: 'Full' }] }] };

// The host's preset projection, the one lib/core/session-preset.mjs reads first.
const preset = name => ({ get: service => service === 'agentPresets' ? { presetForSession: () => name } : undefined });

for (const [label, name] of [['safe mode', 'standard'], ['the official ptc preset', 'ptc']]) {
  test(`a question card in ${label} is refused where nothing holds the step, and names the host question tool`, async () => {
    const { store } = ledger();
    const session = { id: `plain-${name}`, header: { agentPreset: name } };
    const agent = { id: session.id, session };
    const prior = parentRuntime.ctx;
    parentRuntime.ctx = preset(name);
    try {
      await assert.rejects(cardToolDefinition({ store }).execute(question, { agent }), error => {
        assert.match(error.message, /Deeper PTC/u, 'the message says where a card waits');
        assert.match(error.message, /ask_user_question/u, 'and names the host tool to ask with instead');
        assert.doesNotMatch(error.message, /send_message/u, 'the user is here: this is not the subagent fallback');
        return true;
      });
      assert.equal(store.read(session).versions.length, 0, 'the refused card posted nothing');
    } finally { parentRuntime.ctx = prior; }
  });
}

test('a display card still posts on another preset: it never claims to wait', async () => {
  const { store } = ledger();
  const session = { id: 'plain-display', header: { agentPreset: 'standard' } };
  const agent = { id: session.id, session };
  const prior = parentRuntime.ctx;
  parentRuntime.ctx = preset('standard');
  try {
    const shown = await cardToolDefinition({ store }).execute({ title: 'Results', note: '48 rows' }, { agent });
    assert.match(shown.next, /continue your work/u);
    assert.equal(isWaiting(latestOf(store.read(session), shown.id)), false);
  } finally { parentRuntime.ctx = prior; }
});

test('a subagent on another preset is told to report to its parent with send_message', async () => {
  const { store } = ledger();
  const session = { id: 'kid-plain', header: { agentPreset: 'ptc', parentSession: 'main' } };
  const agent = { id: session.id, session, rootCallId: 'r1' };
  const prior = parentRuntime.ctx;
  parentRuntime.ctx = preset('ptc');
  try {
    await assert.rejects(cardToolDefinition({ store }).execute(question, { agent }), error => {
      assert.match(error.message, /Deeper PTC/u);
      assert.match(error.message, /send_message/u, 'the parent is who to ask, not the user');
      assert.doesNotMatch(error.message, /ask_user_question/u);
      return true;
    });
    assert.equal(store.read(session).versions.length, 0);
  } finally { parentRuntime.ctx = prior; }
});

test('answering a subagent card on another preset is refused and names send_message', async () => {
  const { store } = ledger();
  const session = { id: 'plain-answer', header: { agentPreset: 'standard' } };
  const prior = parentRuntime.ctx;
  parentRuntime.ctx = preset('standard');
  try {
    await assert.rejects(cardToolDefinition({ store }).execute({ answering: { agent: 'kid' }, values: { q: 'a' } }, { agent: { id: session.id, session } }),
      error => {
        assert.match(error.message, /Deeper PTC/u);
        assert.match(error.message, /send_message/u);
        return true;
      });
  } finally { parentRuntime.ctx = prior; }
});

test('a Deeper PTC conversation posts the same question card, and it still waits', async () => {
  const { store } = ledger();
  const session = { id: 'deep', header: { agentPreset: 'deeper-ptc' } };
  const agent = { id: session.id, session, rootCallId: 'r2' };
  const prior = parentRuntime.ctx;
  parentRuntime.ctx = preset('deeper-ptc');
  try {
    const tool = cardToolDefinition({ store });
    const posted = await tool.execute(question, { agent });
    assert.match(posted.status, /waiting for the user/u);
    assert.match(posted.next, /the conversation waits for them/u);
    assert.equal(isWaiting(latestOf(store.read(session), posted.id)), true, 'the card holds the next step');
    // The answering path is not refused by the preset rule here: it goes on to resolve the subagent.
    await assert.rejects(tool.execute({ answering: { agent: 'kid' }, values: { dir: 'small' } }, { agent }), /direct subagents/u);
  } finally { parentRuntime.ctx = prior; }
});

test('questions without the question kind are diagnosed as such, not as a card missing its body', async () => {
  const { store } = ledger();
  const session = { id: 'deep-kind', header: { agentPreset: 'deeper-ptc' } };
  const agent = { id: session.id, session };
  const prior = parentRuntime.ctx;
  parentRuntime.ctx = preset('deeper-ptc');
  try {
    await assert.rejects(cardToolDefinition({ store }).execute({ title: 'Which fixture?', questions: question.questions }, { agent }), error => {
      assert.match(error.message, /kind: "question"/u, 'the message names the missing kind');
      assert.doesNotMatch(error.message, /subtitle, blocks or a note/u, 'never the display-card shape error');
      return true;
    });
    assert.equal(store.read(session).versions.length, 0);
  } finally { parentRuntime.ctx = prior; }
});
