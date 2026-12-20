import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoardStore } from '../lib/board/board-store.mjs';
import { apply as applyBoard, boardToolDefinition } from '../lib/board/board-context.mjs';
import { BOARD_ROUTE_PATH } from '../lib/board/board-routes.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-board-summary-'));
const alice = { sessionId: 'conv-a', title: '主对话' };
const bob = { sessionId: 'conv-b', title: '接手对话' };
const TICKET_FIELDS = ['id', 'title', 'background', 'ask', 'acceptance', 'status', 'rev', 'author', 'assignee', 'createdAt', 'updatedAt'];

function withoutEvents(ticket) {
  const { events: _events, ...rest } = ticket;
  return rest;
}

test('the board store keeps full tickets by default and omits only events in summary mode', () => {
  const folder = dir();
  const file = join(folder, 'shared.json');
  let tick = 0;
  const clock = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString();
  const root = join(folder, 'work'), other = join(folder, 'other');
  const store = createBoardStore({ file, clock });
  const first = store.post(root, { title: '交接 X', background: '背景 A', ask: '做完 X', acceptance: '测试通过' }, alice);
  const claimed = store.claim(root, 'T1', bob, { rev: first.rev, note: '我来接' });
  store.post(root, { title: '第二张', ask: '做 Y' }, alice);

  const full = store.list(root);
  assert.equal(full.tickets.length, 2);
  for (const ticket of full.tickets) assert.ok(Array.isArray(ticket.events) && ticket.events.length >= 1, 'default list keeps events');
  const fullClaimed = full.tickets.find(ticket => ticket.id === 'T1');
  assert.deepEqual(fullClaimed, claimed);
  assert.deepEqual(store.list(root, undefined).tickets, full.tickets, 'a missing option object keeps the default list');
  assert.deepEqual(store.list(root, { summary: false }).tickets, full.tickets, 'explicitly turning summary off keeps the default list');

  const summary = store.list(root, { summary: true });
  assert.deepEqual(summary.workspace, full.workspace);
  assert.deepEqual(summary.counts, full.counts);
  assert.deepEqual(summary.tickets.map(ticket => ticket.id), full.tickets.map(ticket => ticket.id));
  assert.equal(summary.tickets.length, 2);
  for (const ticket of summary.tickets) {
    assert.equal(Object.hasOwn(ticket, 'events'), false, 'summary tickets do not carry an events field');
    assert.deepEqual(Object.keys(ticket).sort(), [...TICKET_FIELDS].sort());
  }
  assert.deepEqual(summary.tickets.find(ticket => ticket.id === 'T1'), withoutEvents(fullClaimed));
  assert.equal(summary.tickets.find(ticket => ticket.id === 'T1').assignee.sessionId, 'conv-b');
  assert.equal(summary.tickets.find(ticket => ticket.id === 'T1').rev, claimed.rev);
  assert.deepEqual(store.list(other, { summary: true }).tickets, [], 'summary mode stays scoped to its workspace');

  const claimedOnly = store.list(root, { summary: true, status: 'claimed' });
  assert.deepEqual(claimedOnly.counts, full.counts);
  assert.deepEqual(claimedOnly.tickets.map(ticket => ticket.id), ['T1']);
  assert.equal(Object.hasOwn(claimedOnly.tickets[0], 'events'), false);
  const opened = store.list(root, { status: 'open' });
  assert.deepEqual(opened.tickets.map(ticket => ticket.id), ['T2']);
  assert.ok(opened.tickets.every(ticket => Array.isArray(ticket.events)), 'filtered default list keeps events');

  const edited = store.list(root, { summary: true });
  for (const ticket of edited.tickets) {
    ticket.title = '被改写';
    ticket.events = [];
  }
  const again = store.list(root);
  assert.ok(again.tickets.every(ticket => Array.isArray(ticket.events) && ticket.events.length >= 1), 'editing a summary does not touch the stored events');
  assert.ok(again.tickets.every(ticket => ticket.title !== '被改写'), 'editing a summary does not write back to the board');
  assert.deepEqual(store.get(root, 'T1').events.map(event => event.type), ['created', 'claimed']);
  assert.match(readFileSync(file, 'utf8'), /"events"/u, 'the board file still stores events');
});

function layerHost(workspaces, sessions) {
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

test('the board tool lists summaries while get and the HTTP panel view keep full events', async () => {
  const folder = dir();
  const root = join(folder, 'work');
  const store = createBoardStore({ file: join(folder, 'shared.json') });
  const main = { id: 'main', header: { cwd: root, agentPreset: 'deeper-ptc', label: '主对话' } };
  const second = { id: 'second', header: { cwd: root, agentPreset: 'deeper-ptc', label: '接手对话' } };
  const host = layerHost([{ path: root, sessionIds: ['main', 'second'] }], { main, second });
  await applyBoard(host.ctx, { store, routes: true });
  const route = host.routes.find(item => item.path === BOARD_ROUTE_PATH);
  assert.ok(route, 'the browser view route is registered');
  const exec = session => ({ agent: { session } });
  const tool = boardToolDefinition();

  const posted = await tool.execute({ action: 'post', title: '交接 X', background: '背景 A', ask: '做完 X', acceptance: '测试通过' }, exec(main));
  const claimed = await tool.execute({ action: 'claim', id: posted.id, rev: posted.rev, note: '我来接' }, exec(second));
  assert.equal(claimed.assignee.sessionId, 'second');

  const listed = await tool.execute({ action: 'list' }, exec(main));
  assert.equal(listed.tickets.length, 1);
  const summaryTicket = listed.tickets[0];
  assert.equal(Object.hasOwn(summaryTicket, 'events'), false, 'board list tickets carry no events field');
  assert.deepEqual(Object.keys(summaryTicket).sort(), [...TICKET_FIELDS].sort());
  assert.deepEqual(summaryTicket, withoutEvents(claimed));
  assert.equal(summaryTicket.title, '交接 X');
  assert.equal(summaryTicket.background, '背景 A');
  assert.equal(summaryTicket.ask, '做完 X');
  assert.equal(summaryTicket.acceptance, '测试通过');
  assert.equal(summaryTicket.status, 'claimed');
  assert.equal(summaryTicket.rev, claimed.rev);
  assert.deepEqual(summaryTicket.author, { sessionId: 'main', title: '主对话' });
  assert.deepEqual(summaryTicket.assignee, { sessionId: 'second', title: '接手对话' });
  assert.equal(summaryTicket.createdAt, posted.createdAt);
  assert.equal(summaryTicket.updatedAt, claimed.updatedAt);

  const filtered = await tool.execute({ action: 'list', status: 'claimed' }, exec(main));
  assert.deepEqual(filtered.tickets.map(ticket => ticket.id), ['T1']);
  assert.equal(Object.hasOwn(filtered.tickets[0], 'events'), false);
  assert.deepEqual((await tool.execute({ action: 'list', status: 'done' }, exec(main))).tickets, []);

  const got = await tool.execute({ action: 'get', id: 'T1' }, exec(main));
  assert.ok(Array.isArray(got.events), 'board get returns the events array');
  assert.deepEqual(got.events.map(event => event.type), ['created', 'claimed']);
  assert.equal(got.events[1].text, '我来接');
  assert.equal(got.events[1].by.sessionId, 'second');
  assert.deepEqual(got, claimed);
  assert.deepEqual(store.list(root).tickets, [got], 'the store default list stays complete after a tool list');

  const view = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board?sessionId=second' }, view);
  assert.equal(view.status, 200);
  const body = JSON.parse(view.body);
  assert.equal(body.ok, true);
  assert.deepEqual(body.counts, listed.counts);
  assert.equal(body.tickets.length, 1);
  assert.ok(Array.isArray(body.tickets[0].events), 'the panel HTTP view still returns events');
  assert.deepEqual(body.tickets[0].events.map(event => event.type), ['created', 'claimed']);
  assert.deepEqual(body.tickets[0], got);

  await tool.execute({ action: 'complete', id: 'T1', rev: got.rev, note: '完成' }, exec(second));
  const afterDone = response();
  route.handler({ method: 'GET', url: '/deeper-ptc/board?sessionId=main' }, afterDone);
  assert.equal(afterDone.status, 200);
  assert.deepEqual(JSON.parse(afterDone.body).tickets[0].events.map(event => event.type), ['created', 'claimed', 'completed']);
  const doneList = await tool.execute({ action: 'list', status: 'done' }, exec(main));
  assert.equal(Object.hasOwn(doneList.tickets[0], 'events'), false);
  assert.equal(doneList.tickets[0].status, 'done');
});
