// T28: the board tool's list pages through ticket summaries: default 20, limit 1-100,
// offset >= 0. Status filters first; counts cover the whole board; the panel view and get stay complete.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoardStore } from '../lib/board/board-store.mjs';
import { apply as applyBoard, boardToolDefinition } from '../lib/board/board-context.mjs';
import { BOARD_ROUTE_PATH } from '../lib/board/board-routes.mjs';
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

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-board-list-page-'));
const alice = { sessionId: 'conv-a', title: '主对话' };
const bob = { sessionId: 'conv-b', title: '接手对话' };// 25 tickets: T1-T5 done, T6-T10 claimed, T11-T25 open. T1-T10 were touched last, so they sort on top.
async function boardWith25() {
  const folder = dir();
  const root = join(folder, 'work');
  let tick = 0;
  const clock = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString();
  const store = createBoardStore({ file: join(folder, 'shared.json'), clock });
  const posted = [];
  for (let index = 0; index < 25; index++) {
    posted.push(store.post(root, { title: 'ticket ' + (index + 1), ask: 'do ' + (index + 1) }, alice));
  }
  for (let index = 0; index < 10; index++) {
    const claimed = store.claim(root, 'T' + (index + 1), bob, { rev: posted[index].rev, note: 'claim' });
    if (index < 5) store.complete(root, claimed.id, bob, { rev: claimed.rev, note: 'done' });
  }
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  const host = layerHost([{ path: root, sessionIds: ['main'] }], { main });
  await applyBoard(host.ctx, { store, routes: true });
  const exec = session => ({ agent: { session } });
  const tool = boardToolDefinition();
  const route = host.routes.find(item => item.path === BOARD_ROUTE_PATH);
  return { root, store, tool, exec, main, route };
}

test('board list returns 20 summary tickets by default and limit/offset walk every ticket', async () => {
  const { root, store, tool, exec, main } = await boardWith25();
  const order = store.list(root, { summary: true }).tickets.map(ticket => ticket.id);
  assert.equal(order.length, 25);

  const first = await tool.execute({ action: 'list' }, exec(main));
  assert.equal(first.tickets.length, 20, 'the default page holds 20 tickets');
  assert.equal(first.total, 25, 'total is the number of filtered tickets');
  assert.equal(first.limit, 20, 'the default limit is reported');
  assert.equal(first.offset, 0);
  assert.equal(first.hasMore, true);
  assert.deepEqual(first.tickets.map(ticket => ticket.id), order.slice(0, 20));
  assert.equal(first.counts.all, 25, 'counts still cover the whole board');
  for (const ticket of first.tickets) assert.equal(Object.hasOwn(ticket, 'events'), false, 'list tickets stay summaries');

  const rest = await tool.execute({ action: 'list', offset: 20 }, exec(main));
  assert.equal(rest.tickets.length, 5);
  assert.equal(rest.total, 25);
  assert.equal(rest.offset, 20);
  assert.equal(rest.limit, 20);
  assert.equal(rest.hasMore, false);
  assert.deepEqual(rest.tickets.map(ticket => ticket.id), order.slice(20));
  const walked = [...first.tickets, ...rest.tickets].map(ticket => ticket.id);
  assert.equal(new Set(walked).size, 25, 'walking the pages visits every ticket once');
  assert.deepEqual(walked, order);

  const window = await tool.execute({ action: 'list', limit: 7, offset: 7 }, exec(main));
  assert.deepEqual(window.tickets.map(ticket => ticket.id), order.slice(7, 14));
  assert.equal(window.total, 25);
  assert.equal(window.limit, 7);
  assert.equal(window.offset, 7);
  assert.equal(window.hasMore, true);
  assert.equal(window.counts.all, 25);

  const max = await tool.execute({ action: 'list', limit: 100 }, exec(main));
  assert.equal(max.tickets.length, 25, 'limit 100 is allowed');
  assert.equal(max.limit, 100);
  assert.equal(max.hasMore, false);

  const one = await tool.execute({ action: 'list', limit: 1, offset: 24 }, exec(main));
  assert.deepEqual(one.tickets.map(ticket => ticket.id), order.slice(24));
  assert.equal(one.hasMore, false);

  const past = await tool.execute({ action: 'list', offset: 1000 }, exec(main));
  assert.deepEqual(past.tickets, []);
  assert.equal(past.total, 25);
  assert.equal(past.hasMore, false);
});

test('status filters before paging, hasMore follows the filtered tickets and counts stay whole-board', async () => {
  const { root, store, tool, exec, main } = await boardWith25();
  const whole = store.list(root).counts;
  assert.deepEqual(whole, { all: 25, open: 15, claimed: 5, done: 5 });
  const expected = store.list(root, { status: 'open', summary: true }).tickets.map(ticket => ticket.id);
  assert.equal(expected.length, 15);

  const collected = [];
  let offset = 0;
  let pages = 0;
  for (;;) {
    const page = await tool.execute({ action: 'list', status: 'open', limit: 6, offset }, exec(main));
    assert.equal(page.total, expected.length, 'total is the filtered ticket count');
    assert.equal(page.limit, 6);
    assert.equal(page.offset, offset);
    assert.deepEqual(page.counts, whole, 'counts do not change with the filter or the page');
    assert.ok(page.tickets.every(ticket => ticket.status === 'open'), 'only filtered tickets are returned');
    collected.push(...page.tickets.map(ticket => ticket.id));
    pages += 1;
    if (!page.hasMore) break;
    offset += page.tickets.length;
    assert.ok(pages < 10, 'hasMore must eventually turn false');
  }
  assert.equal(pages, 3);
  assert.equal(offset, 12);
  assert.deepEqual(collected, expected, 'paging visits exactly the filtered tickets in order');

  const donePage = await tool.execute({ action: 'list', status: 'done', limit: 2, offset: 1 }, exec(main));
  const doneOrder = store.list(root, { status: 'done', summary: true }).tickets.map(ticket => ticket.id);
  assert.deepEqual(donePage.tickets.map(ticket => ticket.id), doneOrder.slice(1, 3));
  assert.equal(donePage.total, 5);
  assert.equal(donePage.hasMore, true);
  assert.deepEqual(donePage.counts, whole);

  const empty = await tool.execute({ action: 'list', status: 'done', offset: 50 }, exec(main));
  assert.deepEqual(empty.tickets, []);
  assert.equal(empty.total, 5);
  assert.equal(empty.hasMore, false);
});

test('limit and offset are validated, not clamped, and bad calls leave the board alone', async () => {
  const { root, store, tool, exec, main } = await boardWith25();
  const before = store.list(root).tickets.map(ticket => ticket.id);
  const reject = (args, pattern) => assert.rejects(async () => tool.execute({ action: 'list', ...args }, exec(main)), error => {
    assert.equal(error.code, 'TICKET_INVALID', 'invalid ' + JSON.stringify(args) + ' is rejected');
    assert.match(error.message, pattern);
    return true;
  });
  for (const limit of [0, 101, -1, 1.5, '5', null, true]) await reject({ limit }, /limit/u);
  for (const offset of [-1, 1.5, '0', null]) await reject({ offset }, /offset/u);
  assert.throws(() => store.list(root, { limit: 0 }), error => error.code === 'TICKET_INVALID' && /limit/u.test(error.message));
  assert.throws(() => store.list(root, { limit: 101 }), error => error.code === 'TICKET_INVALID' && /limit/u.test(error.message));
  assert.throws(() => store.list(root, { offset: -1 }), error => error.code === 'TICKET_INVALID' && /offset/u.test(error.message));
  assert.deepEqual(store.list(root).tickets.map(ticket => ticket.id), before, 'a rejected call changed nothing');
});

test('the tool schema describes paging; view() and get keep every ticket and event', async () => {
  const definition = boardToolDefinition();
  const properties = definition.parameters.properties;
  assert.equal(properties.limit.type, 'integer');
  assert.equal(properties.limit.minimum, 1);
  assert.equal(properties.limit.maximum, 100);
  assert.match(properties.limit.description, /default 20/u);
  assert.equal(properties.offset.type, 'integer');
  assert.equal(properties.offset.minimum, 0);
  assert.match(properties.offset.description, /default 0/u);
  assert.match(definition.description, /default 20/u, 'the tool description explains the default page');
  assert.match(definition.description, /offset/u, 'the tool description explains paging by offset');
  assert.match(definition.description, /status filters before paging/u);

  const { root, store, tool, exec, main, route } = await boardWith25();
  const unbounded = store.list(root);
  assert.equal(unbounded.tickets.length, 25, 'store list without paging options still returns every ticket');
  assert.ok(unbounded.tickets.every(ticket => Array.isArray(ticket.events) && ticket.events.length > 0), 'the default list keeps events');
  assert.equal(unbounded.total, 25);
  assert.equal(unbounded.limit, null);
  assert.equal(unbounded.offset, 0);
  assert.equal(unbounded.hasMore, false);

  await tool.execute({ action: 'list', limit: 3 }, exec(main));
  assert.equal(store.list(root).tickets.length, 25, 'the tool page does not change the store default list');

  const view = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board?sessionId=main' }, view);
  assert.equal(view.status, 200);
  const body = JSON.parse(view.body);
  assert.equal(body.ok, true);
  assert.equal(body.tickets.length, 25, 'the panel HTTP view still returns every ticket');
  assert.ok(body.tickets.every(ticket => Array.isArray(ticket.events) && ticket.events.length > 0), 'the panel view still carries events');
  assert.equal(body.counts.all, 25);

  const got = await tool.execute({ action: 'get', id: 'T1' }, exec(main));
  assert.ok(Array.isArray(got.events) && got.events.length > 0, 'get still returns the complete ticket');
  assert.deepEqual(got, store.get(root, 'T1'));
});
