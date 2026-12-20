import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoardStore } from '../lib/board/board-store.mjs';
import { apply as applyBoard, boardToolDefinition } from '../lib/board/board-context.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-board-rev-'));
const alice = { sessionId: 'conv-a', title: '主对话' };
const bob = { sessionId: 'conv-b', title: '接手对话' };
const carol = { sessionId: 'conv-c', title: '另一个对话' };
const MUTATIONS = ['claim', 'update', 'release', 'complete', 'reopen'];
const MISSING_REV = /rev is required.*board get or list/iu;

function freshStore() {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  return { file, root, store: createBoardStore({ file }) };
}

function assertInvalidWithoutRev(fn) {
  assert.throws(fn, error => {
    assert.equal(error.code, 'TICKET_INVALID');
    assert.match(error.message, MISSING_REV);
    return true;
  });
}

function assertUnchanged({ store, root, file }, before) {
  assert.equal(readFileSync(file, 'utf8'), before.raw, 'the board file was not rewritten');
  assert.deepEqual(store.get(root, 'T1'), before.ticket, 'the ticket is unchanged');
}

function snapshot({ store, root, file }) {
  return { raw: readFileSync(file, 'utf8'), ticket: store.get(root, 'T1') };
}

test('every store mutation without rev throws TICKET_INVALID and leaves the board untouched', async t => {
  const cases = [
    ['claim an open ticket', ({ store, root }) => store.claim(root, 'T1', bob, { note: '我来接' }), (store, root) => store.post(root, { title: 'x', ask: 'y' }, alice)],
    ['update an open ticket', ({ store, root }) => store.update(root, 'T1', alice, { note: '完成一半' }), (store, root) => store.post(root, { title: 'x', ask: 'y' }, alice)],
    ['release a claimed ticket', ({ store, root }) => store.release(root, 'T1', bob, { note: '交还' }), (store, root) => { store.post(root, { title: 'x', ask: 'y' }, alice); store.claim(root, 'T1', bob, { rev: 1 }); }],
    ['complete a claimed ticket', ({ store, root }) => store.complete(root, 'T1', bob, { note: '完成' }), (store, root) => { store.post(root, { title: 'x', ask: 'y' }, alice); store.claim(root, 'T1', bob, { rev: 1 }); }],
    ['reopen a done ticket', ({ store, root }) => store.reopen(root, 'T1', alice, { note: '还需补充' }), (store, root) => { store.post(root, { title: 'x', ask: 'y' }, alice); store.claim(root, 'T1', bob, { rev: 1 }); store.complete(root, 'T1', bob, { rev: 2 }); }],
  ];
  for (const [label, mutation, seed] of cases) {
    await t.test(label, () => {
      const ctx = freshStore();
      seed(ctx.store, ctx.root);
      const before = snapshot(ctx);
      assertInvalidWithoutRev(() => mutation(ctx));
      assertUnchanged(ctx, before);
      const omitted = freshStore();
      seed(omitted.store, omitted.root);
      const beforeOmitted = snapshot(omitted);
      const action = label.split(' ')[0];
      assertInvalidWithoutRev(() => omitted.store[action](omitted.root, 'T1', alice));
      assertUnchanged(omitted, beforeOmitted);
    });
  }
});

test('missing rev is rejected before permission and state checks, and bad rev values stay invalid', () => {
  const ctx = freshStore();
  const { store, root } = ctx;
  store.post(root, { title: 'x', ask: 'y' }, alice);
  assertInvalidWithoutRev(() => store.update(root, 'T1', carol, { note: '越权' }));
  assertInvalidWithoutRev(() => store.release(root, 'T1', bob, { note: '没领取' }));
  assertInvalidWithoutRev(() => store.complete(root, 'T1', bob, { note: '没领取' }));
  assertInvalidWithoutRev(() => store.complete(root, 'T1', alice, { note: '作者直接完成' }));
  assertInvalidWithoutRev(() => store.reopen(root, 'T1', alice, { note: '还没完成' }));
  store.claim(root, 'T1', bob, { rev: 1 });
  const claimed = snapshot(ctx);
  assertInvalidWithoutRev(() => store.claim(root, 'T1', carol, { note: '已被领取' }));
  assertUnchanged(ctx, claimed);
  const fresh = freshStore();
  fresh.store.post(fresh.root, { title: 'x', ask: 'y' }, alice);
  const posted = snapshot(fresh);
  for (const rev of [0, -1, 1.5, '1', null, Number.NaN]) {
    assert.throws(() => fresh.store.claim(fresh.root, 'T1', bob, { rev }), error => error.code === 'TICKET_INVALID');
  }
  assertUnchanged(fresh, posted);
});

test('a stale rev still throws TICKET_CHANGED naming the current rev and changes nothing', () => {
  const scenarios = [
    ['claim', ctx => { ctx.store.post(ctx.root, { title: 'x', ask: 'y' }, alice); ctx.store.update(ctx.root, 'T1', alice, { rev: 1, note: '改一下' }); }, ctx => ctx.store.claim(ctx.root, 'T1', bob, { rev: 1 }), 2],
    ['update', ctx => { ctx.store.post(ctx.root, { title: 'x', ask: 'y' }, alice); ctx.store.update(ctx.root, 'T1', alice, { rev: 1, note: '第一次' }); }, ctx => ctx.store.update(ctx.root, 'T1', alice, { rev: 1, note: '过期' }), 2],
    ['release', ctx => { ctx.store.post(ctx.root, { title: 'x', ask: 'y' }, alice); ctx.store.claim(ctx.root, 'T1', bob, { rev: 1 }); }, ctx => ctx.store.release(ctx.root, 'T1', bob, { rev: 1 }), 2],
    ['complete', ctx => { ctx.store.post(ctx.root, { title: 'x', ask: 'y' }, alice); ctx.store.claim(ctx.root, 'T1', bob, { rev: 1 }); }, ctx => ctx.store.complete(ctx.root, 'T1', bob, { rev: 1 }), 2],
    ['reopen', ctx => { ctx.store.post(ctx.root, { title: 'x', ask: 'y' }, alice); ctx.store.claim(ctx.root, 'T1', bob, { rev: 1 }); ctx.store.complete(ctx.root, 'T1', bob, { rev: 2 }); }, ctx => ctx.store.reopen(ctx.root, 'T1', alice, { rev: 2 }), 3],
  ];
  for (const [action, seed, mutation, currentRev] of scenarios) {
    const ctx = freshStore();
    seed(ctx);
    const before = snapshot(ctx);
    assert.throws(() => mutation(ctx), error => {
      assert.equal(error.code, 'TICKET_CHANGED', action);
      assert.match(error.message, new RegExp(`current rev ${currentRev}`, 'u'), action);
      return true;
    });
    assertUnchanged(ctx, before);
  }
});

test('current rev keeps the existing success path, while list and get need no rev', () => {
  const { store, root } = freshStore();
  const posted = store.post(root, { title: 'x', ask: 'y' }, alice);
  assert.equal(posted.rev, 1);
  const listed = store.list(root);
  assert.equal(listed.tickets[0].rev, 1);
  assert.equal(store.get(root, 'T1').rev, 1);
  const claimed = store.claim(root, 'T1', bob, { rev: posted.rev });
  assert.equal(claimed.status, 'claimed');
  assert.equal(claimed.rev, 2);
  const updated = store.update(root, 'T1', bob, { rev: claimed.rev, note: '进度' });
  assert.equal(updated.rev, 3);
  const released = store.release(root, 'T1', bob, { rev: updated.rev });
  assert.equal(released.status, 'open');
  assert.equal(released.assignee, null);
  assert.equal(released.rev, 4);
  const again = store.claim(root, 'T1', carol, { rev: released.rev });
  assert.equal(again.rev, 5);
  const done = store.complete(root, 'T1', carol, { rev: again.rev, note: '完成' });
  assert.equal(done.status, 'done');
  assert.equal(done.rev, 6);
  const reopened = store.reopen(root, 'T1', alice, { rev: done.rev, note: '补一下' });
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.rev, 7);
  assert.equal(store.list(root, { status: 'open' }).tickets[0].rev, 7);
  assert.equal(store.get(root, 'T1').events.at(-1).type, 'reopened');
});

function layerHost(workspaces, sessions = {}) {
  const sections = new Map();
  const ctx = {
    logger: { warn() {} },
    systemPrompt: { section(definition) { sections.set(definition.name, definition); return () => sections.delete(definition.name); } },
    get(name) {
      if (name === 'agentPresets') return { presetForSession: session => session?.header?.agentPreset };
      if (name === 'workspaceRegistry') return { list: () => workspaces };
      if (name === 'agents') return { get: id => sessions[id] === undefined ? undefined : { session: sessions[id] } };
      return undefined;
    },
    effect(callback) { const dispose = callback(); return () => { if (typeof dispose === 'function') dispose(); }; },
    inject(names, callback) { callback(ctx); return () => {}; },
    plugin(plugin) { return { await: async () => { const dispose = plugin.apply(ctx); return typeof dispose === 'function' ? dispose : undefined; } }; },
  };
  return { ctx, sections };
}

async function rejectsCode(promise, code, pattern) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code);
    if (pattern !== undefined) assert.match(error.message, pattern);
    return true;
  });
}

test('the board tool rejects every mutation without rev, keeps stale rev loud, and leaves list/get alone', async () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const store = createBoardStore({ file });
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  const second = { id: 'second', header: { cwd: root, agentPreset: 'deeper-ptc', label: '接手对话' } };
  const host = layerHost([{ path: root, sessionIds: ['main', 'second'] }], { main, second });
  await applyBoard(host.ctx, { store, routes: false });
  const exec = session => ({ agent: { session } });
  const tool = boardToolDefinition();
  const call = async (args, session) => tool.execute(args, exec(session));
  const state = async () => { const got = await call({ action: 'get', id: 'T1' }, main); return { raw: readFileSync(file, 'utf8'), ticket: got }; };
  const unchanged = async before => {
    const after = await state();
    assert.equal(after.raw, before.raw, 'the board file was not rewritten');
    assert.deepEqual(after.ticket, before.ticket, 'the ticket is unchanged');
  };
  const rejectsMissing = async (args, session) => rejectsCode(call(args, session), 'TICKET_INVALID', MISSING_REV);
  const rejectsStale = async (args, session, currentRev) => rejectsCode(call(args, session), 'TICKET_CHANGED', new RegExp(`current rev ${currentRev}`, 'u'));

  const posted = await call({ action: 'post', title: 'x', ask: 'y' }, main);
  assert.equal(posted.rev, 1);
  let before = await state();
  await rejectsMissing({ action: 'claim', id: 'T1' }, second);
  await rejectsMissing({ action: 'claim', id: 'T1', rev: null }, second);
  await unchanged(before);
  const claimed = await call({ action: 'claim', id: 'T1', rev: 1 }, second);
  assert.equal(claimed.rev, 2);
  before = await state();
  await rejectsMissing({ action: 'claim', id: 'T1' }, main);
  await rejectsStale({ action: 'claim', id: 'T1', rev: 1 }, main, 2);
  await unchanged(before);

  await rejectsMissing({ action: 'update', id: 'T1', note: '进度' }, second);
  await rejectsMissing({ action: 'update', id: 'T1', note: '进度' }, main);
  await unchanged(before);
  await rejectsStale({ action: 'update', id: 'T1', rev: 1, note: '过期' }, second, 2);
  await unchanged(before);
  const updated = await call({ action: 'update', id: 'T1', rev: 2, note: '进度' }, second);
  assert.equal(updated.rev, 3);

  before = await state();
  await rejectsMissing({ action: 'release', id: 'T1', note: '交还' }, second);
  await rejectsMissing({ action: 'release', id: 'T1', note: '交还' }, main);
  await rejectsStale({ action: 'release', id: 'T1', rev: 2, note: '过期' }, second, 3);
  await unchanged(before);
  const released = await call({ action: 'release', id: 'T1', rev: 3, note: '交还' }, second);
  assert.equal(released.status, 'open');
  assert.equal(released.rev, 4);

  before = await state();
  await rejectsMissing({ action: 'complete', id: 'T1', note: '完成' }, main);
  await rejectsMissing({ action: 'complete', id: 'T1', note: '完成' }, second);
  await unchanged(before);
  const reclaimed = await call({ action: 'claim', id: 'T1', rev: 4 }, second);
  assert.equal(reclaimed.rev, 5);
  await rejectsStale({ action: 'complete', id: 'T1', rev: 4, note: '过期' }, second, 5);
  const done = await call({ action: 'complete', id: 'T1', rev: 5, note: '完成' }, second);
  assert.equal(done.status, 'done');
  assert.equal(done.rev, 6);

  before = await state();
  await rejectsMissing({ action: 'reopen', id: 'T1', note: '补充' }, main);
  await rejectsMissing({ action: 'reopen', id: 'T1', note: '补充' }, second);
  await rejectsStale({ action: 'reopen', id: 'T1', rev: 5, note: '过期' }, main, 6);
  await unchanged(before);
  const reopened = await call({ action: 'reopen', id: 'T1', rev: 6, note: '补充' }, main);
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.rev, 7);

  const listed = await call({ action: 'list' }, main);
  assert.equal(listed.tickets.length, 1);
  assert.equal(listed.tickets[0].rev, 7);
  assert.equal(listed.counts.open, 1);
  const got = await call({ action: 'get', id: 'T1' }, second);
  assert.equal(got.rev, 7);
  assert.deepEqual(got.events.map(event => event.type), ['created', 'claimed', 'updated', 'released', 'claimed', 'completed', 'reopened']);
  assert.equal((await call({ action: 'list', status: 'open' }, main)).tickets[0].id, 'T1');
});

test('the board tool tells the model that rev is required for every state change', () => {
  const definition = boardToolDefinition();
  const rev = definition.parameters.properties.rev;
  assert.equal(rev.type, 'integer');
  assert.match(rev.description, /required/iu);
  for (const action of MUTATIONS) assert.match(rev.description, new RegExp(action, 'u'));
  assert.match(rev.description, /missing/iu);
  assert.match(rev.description, /stale|changed/iu);
  assert.match(rev.description, /current/iu);
  assert.match(rev.description, /get or list|list or get/iu);
});
