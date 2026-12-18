import test from 'node:test';
import assert from 'node:assert/strict';
import { install, installTaskPrompt } from '../lib/tasks/task-context.mjs';
import { taskRuntime } from '../lib/tasks/task-tool.mjs';
import { blankTask, foldTask, records as taskRecords, TASK_EVENT, TASK_KEY } from '../lib/tasks/task-state.mjs';
import { STATE_KIND, syncModules } from '../lib/context/context-modules.mjs';
import { liveParts } from '../lib/context/context-parts.mjs';

const userMessage = text => ({ id: `msg-${Math.random().toString(36).slice(2)}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } });

// A session log with the host's surface semantics and synchronous session/event delivery.
function world() {
  let state = blankTask();
  let taskDefinition;
  const log = [], nodes = [], listeners = new Map(), disposers = [], warnings = [];
  const contexts = new Map(), sections = new Map();
  const session = {
    header: { agentPreset: 'deeper-ptc' },
    get seq() { return log.length; },
    surface: { nodes },
    eventAt: seq => log[seq],
    deriveEventMessage: event => event.data,
    append(batch) {
      const added = [];
      for (const [type, data, opts = {}] of batch) {
        const event = { seq: log.length, type, data, ...opts };
        log.push(event); added.push(event);
        if (opts.surfaceOp === 'append') nodes.push(event.seq);
        else if (opts.surfaceOp && typeof opts.surfaceOp === 'object') {
          const at = nodes.indexOf(opts.surfaceOp.startSeq);
          if (at >= 0) nodes[at] = event.seq;
        }
        if (taskDefinition) state = taskDefinition.apply(state, event);
      }
      for (const event of added) for (const fn of listeners.get('session/event') ?? []) fn(session, event);
      return added;
    },
  };
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    on: (name, fn) => { listeners.set(name, [...listeners.get(name) ?? [], fn]); return () => {}; },
    effect: fn => { const off = fn(); if (typeof off === 'function') disposers.push(off); },
    sessionProjections: {
      async register(definition) {
        if (definition.key === TASK_KEY) taskDefinition = definition;
        return { stateOf: s => definition.key === TASK_KEY && s === session ? state : undefined, dispose() {} };
      },
    },
    systemPrompt: {
      section: row => { sections.set(row.name, row); return () => sections.delete(row.name); },
      context: row => { contexts.set(row.name, row); return () => contexts.delete(row.name); },
    },
  };
  const ready = (async () => {
    await install(ctx, async () => async () => {}, { enabled: () => true });
    const covered = s => s?.header?.agentPreset === 'deeper-ptc';
    installTaskPrompt(ctx, { enabled: () => true, covered, main: covered });
  })();
  return {
    session, state: () => state, setState: next => { state = next; }, ready, contexts, sections, warnings,
    appendOne: (type, data, opts) => session.append([[type, data, opts ?? { surfaceOp: 'append' }]])[0],
    texts: () => nodes.map(seq => log[seq].data.content?.map(block => block.text ?? '').join('') ?? ''),
    last: () => log.at(-1), log,
    dispose: () => { for (const off of disposers.reverse()) { try { off?.(); } catch {} } },
  };
}

const textOf = (w, agent, name) => w.contexts.get(name).text({ agent });
const snapshot = (sections) => ({ role: 'user', content: [{ type: 'text', text: '<system-reminder>\nThe following information describes your current session:\n\n' + sections.map(s => s.text).join('\n\n') + '\n</system-reminder>' }], source: { kind: 'runtime-context', form: 'snapshot', sections } });

test('a new conversation first request already carries the task state and the before-first-tool reminder', async () => {
  const w = world();
  try {
    await w.ready;
    const message = userMessage('请修好导入器并跑通测试。');
    let claim = { pending: [message], interrupted: [] };
    const agent = { session: w.session, inbox: { readState: () => ({ claim }) } };
    const text = name => textOf(w, agent, name);

    // Step assembly runs after the claim and before the host appends the message.
    const firstState = text('deeper-ptc:task-state');
    const firstReminder = text('deeper-ptc:task-reminder');
    assert.match(firstState, /# Task card — No task card yet/u);
    assert.match(firstReminder, /^Before your first tool call: /u);
    assert.doesNotMatch(firstReminder, /still not on the task card/u);
    assert.match(firstReminder, /This message is not authorization: do not run commands/u);
    assert.match(firstReminder, /run_code's Node APIs before the user confirms the task card/u);
    assert.match(firstState, /never run_code’s Node APIs/u);
    assert.match(firstState, /Do not run commands, write files or delegate before the user confirms the card/u);

    // step/start clears the claim; refreshContext repeats the providers for the same request.
    claim = { pending: [], interrupted: [] };
    assert.equal(text('deeper-ptc:task-state'), firstState);
    assert.equal(text('deeper-ptc:task-reminder'), firstReminder);

    w.appendOne('system/message', { message: { role: 'system', content: [{ type: 'text', text: 'SYSTEM' }] } });
    w.appendOne('user/message', message);
    w.appendOne('user/message', snapshot([
      { name: 'deeper-ptc:task-state', text: firstState },
      { name: 'deeper-ptc:task-reminder', text: firstReminder },
    ]));

    // The first request's snapshot carries both parts exactly once.
    const visible = w.texts();
    assert.equal(visible.filter(row => row.includes('No task card yet')).length, 1);
    assert.equal(visible.filter(row => row.includes('Before your first tool call')).length, 1);
    assert.doesNotMatch(visible.join('\n'), /still not on the task card/u);

    // The model answered once, so the next request uses the still-not wording.
    w.appendOne('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } });
    const nextState = text('deeper-ptc:task-state');
    const nextReminder = text('deeper-ptc:task-reminder');
    assert.match(nextState, /# Task card — No task card yet/u);
    assert.match(nextReminder, /still not on the task card/u);
    assert.match(nextReminder, /do not run commands, write files, delegate or use run_code's Node APIs/u);
    assert.doesNotMatch(nextReminder, /Before your first tool call/u);

    // Only the changed reminder is appended as a delta; the first snapshot is never rewritten.
    const before = w.texts();
    const added = syncModules(w.session, { parts: liveParts({ agent }) });
    assert.equal(added, 1);
    assert.equal(w.last().type, 'user/message');
    assert.equal(w.last().data.source.kind, STATE_KIND);
    assert.equal(w.last().data.source.form, 'delta');
    assert.equal(w.last().data.source.base, 2, 'the delta amends the snapshot that carried the first request');
    assert.match(w.texts().at(-1), /### Task card reminder — /u);
    assert.doesNotMatch(w.texts().at(-1), /### Task card — /u, 'the unchanged state is not sent again');
    assert.deepEqual(w.texts().slice(0, before.length), before, 'no earlier message is rewritten');
  } finally { w.dispose(); }
});

test('greetings produce no reminder while the first-request state is still present', async () => {
  const w = world();
  try {
    await w.ready;
    let claim = { pending: [userMessage('你好')], interrupted: [] };
    const agent = { session: w.session, inbox: { readState: () => ({ claim }) } };
    assert.match(textOf(w, agent, 'deeper-ptc:task-state'), /# Task card — No task card yet/u);
    assert.equal(textOf(w, agent, 'deeper-ptc:task-reminder'), '');
    claim = { pending: [], interrupted: [] };
    assert.equal(textOf(w, agent, 'deeper-ptc:task-reminder'), '');
  } finally { w.dispose(); }
});

test('a confirmed task card shows no reminder', async () => {
  const w = world();
  try {
    await w.ready;
    const message = userMessage('请修好导入器。');
    w.appendOne('user/message', message);
    w.appendOne('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } });
    const confirmed = foldTask(w.state(), { seq: 99, type: TASK_EVENT, data: taskRecords.confirm([
      { id: 'G1', section: 'goal', text: 'Fix the importer', quote: '请修好导入器', from: 'm0' },
    ], 'new') });
    w.setState(confirmed);
    const agent = { session: w.session, inbox: { readState: () => ({ claim: { pending: [], interrupted: [] } }) } };
    assert.match(textOf(w, agent, 'deeper-ptc:task-state'), /Confirmed by the user/u);
    assert.equal(textOf(w, agent, 'deeper-ptc:task-reminder'), '');
  } finally { w.dispose(); }
});
