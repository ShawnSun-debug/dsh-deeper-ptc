import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_LIMITS, createBoardStore } from '../lib/board/board-store.mjs';
import { apply as applyBoard, boardToolDefinition } from '../lib/board/board-context.mjs';
import { PRE_CARD, READ_ONLY, REFUSED, unconfirmedAccess } from '../lib/interaction/unconfirmed-policy.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-board-delete-'));
const alice = { sessionId: 'conv-a', title: '主对话' };
const bob = { sessionId: 'conv-b', title: '接手对话' };
const carol = { sessionId: 'conv-c', title: '另一个对话' };
const byCode = code => error => error.code === code;

function completedTicket(store, root, author = alice, assignee = bob) {
  const posted = store.post(root, { title: '已完成的票', ask: '做完 X' }, author);
  const claimed = store.claim(root, posted.id, assignee, { rev: posted.rev, note: '我来接' });
  return store.complete(root, posted.id, assignee, { rev: claimed.rev, note: '已完成' });
}

test('delete removes a done ticket for its assignee or author, frees the slot and survives a reload', () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const store = createBoardStore({ file });
  const done = completedTicket(store, root);
  assert.equal(done.status, 'done');
  const removed = store.delete(root, done.id, bob, { rev: done.rev });
  assert.equal(removed.id, done.id);
  assert.equal(removed.status, 'done');
  assert.deepEqual(store.list(root).tickets, []);
  assert.deepEqual(store.list(root).counts, { all: 0, open: 0, claimed: 0, done: 0 });
  assert.throws(() => store.get(root, done.id), byCode('TICKET_NOT_FOUND'));
  const fresh = store.post(root, { title: '新票', ask: '做 Y' }, alice);
  assert.equal(fresh.id, 'T2', 'ids are not reused after a delete');
  const doneAgain = store.complete(root, fresh.id, alice, { rev: fresh.rev, note: '作者直接完成' });
  assert.equal(doneAgain.status, 'done');
  const removedByAuthor = store.delete(root, doneAgain.id, alice, { rev: doneAgain.rev });
  assert.equal(removedByAuthor.id, doneAgain.id);
  const reloaded = createBoardStore({ file });
  assert.deepEqual(reloaded.list(root).tickets, []);
  assert.throws(() => reloaded.get(root, doneAgain.id), byCode('TICKET_NOT_FOUND'));
  assert.equal(reloaded.post(root, { title: '删除后还能发', ask: '做 Z' }, alice).status, 'open');
});

test('delete needs the current rev and refuses conversations that are neither author nor assignee', () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const store = createBoardStore({ file });
  const done = completedTicket(store, root);
  assert.equal(done.rev, 3);
  const before = readFileSync(file, 'utf8');
  assert.throws(() => store.delete(root, done.id, carol, { rev: done.rev }), byCode('TICKET_FORBIDDEN'));
  assert.throws(() => store.delete(root, done.id, alice, {}), byCode('TICKET_INVALID'));
  assert.throws(() => store.delete(root, done.id, bob, { rev: undefined }), byCode('TICKET_INVALID'));
  assert.throws(() => store.delete(root, done.id, bob, { rev: null }), byCode('TICKET_INVALID'));
  for (const rev of [0, -1, 1.5, '3']) {
    assert.throws(() => store.delete(root, done.id, alice, { rev }), byCode('TICKET_INVALID'), 'invalid rev ' + String(rev));
  }
  assert.throws(() => store.delete(root, done.id, alice, { rev: done.rev - 1 }), error => error.code === 'TICKET_CHANGED' && /current rev 3/u.test(error.message));
  assert.throws(() => store.delete(root, done.id, bob, { rev: 99 }), byCode('TICKET_CHANGED'));
  assert.throws(() => store.delete(root, 'T404', alice, { rev: 1 }), byCode('TICKET_NOT_FOUND'));
  assert.deepEqual(store.get(root, done.id), done, 'every rejected delete leaves the ticket as it was');
  assert.equal(readFileSync(file, 'utf8'), before, 'rejected deletes do not write the board file');
  assert.equal(store.delete(root, done.id, alice, { rev: done.rev }).id, done.id, 'the author may still delete it later');
});

test('open and claimed tickets cannot be deleted and the board stays untouched', () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const store = createBoardStore({ file });
  const open = store.post(root, { title: '未完成', ask: '做 W' }, alice);
  const beforeOpen = readFileSync(file, 'utf8');
  assert.throws(() => store.delete(root, open.id, alice, { rev: open.rev }), byCode('TICKET_STATE'));
  assert.throws(() => store.delete(root, open.id, carol, { rev: open.rev }), byCode('TICKET_FORBIDDEN'));
  assert.equal(readFileSync(file, 'utf8'), beforeOpen);
  const claimed = store.claim(root, open.id, bob, { rev: open.rev });
  const beforeClaimed = readFileSync(file, 'utf8');
  const listed = store.list(root);
  assert.throws(() => store.delete(root, claimed.id, bob, { rev: claimed.rev }), byCode('TICKET_STATE'));
  assert.throws(() => store.delete(root, claimed.id, alice, { rev: claimed.rev }), byCode('TICKET_STATE'));
  assert.throws(() => store.delete(root, claimed.id, carol, { rev: claimed.rev }), byCode('TICKET_FORBIDDEN'));
  assert.equal(readFileSync(file, 'utf8'), beforeClaimed);
  assert.deepEqual(store.list(root), listed);
  assert.deepEqual(store.get(root, claimed.id), claimed);
  assert.equal(claimed.status, 'claimed');
});

test('a full board tells the caller to delete done tickets, and deleting one makes room for a new post', () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const store = createBoardStore({ file });
  const limit = BOARD_LIMITS.ticketsPerWorkspace;
  assert.equal(limit, 1000);
  for (let index = 0; index < limit; index += 1) store.post(root, { title: '票 ' + (index + 1), ask: '做 ' + (index + 1) }, alice);
  assert.equal(store.list(root).counts.all, limit);
  assert.throws(() => store.post(root, { title: '放不下', ask: '做不了' }, alice), error => error.code === 'TICKET_LIMIT'
    && /delete/iu.test(error.message) && /\bdone\b/iu.test(error.message), 'the limit error points at deleting done tickets');
  const finished = store.complete(root, 'T1', alice, { rev: 1, note: '完成第一张' });
  assert.equal(finished.status, 'done');
  assert.throws(() => store.post(root, { title: '还是放不下', ask: '做不了' }, alice), byCode('TICKET_LIMIT'));
  const removed = store.delete(root, 'T1', alice, { rev: finished.rev });
  assert.equal(removed.id, 'T1');
  assert.deepEqual(store.list(root).counts, { all: limit - 1, open: limit - 1, claimed: 0, done: 0 });
  const fresh = store.post(root, { title: '满额后新发的票', ask: '做新的事' }, alice);
  assert.equal(fresh.status, 'open');
  assert.equal(store.list(root).counts.all, limit);
  assert.equal(store.get(root, fresh.id).id, fresh.id);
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

test('board tool: the declaration names delete, and delete works through execute only for done tickets with the current rev', async () => {
  const folder = dir();
  const root = join(folder, 'work');
  const store = createBoardStore({ file: join(folder, 'shared.json') });
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  const second = { id: 'second', header: { cwd: root, agentPreset: 'deeper-ptc', label: '接手对话' } };
  const other = { id: 'third', header: { cwd: root, agentPreset: 'deeper-ptc', label: '旁观对话' } };
  const host = layerHost([{ path: root, sessionIds: ['main', 'second', 'third'] }], { main, second, third: other });
  await applyBoard(host.ctx, { store, routes: false });
  const tool = boardToolDefinition();
  const exec = session => ({ agent: { session } });
  const action = tool.parameters.properties.action;
  assert.ok(action.enum.includes('delete'), 'the action enum declares delete');
  assert.match(tool.description, /delete/u, 'the tool description names delete');
  assert.match(tool.parameters.properties.id.description, /delete/u);
  assert.match(tool.parameters.properties.rev.description, /delete/u);
  assert.equal(unconfirmedAccess('board', { action: 'delete' }), REFUSED, 'before the card is confirmed, delete is refused');
  assert.equal(unconfirmedAccess('board', { action: 'list' }), READ_ONLY);
  assert.equal(unconfirmedAccess('board', { action: 'claim' }), PRE_CARD);

  const posted = await tool.execute({ action: 'post', title: '交接', background: '背景', ask: '做 X', acceptance: '测试过' }, exec(main));
  const claimed = await tool.execute({ action: 'claim', id: posted.id, rev: posted.rev }, exec(second));
  const done = await tool.execute({ action: 'complete', id: posted.id, rev: claimed.rev, note: '完成' }, exec(second));
  await assert.rejects(() => tool.execute({ action: 'delete', id: done.id, rev: done.rev }, exec(other)), byCode('TICKET_FORBIDDEN'));
  await assert.rejects(() => tool.execute({ action: 'delete', id: done.id }, exec(main)), byCode('TICKET_INVALID'));
  await assert.rejects(() => tool.execute({ action: 'delete', id: done.id, rev: done.rev - 1 }, exec(main)), byCode('TICKET_CHANGED'));
  assert.equal((await tool.execute({ action: 'list' }, exec(main))).counts.done, 1, 'failed deletes leave the ticket on the board');
  const removed = await tool.execute({ action: 'delete', id: done.id, rev: done.rev }, exec(second));
  assert.equal(removed.id, done.id);
  const empty = await tool.execute({ action: 'list' }, exec(main));
  assert.deepEqual(empty.tickets, []);
  await assert.rejects(() => tool.execute({ action: 'get', id: done.id }, exec(main)), byCode('TICKET_NOT_FOUND'));
  const next = await tool.execute({ action: 'post', title: '下一张', ask: '做 Y' }, exec(main));
  assert.equal(next.status, 'open');

  await assert.rejects(() => tool.execute({ action: 'delete', id: next.id, rev: next.rev }, exec(main)), byCode('TICKET_STATE'));
  const nextClaimed = await tool.execute({ action: 'claim', id: next.id, rev: next.rev }, exec(second));
  await assert.rejects(() => tool.execute({ action: 'delete', id: next.id, rev: nextClaimed.rev }, exec(second)), byCode('TICKET_STATE'));
  assert.equal((await tool.execute({ action: 'get', id: next.id }, exec(main))).status, 'claimed');
  const nextDone = await tool.execute({ action: 'complete', id: next.id, rev: nextClaimed.rev }, exec(second));
  const removedByAuthor = await tool.execute({ action: 'delete', id: next.id, rev: nextDone.rev }, exec(main));
  assert.equal(removedByAuthor.id, next.id);
  assert.deepEqual((await tool.execute({ action: 'list' }, exec(main))).tickets, []);
});
