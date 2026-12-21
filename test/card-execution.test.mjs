import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STOPPING, records } from '../lib/interaction/ledger-state.mjs';
import { act, awaitingUser, ledgerRuntime } from '../lib/interaction/ledger.mjs';
import { CARD_WAITS, installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';
import { CARD_SHELL_TOOLS, ownsOnlyRunningCard, runButton } from '../lib/interaction/card-execution.mjs';
import { SHELL_TOOL_NAMES } from '../lib/interaction/shell-names.mjs';
import { registerCardHandlers } from '../lib/cards/card-handlers.mjs';
import { isMutating } from '../lib/interaction/mutating.mjs';
import { memoryLedger } from './harness.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const buttons = { title: 'Apply?', note: 'Run command', actions: [{ id: 'go', label: 'Go', reply: true }] };
const runButtons = { title: 'Run?', note: 'Check status', actions: [{ id: 'run', label: 'Run', run: { command: 'echo ok' } }] };
const question = { kind: 'question', title: 'Which?', questions: [{ id: 'q', prompt: 'Which?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };
const SHELLS = ['bash', 'pwsh', 'zsh', 'fl_bash'];

function setupGate(options = {}) {
  const listeners = new Map();
  const ctx = { on: (name, fn) => listeners.set(name, fn), effect() {}, logger: { debug() {} } };
  const awaiting = options.awaiting ?? (target => awaitingUser(target));
  const outbox = createOutbox({ awaiting: () => false });
  installGate(ctx, { awaiting, applies: options.applies ?? (() => true), outbox, pollMs: 1000 });
  return listeners.get('tools/pre-execute');
}

function withLedger(store, fn) {
  const prevStore = ledgerRuntime.store;
  const prevSources = new Set(ledgerRuntime.sources);
  ledgerRuntime.store = store;
  ledgerRuntime.sources.clear();
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      ledgerRuntime.store = prevStore;
      ledgerRuntime.sources.clear();
      for (const source of prevSources) ledgerRuntime.sources.add(source);
    });
}

test('CARD_SHELL_TOOLS is derived from SHELL_TOOL_NAMES, shared with card-runner, and includes fl_bash', () => {
  const execution = readFileSync(new URL('../lib/interaction/card-execution.mjs', import.meta.url), 'utf8');
  const runner = readFileSync(new URL('../lib/cards/card-runner.mjs', import.meta.url), 'utf8');
  assert.match(execution, /import \{ SHELL_TOOL_NAMES \} from '\.\/shell-names\.mjs';/u);
  assert.match(execution, /export const CARD_SHELL_TOOLS = new Set\(SHELL_TOOL_NAMES\);/u);
  assert.deepEqual([...CARD_SHELL_TOOLS].sort(), [...SHELL_TOOL_NAMES].sort());
  assert.doesNotMatch(runner, /new Set\(/u, 'card-runner must not keep its own shell tool set');
  assert.match(runner, /import \{ CARD_SHELL_TOOLS \} from '[.][.]\/interaction\/card-execution[.]mjs';/u);
  assert.match(runner, /CARD_SHELL_TOOLS[.]has\(tool[.]name\)/u);
  for (const name of SHELLS) {
    assert.equal(CARD_SHELL_TOOLS.has(name), true, name);
    assert.equal(isMutating(name, { command: 'echo ok' }), true, `${name} is mutating`);
  }
});

test('only one exact button invocation can advance its own stopping card; all mismatches, second cards and external waits block', async () => {
  const store = memoryLedger();
  const runtime = { store, sources: new Set() };
  const agent = { session };
  const exec = { agent, callId: 'button', name: 'fl_bash', arguments: { command: 'echo ok' } };
  const { version } = await store.post(session, 'one', buttons);
  const match = (change = {}) => ownsOnlyRunningCard({ ...exec, ...change }, session, runtime);
  const press = (fn, { commandId = 'button', ver = version, command = 'echo ok' } = {}) =>
    runButton(agent, commandId, ver, command, fn);

  assert.equal(await press(match), false, 'open card still waits for the user');
  await store.append(session, records.phase(version, STOPPING));
  assert.equal(match(), false, 'caller outside button context cannot reuse arguments');

  for (const name of SHELLS) {
    await press(async () => {
      await Promise.resolve();
      assert.equal(match({ name, agent: { session } }), false, `${name}: wrong agent instance`);
      assert.equal(ownsOnlyRunningCard({ ...exec, name }, { id: 's1' }, runtime), false, `${name}: wrong session instance`);
      assert.equal(match({ name, callId: 'different' }), false, `${name}: wrong callId`);
      assert.equal(match({ name: 'write' }), false, 'non-shell mutating tool');
      assert.equal(match({ name, arguments: { command: 'echo nope' } }), false, `${name}: mismatched command`);
      assert.equal(match({ name, arguments: undefined }), false, `${name}: missing arguments`);
      assert.equal(match({ name }), true, `${name}: exact single match passes`);
      assert.equal(match({ name }), false, `${name}: one-shot token invalidated immediately`);
    });
  }

  assert.equal(await press(match, { commandId: '' }), false, 'empty commandId rejected');
  assert.equal(await press(match, { ver: { id: version.id, rev: version.rev + 1 } }), false, 'wrong revision rejected');
  assert.equal(await press(match, { ver: { id: 'other', rev: version.rev } }), false, 'wrong card id rejected');

  await assert.rejects(
    press(async () => { throw new Error('boom'); }),
    /boom/u,
  );
  assert.equal(match(), false, 'context invalidated in finally after error');

  runtime.sources.add({ waiting: () => [{ key: 'proposal', title: 'Rule' }] });
  assert.equal(await press(match), false, 'external waiting source blocks release');
  runtime.sources.clear();

  await store.post(session, 'two', question);
  assert.equal(await press(match), false, 'second waiting card blocks release');
});

test('ownsOnlyRunningCard fails closed when store.read throws', async () => {
  const store = memoryLedger();
  const agent = { session };
  const { version } = await store.post(session, 'one', buttons);
  await store.append(session, records.phase(version, STOPPING));
  const broken = { store: { ...store, read: () => { throw new Error('read failed'); } }, sources: new Set() };
  const allowed = await runButton(agent, 'button', version, 'echo ok', () =>
    ownsOnlyRunningCard({ agent, callId: 'button', name: 'fl_bash', arguments: { command: 'echo ok' } }, session, broken));
  assert.equal(allowed, false);
});

test('tools/pre-execute passes matching button shell calls once (including fl_bash) and denies mismatches or extra waits', async () => {
  const store = memoryLedger();
  const agent = { session };
  const allow = () => ({ kind: 'allow' });
  const pre = setupGate();

  await withLedger(store, async () => {
    const { version } = await store.post(session, 'one', buttons);
    await store.append(session, records.phase(version, STOPPING));

    for (const name of SHELLS) {
      const exec = { agent, callId: `btn-${name}`, name, arguments: { command: 'echo ok', description: 'Run', timeoutMs: 30_000 } };
      assert.deepEqual(pre(exec, allow), { kind: 'deny', reason: CARD_WAITS }, `${name}: non-button call denied`);

      await runButton(agent, `btn-${name}`, version, 'echo ok', async () => {
        await Promise.resolve();
        assert.deepEqual(pre({ ...exec, arguments: { command: 'echo other' } }, allow), { kind: 'deny', reason: CARD_WAITS });
        assert.deepEqual(pre({ ...exec, callId: 'other' }, allow), { kind: 'deny', reason: CARD_WAITS });
        assert.deepEqual(pre({ ...exec, name: 'write' }, allow), { kind: 'deny', reason: CARD_WAITS });
        assert.deepEqual(pre(exec, allow), { kind: 'allow' }, `${name}: matching button call allowed once`);
        assert.deepEqual(pre(exec, allow), { kind: 'deny', reason: CARD_WAITS }, `${name}: replay denied`);
      });
    }

    ledgerRuntime.sources.add({ waiting: () => [{ key: 'proposal', title: 'Rule' }] });
    await runButton(agent, 'btn-ext', version, 'echo ok', () => {
      assert.deepEqual(
        pre({ agent, callId: 'btn-ext', name: 'fl_bash', arguments: { command: 'echo ok' } }, allow),
        { kind: 'deny', reason: CARD_WAITS },
      );
    });
    ledgerRuntime.sources.clear();

    await store.post(session, 'two', question);
    await runButton(agent, 'btn-two', version, 'echo ok', () => {
      assert.deepEqual(
        pre({ agent, callId: 'btn-two', name: 'fl_bash', arguments: { command: 'echo ok' } }, allow),
        { kind: 'deny', reason: CARD_WAITS },
      );
    });
  });
});

test('tools/pre-execute fails closed when awaiting throws or returns nullish', () => {
  const allow = () => ({ kind: 'allow' });
  const agent = { session };

  const throwing = setupGate({ awaiting: () => { throw new Error('ledger broken'); } });
  for (const name of [...SHELLS, 'write']) {
    assert.deepEqual(throwing({ agent, name, arguments: { command: 'echo ok' } }, allow), { kind: 'deny', reason: CARD_WAITS }, name);
  }
  assert.deepEqual(throwing({ agent, name: 'read', arguments: {} }, allow), { kind: 'allow' });

  for (const value of [undefined, null]) {
    const nullish = setupGate({ awaiting: () => value });
    assert.deepEqual(nullish({ agent, name: 'fl_bash', arguments: { command: 'echo ok' } }, allow), { kind: 'deny', reason: CARD_WAITS });
    assert.deepEqual(nullish({ agent, name: 'read', arguments: {} }, allow), { kind: 'allow' });
  }
});

test('card-handlers wraps runCardCommand inside runButton after moving the card to stopping', async () => {
  const store = memoryLedger();
  const off = registerCardHandlers();
  const pre = setupGate();
  const allow = () => ({ kind: 'allow' });
  const agent = { session, steer: () => true };
  let gateResults;

  await withLedger(store, async () => {
    try {
      const { version } = await store.post(session, 'cmd', runButtons);
      const ctx = {
        logger: { warn() {} },
        tools: {
          definitions(scope) {
            assert.equal(scope, agent);
            const exec = { agent, callId: 'cmd-1', name: 'fl_bash', arguments: { command: 'echo ok', description: 'Run', timeoutMs: 30_000 } };
            gateResults = [pre(exec, allow), pre(exec, allow)];
            return [];
          },
        },
      };
      const invocation = {
        agent,
        commandId: 'cmd-1',
        rawInput: JSON.stringify({ id: 'cmd', rev: version.rev, action: 'act', key: 'run', via: 'chat' }),
      };
      await act(ctx, invocation, store);
      assert.deepEqual(gateResults, [{ kind: 'allow' }, { kind: 'deny', reason: CARD_WAITS }]);
    } finally {
      off();
    }
  });
});
