import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React from 'react';
import Renderer, { act as renderAct } from 'react-test-renderer';
import { createRuntime } from '../lib/runtime.js';
import { createDialogs } from '../lib/dialogs.js';
import { createCardDrafts } from '../../src/client/card-drafts.js';
import { CARD_WAITS, installGate } from '../../lib/interaction/gate.mjs';
import { createOutbox } from '../../lib/interaction/outbox.mjs';
import { act as applyCardAction, awaitingUser, ledgerRuntime, registerHandler } from '../../lib/interaction/ledger.mjs';
import { registerCardHandlers } from '../../lib/cards/card-handlers.mjs';
import { LEDGER_EVENT, STOPPED, ANSWERED, blankLedger, foldLedger, latestOf, records } from '../../lib/interaction/ledger-state.mjs';
import { pipelineControl } from './fixtures/dsh-tools-pipeline.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/dsh-tools/pipeline') {
      return { url: new URL('./fixtures/dsh-tools-pipeline.mjs', import.meta.url).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const SESSION_ID = 's1';
const allow = () => ({ kind: 'allow' });

function ledgerStore() {
  let state = { ...blankLedger(), sessionId: SESSION_ID };
  let seq = 0;
  const store = {
    enabled: () => true,
    read: () => state,
    append(session, record) {
      state = foldLedger(state, { type: LEDGER_EVENT, data: record, seq: ++seq });
    },
    async post(session, id, body, extra = {}) {
      await store.append(session, records.show(state, id, body, extra));
      return { state, version: latestOf(state, id) };
    },
  };
  return store;
}

async function withLedger(store, fn) {
  const previous = ledgerRuntime.store;
  const sources = new Set(ledgerRuntime.sources);
  ledgerRuntime.store = store;
  ledgerRuntime.sources.clear();
  try {
    return await fn();
  } finally {
    ledgerRuntime.store = previous;
    ledgerRuntime.sources.clear();
    for (const source of sources) ledgerRuntime.sources.add(source);
  }
}

function createTuiHarness(store) {
  const session = { id: SESSION_ID, header: { agentPreset: 'deeper-ptc' } };
  const agent = { session, steer: message => { steered.push(message); return true; } };
  const steered = [];
  const toasts = [];
  const commands = [];
  const gateCalls = [];
  const script = [];
  const listeners = new Map();
  const gateCtx = { on: (name, fn) => listeners.set(name, fn), effect() {}, logger: { debug() {} } };
  installGate(gateCtx, { awaiting: target => awaitingUser(target), applies: () => true,
    outbox: createOutbox({ awaiting: () => false }), pollMs: 1000 });
  const pre = listeners.get('tools/pre-execute');
  pipelineControl.gate = exec => {
    const decisions = [pre(exec, allow), pre(exec, allow)];
    gateCalls.push({ exec, decisions });
    return decisions[0];
  };
  pipelineControl.respond = undefined;
  let commandSeq = 0;
  const hostCtx = {
    logger: { warn() {}, debug() {} },
    get: () => undefined,
    tools: {
      // 0.3.0-rc.4 exposes scoped definitions through visible(scope) and registered(name, scope).
      visible: () => new Map([['fl_bash', { name: 'fl_bash' }]]),
      registered: name => name === 'fl_bash' ? { name: 'fl_bash' } : undefined,
    },
  };
  const commandService = {
    async execute(target, line, args, signal) {
      const prefix = '/deeper-ptc-card-act ';
      assert.ok(line.startsWith(prefix), line);
      const rawInput = line.slice(prefix.length);
      const commandId = 'tui-cmd-' + (++commandSeq);
      const result = await applyCardAction(hostCtx, { agent: target, rawInput, commandId, signal }, store);
      commands.push({ payload: JSON.parse(rawInput), commandId, result });
      return { result };
    },
    register() { return () => {}; },
  };
  const dialogService = {
    select: async ({ options }) => { const next = script.shift(); return typeof next === 'function' ? next(options) : next; },
    input: async () => script.shift(),
    confirm: async () => script.shift(),
  };
  const projections = {
    snapshot: () => ({ values: { deepPtcCards: store.read(session) } }),
    onChanged: () => () => {},
  };
  const ctx = {
    get(name) {
      if (name === 'agents') return { get: id => id === SESSION_ID ? agent : undefined };
      if (name === 'commands') return commandService;
      if (name === 'sessionProjections') return projections;
      if (name === 'tuiDialogs') return dialogService;
      if (name === 'tuiToast') return { show: message => { toasts.push(String(message)); return true; } };
      return undefined;
    },
    on() {},
    effect() {},
  };
  const runtime = createRuntime(ctx);
  runtime.setActive(SESSION_ID);
  runtime.refresh();
  const dialogs = createDialogs(ctx, { dialogs: true }, runtime);
  return {
    session, agent, runtime, dialogs, commands, gateCalls, steered, toasts, script, pre,
    refresh() { runtime.refresh(); },
    dispose() { runtime.dispose(); pipelineControl.gate = undefined; pipelineControl.respond = undefined; },
  };
}

test('a TUI card button runs its command past CARD_WAITS once and a replay is denied', async () => {
  const store = ledgerStore();
  const off = registerCardHandlers();
  const harness = createTuiHarness(store);
  try {
    await withLedger(store, async () => {
      const { version } = await store.post(SESSION_ID, 'btn1', {
        title: 'Run?', note: 'Check status', actions: [{ id: 'run', label: 'Run', run: { command: 'echo ok' } }],
      });
      harness.refresh();
      assert.deepEqual(
        harness.pre({ agent: harness.agent, callId: 'outside', name: 'fl_bash', arguments: { command: 'echo ok' } }, allow),
        { kind: 'deny', reason: CARD_WAITS },
        'a shell call outside the pressed button is refused while the card waits',
      );
      assert.deepEqual(harness.runtime.view.cards.waiting.map(card => card.id), ['btn1']);
      await harness.dialogs.pump();
      assert.equal(harness.commands.length, 1);
      assert.deepEqual(harness.commands[0].payload, {
        id: 'btn1', rev: version.rev, sessionId: SESSION_ID, via: 'tui', action: 'act', key: 'run', values: {},
      });
      assert.equal(harness.gateCalls.length, 1, 'the button command reached the host tool gate');
      const [{ exec, decisions }] = harness.gateCalls;
      assert.equal(exec.name, 'fl_bash');
      assert.equal(exec.callId, harness.commands[0].commandId);
      assert.equal(exec.arguments.command, 'echo ok');
      assert.deepEqual(decisions, [{ kind: 'allow' }, { kind: 'deny', reason: CARD_WAITS }], 'one pass, then denied');
      assert.equal(harness.commands[0].result.kind, 'success');
      const latest = latestOf(store.read(), 'btn1');
      assert.equal(latest.phase, STOPPED);
      assert.equal(latest.result.action, 'run');
      assert.equal(latest.result.via, 'tui');
      const receipt = harness.steered.at(-1)?.content?.find(block => block.type === 'text' && block.text.includes('[Deep PTC result]'));
      assert.ok(receipt, 'the model receives the card decision receipt');
      assert.equal(JSON.parse(receipt.text.slice('[Deep PTC result] '.length)).via, 'tui');
    });
  } finally {
    off();
    harness.dispose();
  }
});

test('a TUI card answer is blocked while its submission is in flight and can retry after the handler refuses it', async () => {
  const store = ledgerStore();
  let attempt = 0;
  let started;
  let fail;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const off = registerHandler('question', {
    answer: async () => {
      attempt += 1;
      if (attempt === 1) {
        started();
        await new Promise((_resolve, reject) => { fail = reject; });
      }
      return { text: 'Answer delivered', summary: 'Answered' };
    },
  });
  const harness = createTuiHarness(store);
  try {
    await withLedger(store, async () => {
      const { version } = await store.post(SESSION_ID, 'q1', { kind: 'question', title: 'Which?',
        questions: [{ id: 'q', prompt: 'Why?', type: 'text' }] });
      harness.refresh();
      harness.script.push('first answer');
      const first = harness.dialogs.pump();
      await startedPromise;
      const blocked = await harness.runtime.action('deeper-ptc-card-act', {
        id: 'q1', rev: version.rev, sessionId: SESSION_ID, via: 'tui', action: 'answer', answers: { q: 'second answer' },
      });
      assert.equal(blocked.kind, 'error');
      assert.match(blocked.text, /in progress/u);
      assert.equal(harness.commands.length, 1, 'the blocked submit returned while the first one still runs');
      assert.match(harness.commands[0].result.text, /in progress/u);
      assert.equal(latestOf(store.read(), 'q1').phase, 'open', 'the blocked attempt changed nothing');
      fail(new Error('ledger refused'));
      await first;
      assert.equal(harness.commands.length, 2);
      assert.equal(harness.commands[1].result.kind, 'error');
      assert.match(harness.commands[1].result.text, /ledger refused/u);
      assert.equal(latestOf(store.read(), 'q1').phase, 'open', 'a refused answer leaves the card waiting');
      harness.script.push('retry answer');
      await harness.dialogs.pump();
      assert.equal(harness.commands.length, 3);
      assert.equal(harness.commands[2].result.kind, 'success');
      const latest = latestOf(store.read(), 'q1');
      assert.equal(latest.phase, ANSWERED);
      assert.equal(latest.result.via, 'tui');
      assert.equal(attempt, 2, 'the retry after the refusal reached the handler');
      const receipt = harness.steered.at(-1)?.content?.find(block => block.type === 'text' && block.text.includes('[Deep PTC result]'));
      assert.ok(receipt, 'the retry delivered its decision receipt');
      assert.equal(JSON.parse(receipt.text.slice('[Deep PTC result] '.length)).via, 'tui');
    });
  } finally {
    off();
    harness.dispose();
  }
});

function probeDraft(drafts, id) {
  let current;
  function Probe() {
    const [text, setText] = drafts.useField(id, 'answers', () => ({ q: '' }));
    const pending = drafts.usePending(id);
    current = { text, setText, pending };
    return null;
  }
  let view;
  return {
    get state() { return current; },
    async mount() { await renderAct(async () => { view = Renderer.create(React.createElement(Probe)); }); },
    async unmount() { await renderAct(async () => { view.unmount(); }); },
  };
}

test('the shared card draft lock blocks writes while a submission runs and releases on rejection and settle', async () => {
  const drafts = createCardDrafts({ React });
  const card = { id: 'q1', rev: 3 };
  const id = drafts.ledgerKey('session-A', card);
  const other = drafts.ledgerKey('session-B', card);
  assert.notEqual(id, other, 'drafts are isolated by conversation');
  const probe = probeDraft(drafts, id);
  await probe.mount();
  try {
    await renderAct(async () => probe.state.setText({ q: 'A draft' }));
    assert.deepEqual(probe.state.text, { q: 'A draft' });
    await renderAct(async () => {
      assert.equal(drafts.begin(id), true, 'the first submit takes the lock');
      assert.equal(drafts.begin(id), false, 'a second submit is refused while the first runs');
    });
    assert.equal(probe.state.pending, true);
    await renderAct(async () => probe.state.setText({ q: 'late write' }));
    assert.deepEqual(probe.state.text, { q: 'A draft' }, 'writes are blocked while pending');
    await renderAct(async () => {
      assert.equal(drafts.begin(other), true, 'another conversation keeps its own lock');
      drafts.release(other);
    });
    await renderAct(async () => drafts.release(id));
    assert.equal(probe.state.pending, false, 'a rejected or failed submit releases the lock');
    await renderAct(async () => {
      assert.equal(drafts.begin(id), true, 'the released draft can be submitted again');
      drafts.release(id);
    });
    await renderAct(async () => probe.state.setText({ q: 'edited after failure' }));
    assert.deepEqual(probe.state.text, { q: 'edited after failure' }, 'the kept draft is editable again');
    await renderAct(async () => {
      assert.equal(drafts.begin(id), true);
      drafts.clear(id);
      drafts.release(id);
    });
    await probe.unmount();
    await probe.mount();
    assert.equal(probe.state.pending, false);
    assert.deepEqual(probe.state.text, { q: '' }, 'a settled projection clears the draft');
  } finally {
    await probe.unmount();
  }
});

test('the TUI card paths are asserted against the recorded 0.3.0-rc.4 host baseline', () => {
  const compatibility = JSON.parse(readFileSync(new URL('../../compatibility.json', import.meta.url), 'utf8'));
  assert.equal(compatibility.verifiedUpstream, '0.3.0-rc.4');
  assert.ok(compatibility.verifiedHosts.includes('0.3.0-rc.4'));
  const fixture = JSON.parse(readFileSync(new URL('../../test/fixtures/hosts/0.3.0-rc.4.json', import.meta.url), 'utf8'));
  assert.equal(fixture.host, '0.3.0-rc.4');
  const tools = fixture.packages['@deepseek-ai/dsh-tools'];
  assert.equal(tools.version, '0.3.0-rc.4');
  assert.ok(tools.exports.includes('./pipeline'));
  assert.ok(tools.symbols.includes('ToolsService'));
  const sessionStore = fixture.packages['@deepseek-ai/dsh-session-store'];
  assert.equal(sessionStore.version, '0.3.0-rc.4');
  assert.ok(sessionStore.symbols.includes('appendPluginRecord'));
});
