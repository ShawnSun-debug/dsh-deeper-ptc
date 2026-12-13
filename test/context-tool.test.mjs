import test from 'node:test';
import assert from 'node:assert/strict';
import { contextTool, installContextTool } from '../lib/context/context-tool.mjs';
import { registerPart } from '../lib/context/context-parts.mjs';
import { CONTEXT_EVENT, NOTE_KIND, NOTE_PREFIX, foldContext, blankContext } from '../lib/context/context-notes.mjs';

// A session log with DSH's surface semantics: appended events become nodes, a replace swaps one
// node, and log-only events (plugin records, compaction brackets) stay out of the surface.
function makeSession(id = 's1') {
  const log = [{ seq: 0, type: 'system/message', data: { message: { role: 'system', content: [{ type: 'text', text: 'SYSTEM PROMPT' }] } } }];
  const nodes = [0];
  const session = {
    id, header: { agentPreset: 'deeper-ptc' }, log, surface: { nodes },
    eventAt(seq) { return log[seq]; },
    deriveEventMessage(event) { return event.type === 'system/message' ? event.data.message : event.data; },
    get seq() { return log.length; },
    append(typeOrBatch, data, opts = {}) {
      if (Array.isArray(typeOrBatch)) {
        for (const [type, payload, options] of typeOrBatch) session.append(type, payload, options);
        return undefined;
      }
      const evt = { seq: log.length, type: typeOrBatch, data };
      log.push(evt);
      if (opts.surfaceOp === undefined || opts.surfaceOp === 'append') nodes.push(evt.seq);
      else if (opts.surfaceOp?.op === 'replace') {
        const at = nodes.indexOf(opts.surfaceOp.startSeq);
        if (at < 0) throw new Error('replace of a node that is not visible');
        nodes[at] = evt.seq;
      }
      return evt;
    },
    // A log-only event, the way the host records plugin records and compaction brackets.
    record(type, data) { log.push({ seq: log.length, type, data }); },
    prune(seq) { const at = nodes.indexOf(seq); if (at >= 0) nodes.splice(at, 1); },
    visible() { return nodes.map(seq => log[seq]); },
    notes() { return session.visible().filter(event => event.data?.source?.kind === NOTE_KIND); },
    texts() { return session.visible().map(event => (event.data?.content ?? event.data?.message?.content ?? []).map(block => block.text ?? '').join('')); },
  };
  return session;
}

// The projection stand-in folds the whole log per read, which is exactly what the real projection
// promises after a rebuild (records included; replaced events stay in the log).
function foldProjection(definition) {
  return { stateOf(session) {
    let state = definition.init(session.header);
    for (const event of session.log) state = definition.apply(state, event);
    return state;
  }, dispose() {} };
}

function harness(services = {}) {
  const tools = [], hooks = new Map(), warnings = [], disposers = [];
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.map(value => String(value)).join(' ')), info() {}, debug() {} },
    systemPrompt: { context: () => () => {} },
    tools: { register(definition) { tools.push(definition); return () => {}; } },
    sessionProjections: { register: async definition => foldProjection(definition) },
    get: name => services[name],
    on(name, listener) { hooks.set(name, [...hooks.get(name) ?? [], listener]); return () => {}; },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {}; },
  };
  return { ctx, tools, hooks, warnings, dispose() { for (const fn of disposers.reverse()) fn(); } };
}

async function setup({ services = {}, id = 's1' } = {}) {
  const host = harness(services);
  const session = makeSession(id);
  const record = (target, type, data) => { target.log.push({ seq: target.log.length, type, data }); return true; };
  await installContextTool(host.ctx, { record });
  const tool = host.tools.find(definition => definition.name === 'context');
  const exec = { agent: { session }, signal: new AbortController().signal };
  const step = async (target = session) => {
    for (const listener of host.hooks.get('agent/pre-step') ?? []) await listener({ agent: { session: target } }, async () => {});
  };
  return { ...host, session, tool, exec, step };
}

test('the context tool stays inside the SDK schema subset, so the model sees typed arguments', () => {
  const KEYWORDS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
    'description', 'title', 'default', 'examples', 'deprecated']);
  const problems = (schema, path = 'schema') => {
    if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return [`${path}: not a schema object`];
    const found = [];
    for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) found.push(`${path}.${key}: unsupported keyword`);
    if (schema.type !== undefined && typeof schema.type !== 'string') found.push(`${path}.type: use one type string`);
    for (const [name, child] of Object.entries(schema.properties ?? {})) found.push(...problems(child, `${path}.properties.${name}`));
    for (const [index, child] of (schema.oneOf ?? []).entries()) found.push(...problems(child, `${path}.oneOf.${index}`));
    return found;
  };
  assert.equal(contextTool.name, 'context');
  assert.deepEqual(problems(contextTool.parameters), []);
  assert.deepEqual(contextTool.parameters.properties.op.enum, ['list', 'append', 'drop', 'restore', 'pin', 'unpin', 'replace', 'compact']);
  assert.equal(contextTool.resident, true);
});

test('list pages through the context segments and names each source', async () => {
  const { tool, exec } = await setup();
  for (const [name, text] of [['alpha', 'first note'], ['beta', 'second note'], ['gamma', 'third note']]) {
    const appended = await tool.execute({ op: 'append', name, text }, exec);
    assert.equal(appended.ok, true);
  }
  const page = await tool.execute({ op: 'list', limit: 2 }, exec);
  assert.equal(page.ok, true);
  assert.equal(page.total, 4, 'three own notes and the host system prompt');
  assert.equal(page.segments.length, 2);
  assert.equal(page.next, 2);
  assert.deepEqual(page.segments[0], { name: NOTE_PREFIX + 'alpha', source: 'context', chars: 'first note'.length,
    removable: true, pinned: false, active: true });
  const rest = await tool.execute({ op: 'list', offset: 2, limit: 2 }, exec);
  assert.equal(rest.next, null);
  assert.deepEqual(rest.segments.map(row => row.name), [NOTE_PREFIX + 'gamma', 'host:system-prompt']);
  assert.equal(rest.segments[1].source, 'host');
  assert.equal(rest.segments[1].removable, false);
  assert.equal(rest.segments[1].chars, 'SYSTEM PROMPT'.length);
  // The page is a window, not a filter: no row is dropped by paging.
  assert.equal(page.segments.length + rest.segments.length, page.total);
});

test('append is the one write that costs no cached prefix, and its message arrives at the next step', async () => {
  const { tool, exec, session, step } = await setup();
  const appended = await tool.execute({ op: 'append', name: 'plan', text: 'Ship the parser first.' }, exec);
  assert.equal(appended.ok, true);
  assert.equal(appended.cacheInvalidated, 0);
  assert.equal(appended.cacheInvalidatedChars, 0);
  assert.match(appended.cacheEstimate, /end of the conversation/u);
  assert.equal(session.notes().length, 0, 'the message is delivered in the request after the write');
  await step();
  const [note] = session.notes();
  assert.ok(note);
  assert.equal(note.data.source.name, NOTE_PREFIX + 'plan');
  assert.match(note.data.content[0].text, /Context note "plan"[\s\S]*Ship the parser first\./u);
  const list = await tool.execute({ op: 'list' }, exec);
  assert.equal(list.segments.find(row => row.name === NOTE_PREFIX + 'plan').active, true);
});

test('drop and restore rewrite the one note message and report the invalidation', async () => {
  const { tool, exec, session, step } = await setup();
  await tool.execute({ op: 'append', name: 'plan', text: 'Ship the parser first.' }, exec);
  await step();
  const before = session.notes().length;

  const dropped = await tool.execute({ op: 'drop', name: 'plan' }, exec);
  assert.equal(dropped.changed, true);
  assert.ok(dropped.cacheInvalidated > 0, 'rewriting a message invalidates the cached prefix from there');
  assert.ok(dropped.cacheInvalidatedChars >= dropped.cacheInvalidated, 'the token figure never exceeds the character count');
  assert.match(dropped.cacheEstimate, /cached prefix|encode/u);
  assert.equal(dropped.reclaimedChars, 'Ship the parser first.'.length);
  await step();
  assert.equal(session.notes().length, before, 'the message is replaced, not appended');
  assert.match(session.notes()[0].data.content[0].text, /was removed by the model; it no longer applies\./u);

  const restored = await tool.execute({ op: 'restore', name: 'plan' }, exec);
  assert.equal(restored.changed, true);
  assert.ok(restored.cacheInvalidated > 0);
  await step();
  assert.equal(session.notes().length, before);
  assert.match(session.notes()[0].data.content[0].text, /Ship the parser first\./u);

  // Dropping an already dropped note changes nothing and costs nothing.
  await tool.execute({ op: 'drop', name: 'plan' }, exec);
  await step();
  const again = await tool.execute({ op: 'drop', name: 'plan' }, exec);
  assert.equal(again.changed, false);
  assert.equal(again.cacheInvalidated, 0);
});

test('host and other plugins’ segments are refused with the reason', async () => {
  const host = harness();
  registerPart(host.ctx, { name: 'deeper-ptc:task-card', title: 'Task card', order: 10, text: () => 'TASK CARD' });
  const session = makeSession();
  // One real user message, so the history aggregate is a segment the tool lists too.
  session.append('user/message', { role: 'user', id: 'u1', content: [{ type: 'text', text: 'hello there' }], source: { kind: 'user' } }, { surfaceOp: 'append' });
  const record = (target, type, data) => { target.log.push({ seq: target.log.length, type, data }); return true; };
  await installContextTool(host.ctx, { record });
  const tool = host.tools.find(definition => definition.name === 'context');
  const exec = { agent: { session }, signal: new AbortController().signal };
  const list = await tool.execute({ op: 'list' }, exec);
  assert.equal(list.segments.find(row => row.name === 'deeper-ptc:task-card').source, 'plugin');
  for (const name of ['deeper-ptc:task-card', 'host:system-prompt', 'conversation']) {
    await assert.rejects(tool.execute({ op: 'drop', name }, exec),
      error => error.message.includes('read-only') && error.message.includes(NOTE_PREFIX), name);
  }
  // An unknown name is not silently created as a note.
  await assert.rejects(tool.execute({ op: 'drop', name: 'ghost' }, exec), /no note named "ghost"/u);
  host.dispose();
});

test('replace refuses without confirm and reports the cost it would pay', async () => {
  const { tool, exec, session, step } = await setup();
  await tool.execute({ op: 'append', name: 'plan', text: 'Ship the parser first.' }, exec);
  await step();
  await assert.rejects(tool.execute({ op: 'replace', name: 'plan', text: 'Ship the lexer first.' }, exec),
    error => /confirm:true/u.test(error.message) && /tokens/u.test(error.message));
  assert.match(session.notes()[0].data.content[0].text, /Ship the parser first\./u, 'a refused replace changes nothing');
  const replaced = await tool.execute({ op: 'replace', name: 'plan', text: 'Ship the lexer first.', confirm: true }, exec);
  assert.equal(replaced.ok, true);
  assert.ok(replaced.cacheInvalidated > 0);
  await step();
  assert.match(session.notes()[0].data.content[0].text, /Ship the lexer first\./u);
});

test('pin decides which notes survive a compaction', async () => {
  const { tool, exec, session, step } = await setup();
  await tool.execute({ op: 'append', name: 'keep', text: 'Keep the API stable.' }, exec);
  await tool.execute({ op: 'append', name: 'gone', text: 'Temporary detail.' }, exec);
  await step();
  const pinned = await tool.execute({ op: 'pin', name: 'keep' }, exec);
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.cacheInvalidated, 0, 'pinning changes no message bytes');
  const [keepMessage, goneMessage] = session.notes();
  assert.ok(keepMessage && goneMessage);

  // The host compacts and prunes the history it replaced; the pinned note comes back, the other one
  // stays gone.
  const kept = keepMessage.seq, dropped = goneMessage.seq;
  session.prune(kept);
  session.prune(dropped);
  session.record('compaction/end', { compactionId: 'c1', turn: 1 });
  await step();
  const after = session.notes();
  assert.equal(after.length, 1);
  assert.match(after[0].data.content[0].text, /Keep the API stable\./u);
  const list = await tool.execute({ op: 'list' }, exec);
  assert.deepEqual(list.segments.filter(row => row.source === 'context').map(row => [row.name, row.active, row.pinned]),
    [[NOTE_PREFIX + 'keep', true, true], [NOTE_PREFIX + 'gone', false, false]]);
  assert.equal(list.segments.find(row => row.name === NOTE_PREFIX + 'gone').compacted, true);

  // A host that keeps the old messages visible still loses the unpinned note: it becomes a marker.
  const second = await setup({ id: 's2' });
  await second.tool.execute({ op: 'append', name: 'keep', text: 'Keep the API stable.' }, second.exec);
  await second.tool.execute({ op: 'append', name: 'gone', text: 'Temporary detail.' }, second.exec);
  await second.step();
  await second.tool.execute({ op: 'pin', name: 'keep' }, second.exec);
  second.session.record('compaction/end', { compactionId: 'c2', turn: 2 });
  await second.step();
  const texts = second.session.notes().map(event => event.data.content[0].text);
  assert.equal(texts.length, 2);
  assert.match(texts[0], /Keep the API stable\./u);
  assert.match(texts[1], /was dropped at a compaction; it no longer applies\./u);
});

test('compact degrades with a clear reason when the host mounts no compaction service', async () => {
  const { tool, exec } = await setup();
  const result = await tool.execute({ op: 'compact' }, exec);
  assert.equal(result.ok, false);
  assert.equal(result.available, false);
  assert.match(result.reason, /no compaction service/u);
  assert.match(result.reason, /pinned notes survive/u);
  assert.equal(result.cacheInvalidated, 0);
});

test('compact schedules the host’s compaction for the idle moment after the turn', async () => {
  const calls = [];
  const services = { compaction: { compactNow: async (_agent, signal) => { calls.push(signal); return { tokensFreed: 10 }; } } };
  const { tool, session } = await setup({ services });
  const agent = { session, whenIdle: async () => {}, runMaintenance: task => task(new AbortController().signal) };
  const result = await tool.execute({ op: 'compact' }, { agent, signal: new AbortController().signal });
  assert.equal(result.ok, true);
  assert.equal(result.scheduled, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.ok(calls[0] instanceof AbortSignal);
});

test('each conversation folds its own notes', async () => {
  const host = harness();
  const first = makeSession('first'), second = makeSession('second');
  const record = (target, type, data) => { target.log.push({ seq: target.log.length, type, data }); return true; };
  await installContextTool(host.ctx, { record });
  const tool = host.tools.find(definition => definition.name === 'context');
  const execFor = session => ({ agent: { session }, signal: new AbortController().signal });
  await tool.execute({ op: 'append', name: 'only-first', text: 'first conversation' }, execFor(first));
  await tool.execute({ op: 'append', name: 'only-second', text: 'second conversation' }, execFor(second));
  for (const listener of host.hooks.get('agent/pre-step') ?? []) {
    await listener({ agent: { session: first } }, async () => {});
    await listener({ agent: { session: second } }, async () => {});
  }
  const firstList = await tool.execute({ op: 'list' }, execFor(first));
  const secondList = await tool.execute({ op: 'list' }, execFor(second));
  assert.deepEqual(firstList.segments.filter(row => row.source === 'context').map(row => row.name), [NOTE_PREFIX + 'only-first']);
  assert.deepEqual(secondList.segments.filter(row => row.source === 'context').map(row => row.name), [NOTE_PREFIX + 'only-second']);
  assert.match(first.notes()[0].data.content[0].text, /first conversation/u);
  assert.match(second.notes()[0].data.content[0].text, /second conversation/u);
  host.dispose();
});

test('the folded state only moves on records it wrote', () => {
  const blank = blankContext();
  assert.deepEqual(foldContext(blank, { type: 'user/message', data: { source: { kind: 'user' } } }), blank);
  assert.deepEqual(foldContext(blank, { type: CONTEXT_EVENT, data: { v: 99, op: 'append', name: NOTE_PREFIX + 'x', text: 'x' } }), blank);
  const appended = foldContext(blank, { seq: 4, type: CONTEXT_EVENT, data: { v: 1, op: 'append', name: NOTE_PREFIX + 'x', text: 'hello' } });
  assert.equal(appended.notes[0].text, 'hello');
  const compacted = foldContext(appended, { seq: 5, type: 'compaction/end', data: {} });
  assert.equal(compacted.notes[0].active, false);
  assert.equal(compacted.notes[0].compacted, true);
});
