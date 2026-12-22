import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boardWorkspaceKey, createBoardStore } from '../lib/board/board-store.mjs';
import { BOARD_RULES, BOARD_SECTION, apply as applyBoard, boardRuntime, boardSectionText, boardToolDefinition } from '../lib/board/board-context.mjs';
import { BOARD_ROUTE_PATH } from '../lib/board/board-routes.mjs';
import { blankDoc, promptRules } from '../lib/project/project-cards.mjs';
import { deriveDeepPtc } from '../lib/preset/model.mjs';
import { featureTree } from '../lib/core/features.mjs';
import snapshot from '../lib/preset/preset.json' with { type: 'json' };

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-board-'));
const alice = { sessionId: 'conv-a', title: '主对话' };
const bob = { sessionId: 'conv-b', title: '接手对话' };
const carol = { sessionId: 'conv-c', title: '另一个对话' };

test('shared board tickets live per workspace, survive a reload and check revisions', async () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  let tick = 0;
  const clock = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString();
  const rootA = join(folder, 'alpha'), rootB = join(folder, 'beta');
  const store = createBoardStore({ file, clock });
  const first = await store.post(rootA, { title: ' 接续实现 X ', background: '前一段做完了 A', ask: '完成 X', acceptance: '测试通过' }, alice);
  assert.equal(first.id, 'T1');
  assert.equal(first.title, '接续实现 X');
  assert.equal(first.status, 'open');
  assert.equal(first.rev, 1);
  assert.deepEqual(first.author, alice);
  assert.equal(first.assignee, null);
  assert.equal(first.events.length, 1);
  assert.equal(first.events[0].type, 'created');
  assert.deepEqual(store.list(rootB).tickets, [], 'another workspace sees no ticket');
  assert.deepEqual(store.list(rootA).counts, { all: 1, open: 1, claimed: 0, done: 0 });
  const reloaded = createBoardStore({ file, clock });
  assert.equal(reloaded.get(rootA, 't1').title, '接续实现 X', 'the id resolves case-insensitively after a reload');
  const second = await reloaded.post(rootA, { title: '另一张', ask: '做 Y' }, alice);
  assert.equal(second.id, 'T2');
  const claimed = await reloaded.claim(rootA, 'T1', bob, { rev: first.rev, note: '我来接' });
  assert.equal(claimed.status, 'claimed');
  assert.deepEqual(claimed.assignee, bob);
  assert.equal(claimed.rev, first.rev + 1);
  assert.equal(claimed.events.at(-1).type, 'claimed');
  assert.equal(claimed.events.at(-1).text, '我来接');
  await assert.rejects(reloaded.claim(rootA, 'T1', carol, { rev: claimed.rev }), error => error.code === 'TICKET_STATE');
  await assert.rejects(reloaded.claim(rootA, 'T1', carol, { rev: first.rev }), error => error.code === 'TICKET_CHANGED');
  const updated = await reloaded.update(rootA, 'T1', bob, { note: '完成一半', rev: claimed.rev });
  assert.equal(updated.rev, claimed.rev + 1);
  assert.equal(updated.events.at(-1).text, '完成一半');
  await assert.rejects(reloaded.update(rootA, 'T1', carol, { note: '越权', rev: updated.rev }), error => error.code === 'TICKET_FORBIDDEN');
  await assert.rejects(reloaded.update(rootA, 'T1', bob, { note: '过期', rev: claimed.rev }), error => error.code === 'TICKET_CHANGED');
  const released = await reloaded.release(rootA, 'T1', bob, { rev: updated.rev, note: '交还' });
  assert.equal(released.status, 'open');
  assert.equal(released.assignee, null);
  const claimedAgain = await reloaded.claim(rootA, 'T1', carol, { rev: released.rev });
  assert.equal(claimedAgain.assignee.sessionId, 'conv-c');
  const done = await reloaded.complete(rootA, 'T1', carol, { rev: claimedAgain.rev, note: '已完成，测试通过' });
  assert.equal(done.status, 'done');
  assert.equal(done.events.at(-1).type, 'completed');
  assert.equal(done.events.at(-1).text, '已完成，测试通过');
  assert.deepEqual(reloaded.list(rootA, { status: 'done' }).tickets.map(ticket => ticket.id), ['T1']);
  await assert.rejects(reloaded.update(rootA, 'T1', carol, { note: 'x', rev: done.rev }), error => error.code === 'TICKET_STATE');
  const reopened = await reloaded.reopen(rootA, 'T1', alice, { rev: done.rev, note: '还需补充' });
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.assignee, null);
  assert.deepEqual(reopened.events.map(event => event.type), ['created', 'claimed', 'updated', 'released', 'claimed', 'completed', 'reopened']);
  assert.equal(reloaded.list(rootA).counts.all, 2);
  assert.equal(reloaded.list(rootB).counts.all, 0, 'reloads keep workspaces isolated');
  assert.match(readFileSync(file, 'utf8'), /"T1"/);
});

test('invalid tickets and unsupported filters fail with named errors', async () => {
  const folder = dir();
  const store = createBoardStore({ file: join(folder, 'shared.json') });
  const root = join(folder, 'work');
  assert.throws(() => store.post(root, { title: '', ask: 'x' }, alice), /title cannot be empty/u);
  assert.throws(() => store.post(root, { title: 'x' }, alice), /ask is required/u);
  assert.throws(() => store.post(root, { title: 'x', ask: 'y', background: 'z'.repeat(6001) }, alice), /background is longer/u);
  assert.throws(() => store.list(root, { status: 'weird' }), error => error.code === 'TICKET_INVALID');
  assert.throws(() => store.get(root, 'T404'), error => error.code === 'TICKET_NOT_FOUND');
  const posted = await store.post(root, { title: 'x', ask: 'y' }, alice);
  await assert.rejects(store.claim(root, posted.id, bob, { rev: 99 }), error => error.code === 'TICKET_CHANGED' && /current rev 1/u.test(error.message));
  await assert.rejects(store.complete(root, posted.id, bob, {}), error => error.code === 'TICKET_FORBIDDEN');
  await assert.rejects(store.reopen(root, posted.id, alice, {}), error => error.code === 'TICKET_STATE');
  await assert.rejects(store.update(root, posted.id, alice, { rev: posted.rev }), /at least one of/u);
});

test('two stores writing one board file keep every ticket', async () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'work');
  const first = createBoardStore({ file }), second = createBoardStore({ file });
  const posted = await Promise.all([
    first.post(root, { title: 'A', ask: 'a' }, alice),
    second.post(root, { title: 'B', ask: 'b' }, bob),
  ]);
  assert.deepEqual(posted.map(ticket => ticket.id).sort(), ['T1', 'T2'], 'ids are handed out under the lock');
  const titles = createBoardStore({ file }).list(root).tickets.map(ticket => ticket.title).sort();
  assert.deepEqual(titles, ['A', 'B'], 'neither write dropped the other ticket');
});

test('the shared board prompt covers handoff tickets, consent before claiming and no handoff documents', () => {
  assert.match(BOARD_RULES, /Do not write handoff documents/u);
  assert.match(BOARD_RULES, /ask the user whether you should claim it/u);
  assert.match(BOARD_RULES, /A ticket is not a confirmed task card/u);
  const root = dir();
  const ctx = { get: name => name === 'agentPresets' ? { presetForSession: session => session?.header?.agentPreset }
    : name === 'workspaceRegistry' ? { list: () => [{ path: root, sessionIds: ['main'] }] } : undefined };
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  assert.equal(boardSectionText(ctx, { agent: { session: main } }), BOARD_RULES);
  assert.equal(boardSectionText(ctx, { agent: { session: { ...main, header: { ...main.header, agentPreset: 'standard' } } } }), '');
  assert.equal(boardSectionText(ctx, { agent: { session: { ...main, id: 'child', header: { ...main.header, parentSession: 'main' } } } }), '');
  assert.equal(boardSectionText(ctx, { agent: { session: { id: 'nowhere', header: { agentPreset: 'deeper-ptc' } } } }), '');
  assert.match(promptRules(blankDoc(), { deep: true, sharedBoard: true }), /Shared board tickets, not handoff documents/u);
  assert.doesNotMatch(promptRules(blankDoc(), { deep: true, sharedBoard: false }), /Shared board tickets/u);
  assert.doesNotMatch(promptRules(blankDoc(), { deep: false, sharedBoard: true }), /Shared board tickets/u);
});

test('shared board is on by default under projectCards and adds its preset tool row', () => {
  const defaults = featureTree(() => undefined);
  assert.equal(defaults.effective('sharedBoard'), true);
  const noProject = featureTree(name => name === 'projectCards' ? false : undefined);
  assert.equal(noProject.own('sharedBoard'), true, 'turning the parent off keeps the child switch');
  assert.equal(noProject.effective('sharedBoard'), false);
  const rows = options => deriveDeepPtc(snapshot, { environment: 'powershell', ...options }, 'win32').preset.plugins.map(row => row.name);
  assert.ok(rows({}).includes('dsh-deeper-ptc/board-tool'));
  assert.ok(!rows({ sharedBoard: false }).includes('dsh-deeper-ptc/board-tool'));
  assert.ok(!rows({ projectCards: false }).includes('dsh-deeper-ptc/board-tool'));
  assert.ok(!rows({ safeMode: true }).includes('dsh-deeper-ptc/board-tool'));
});

function layerHost(workspaces, sessions = {}) {
  const sections = new Map();
  const routes = [];
  const servers = { register(route) { routes.push(route); return () => {}; } };
  const ctx = {
    logger: { warn() {} },
    systemPrompt: { section(definition) { sections.set(definition.name, definition); return () => sections.delete(definition.name); } },
    get(name) {
      if (name === 'agentPresets') return { presetForSession: session => session?.header?.agentPreset };
      if (name === 'workspaceRegistry') return { list: () => workspaces };
      if (name === 'agents') return { get: id => sessions[id] === undefined ? undefined : { session: sessions[id] } };
      if (name === 'webServer') return servers;
      return undefined;
    },
    effect(callback) { const dispose = callback(); return () => { if (typeof dispose === 'function') dispose(); }; },
    inject(names, callback) { callback(ctx); return () => {}; },
    plugin(plugin) { return { await: async () => { const dispose = plugin.apply(ctx); return typeof dispose === 'function' ? dispose : undefined; } }; },
  };
  return { ctx, sections, routes };
}

function response() {
  return { status: 0, body: '', writeHead(status) { this.status = status; }, end(chunk) { if (chunk !== undefined) this.body += chunk; } };
}

test('the board tool shares tickets across conversations of one workspace and the route shows the same board', async () => {
  const folder = dir();
  const root = join(folder, 'work'), other = join(folder, 'other');
  const store = createBoardStore({ file: join(folder, 'shared.json') });
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  const second = { id: 'second', header: { cwd: root, agentPreset: 'deeper-ptc', label: '接手对话' } };
  const elsewhere = { id: 'other', header: { cwd: other, agentPreset: 'deeper-ptc', label: '别的工作区' } };
  const host = layerHost([{ path: root, sessionIds: ['main', 'second'] }, { path: other, sessionIds: ['other'] }],
    { main, second, other: elsewhere });
  const listeners = new Set();
  let on = true;
  await applyBoard(host.ctx, { store, enabled: () => on, watch: listener => { listeners.add(listener); return () => listeners.delete(listener); }, routes: true });
  assert.ok(host.routes.some(route => route.path === BOARD_ROUTE_PATH), 'the browser view route is registered');
  const route = host.routes.find(item => item.path === BOARD_ROUTE_PATH);
  const exec = session => ({ agent: { session } });
  const section = host.sections.get(BOARD_SECTION);
  assert.ok(section, 'the prompt section is mounted');
  assert.equal(section.text({ agent: { session: main } }), BOARD_RULES);
  assert.equal(section.text({ agent: { session: { ...main, header: { ...main.header, agentPreset: 'standard' } } } }), '');
  const tool = boardToolDefinition();
  const ticket = await tool.execute({ action: 'post', title: '交接 X', background: '背景 A', ask: '做完 X', acceptance: '测试通过' }, exec(main));
  assert.equal(ticket.author.title, '主对话');
  const seen = await tool.execute({ action: 'list' }, exec(second));
  assert.equal(seen.tickets.length, 1);
  assert.equal(seen.tickets[0].id, ticket.id);
  assert.equal((await tool.execute({ action: 'list' }, exec(elsewhere))).tickets.length, 0, 'another workspace sees an empty board');
  const claimed = await tool.execute({ action: 'claim', id: ticket.id, rev: ticket.rev }, exec(second));
  assert.equal(claimed.status, 'claimed');
  assert.equal(claimed.assignee.sessionId, 'second');
  assert.equal(claimed.assignee.title, '接手对话');
  const got = await tool.execute({ action: 'get', id: ticket.id }, exec(main));
  assert.equal(got.assignee.title, '接手对话');
  const done = await tool.execute({ action: 'complete', id: ticket.id, rev: got.rev, note: '完成' }, exec(second));
  assert.equal(done.status, 'done');
  const listed = response();
  route.handler({ method: 'GET', url: `/deeper-ptc/board?sessionId=second` }, listed);
  assert.equal(listed.status, 200);
  const body = JSON.parse(listed.body);
  assert.equal(body.ok, true);
  assert.equal(body.tickets[0].status, 'done');
  assert.equal(body.counts.done, 1);
  const missing = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board' }, missing);
  assert.equal(missing.status, 400);
  const unknown = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board?sessionId=ghost' }, unknown);
  assert.equal(unknown.status, 404);
  const wrongMethod = response();
  route.handler({ method: 'POST', url: '/deeper-ptc/board?sessionId=main' }, wrongMethod);
  assert.equal(wrongMethod.status, 405);
  const kid = { id: 'kid', header: { cwd: root, agentPreset: 'deeper-ptc', parentSession: 'main' } };
  await assert.rejects(() => tool.execute({ action: 'list' }, exec(kid)), /Only the conversation itself/u);
  on = false;
  for (const listener of listeners) listener();
  assert.equal(host.sections.has(BOARD_SECTION), false, 'turning sharedBoard off removes the prompt');
  await assert.rejects(() => tool.execute({ action: 'list' }, exec(main)), /turned off/u);
  const off = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board?sessionId=main' }, off);
  assert.equal(off.status, 404);
  on = true;
  for (const listener of listeners) listener();
  assert.ok(host.sections.has(BOARD_SECTION), 'turning it back on restores the prompt');
  assert.equal((await tool.execute({ action: 'list' }, exec(main))).tickets.length, 1);
  await assert.rejects(() => boardToolDefinition({ api: undefined }).execute({ action: 'list' }, exec(main)), /not ready yet/u);
  assert.equal(typeof boardRuntime, 'object');
});

test('a hand-edited or partial ticket is repaired on read instead of breaking the board', async () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  const root = join(folder, 'gamma');
  const valid = { id: 'T2', title: 'Valid', background: '', ask: 'do it', acceptance: '', status: 'open', rev: 3,
    author: alice, assignee: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', events: [] };
  writeFileSync(file, JSON.stringify({ v: 1, boards: {
    [boardWorkspaceKey(root)]: { root, next: 1, tickets: [
      null,
      { id: 'T1', status: 'claimed', author: alice },
      { ...valid },
      { id: 'T3', status: 'open' },
    ] },
  } }));
  const store = createBoardStore({ file });
  const listed = store.list(root);
  const ids = listed.tickets.map(ticket => ticket.id);
  assert.deepEqual(ids.sort(), ['T1', 'T2'], 'the malformed tickets are repaired or dropped');
  const repaired = listed.tickets.find(ticket => ticket.id === 'T1');
  assert.equal(repaired.status, 'open', 'a claimed ticket without an assignee returns to open');
  assert.equal(repaired.assignee, null);
  assert.deepEqual(repaired.events, []);
  const posted = await store.post(root, { title: 'New', ask: 'next' }, bob);
  assert.equal(posted.id, 'T3', 'a new id never reuses one already in the file');
  assert.equal(store.list(root).tickets.length, 3);
});
