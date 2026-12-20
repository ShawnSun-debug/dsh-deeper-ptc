import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBoardStore } from '../lib/board/board-store.mjs';

const worker = fileURLToPath(new URL('./fixtures/board-lock-worker.mjs', import.meta.url));
const alice = { sessionId: 'conv-a', title: 'main conversation' };
const bob = { sessionId: 'conv-b', title: 'second conversation' };
const carol = { sessionId: 'conv-c', title: 'third conversation' };

function workspace() {
  const folder = mkdtempSync(join(tmpdir(), 'dpt-board-lock-'));
  return { folder, file: join(folder, 'shared.json'), root: join(folder, 'work'), lock: join(folder, 'shared.json.lock') };
}

function runWorker(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [worker, JSON.stringify(payload)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`worker timed out: ${stderr}`)); }, 30000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      try {
        const line = stdout.trim().split('\n').filter(Boolean).at(-1);
        if (!line) throw new Error(`worker produced no result (code ${code}, signal ${signal}): ${stderr}`);
        resolve({ ...JSON.parse(line), exitCode: code, stderr });
      } catch (error) { reject(new Error(`${error.message}; stdout=${stdout}; stderr=${stderr}`)); }
    });
  });
}

const race = (payloads, leadMs = 500) => {
  const startAt = Date.now() + leadMs;
  return Promise.all(payloads.map(payload => runWorker({ ...payload, startAt })));
};

test('two real child processes posting at once keep every ticket in valid JSON', async () => {
  const { file, root, lock } = workspace();
  const count = 12;
  const results = await race([
    { mode: 'post', file, root, count, prefix: 'alpha', actor: alice },
    { mode: 'post', file, root, count, prefix: 'beta', actor: bob },
  ]);
  for (const result of results) assert.equal(result.ok, true, `worker failed: ${JSON.stringify(result)}`);
  assert.notEqual(results[0].pid, process.pid, 'the posting worker is a separate process');
  assert.notEqual(results[1].pid, process.pid, 'the posting worker is a separate process');
  assert.notEqual(results[0].pid, results[1].pid, 'two different child processes posted');
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  assert.equal(parsed.v, 1);
  const boards = Object.values(parsed.boards);
  assert.equal(boards.length, 1);
  const tickets = boards[0].tickets;
  assert.equal(tickets.length, count * 2, 'no ticket is lost or overwritten');
  assert.equal(new Set(tickets.map(ticket => ticket.id)).size, count * 2, 'every ticket id is unique');
  const titles = new Set(tickets.map(ticket => ticket.title));
  for (let index = 0; index < count; index++) {
    assert.ok(titles.has(`alpha ${index}`), `alpha ${index} survived`);
    assert.ok(titles.has(`beta ${index}`), `beta ${index} survived`);
  }
  assert.equal(existsSync(lock), false, 'no lock file is left beside the board');
});

test('two child processes claiming the same ticket at one revision: exactly one wins, the other gets TICKET_CHANGED', async () => {
  const { file, root, lock } = workspace();
  const store = createBoardStore({ file });
  for (let round = 0; round < 3; round++) {
    const posted = store.post(root, { title: `claim race ${round}`, ask: 'claim me' }, alice);
    const results = await race([
      { mode: 'claim', file, root, ticketId: posted.id, rev: posted.rev, actor: bob },
      { mode: 'claim', file, root, ticketId: posted.id, rev: posted.rev, actor: carol },
    ]);
    const winners = results.filter(result => result.ok);
    const losers = results.filter(result => !result.ok);
    assert.equal(winners.length, 1, `exactly one claim succeeds: ${JSON.stringify(results)}`);
    assert.equal(losers.length, 1);
    assert.equal(losers[0].code, 'TICKET_CHANGED', `stale claim is rejected: ${JSON.stringify(losers[0])}`);
    const winner = winners[0].ticket.assignee.sessionId === bob.sessionId ? bob : carol;
    const ticket = store.get(root, posted.id);
    assert.equal(ticket.rev, posted.rev + 1, 'the winning claim advanced the revision once');
    assert.equal(ticket.status, 'claimed');
    assert.equal(ticket.assignee.sessionId, winner.sessionId);
    assert.deepEqual(ticket.events.map(event => event.type), ['created', 'claimed'], 'only one claim event was recorded');
    assert.equal(existsSync(lock), false);
  }
});

test('two child processes updating the same ticket at one revision do not overwrite each other', async () => {
  const { file, root, lock } = workspace();
  const store = createBoardStore({ file });
  for (let round = 0; round < 3; round++) {
    const posted = store.post(root, { title: `update race ${round}`, ask: 'update me' }, alice);
    const results = await race([
      { mode: 'update', file, root, ticketId: posted.id, rev: posted.rev, actor: alice, title: 'from first writer', note: 'first note' },
      { mode: 'update', file, root, ticketId: posted.id, rev: posted.rev, actor: alice, title: 'from second writer', note: 'second note' },
    ]);
    const winners = results.filter(result => result.ok);
    const losers = results.filter(result => !result.ok);
    assert.equal(winners.length, 1, `exactly one update succeeds: ${JSON.stringify(results)}`);
    assert.equal(losers.length, 1);
    assert.equal(losers[0].code, 'TICKET_CHANGED', `stale update is rejected: ${JSON.stringify(losers[0])}`);
    const ticket = store.get(root, posted.id);
    assert.equal(ticket.rev, posted.rev + 1, 'the winning update advanced the revision once');
    assert.equal(ticket.title, winners[0].ticket.title, 'the stored title belongs to the winner only');
    assert.equal(ticket.events.filter(event => event.type === 'updated').length, 1, 'only one update event was recorded');
    assert.equal(ticket.events.at(-1).text, winnerNote(results, winners[0]), 'the losing note never reached the file');
    assert.equal(existsSync(lock), false);
  }
});

function winnerNote(results, winner) {
  return results.indexOf(winner) === 0 ? 'first note' : 'second note';
}

test('an expired lock left by a dead process is broken and the next write succeeds', () => {
  const { file, root, lock } = workspace();
  const store = createBoardStore({ file });
  const posted = store.post(root, { title: 'before the crash', ask: 'keep me' }, alice);
  const old = new Date(Date.now() - 120000);
  const leftover = JSON.stringify({ pid: 999999, at: old.toISOString(), token: 'dead-owner' });
  writeFileSync(lock, leftover, 'utf8');
  utimesSync(lock, old, old);
  assert.ok(Date.now() - statSync(lock).mtimeMs > 30000, 'the lock is older than the default expiry');
  let observed;
  const inspecting = createBoardStore({ file, clock: () => {
    observed = JSON.parse(readFileSync(lock, 'utf8'));
    return new Date().toISOString();
  } });
  const next = inspecting.post(root, { title: 'after the crash', ask: 'still works' }, bob);
  assert.equal(next.id, 'T2');
  assert.notEqual(observed.token, 'dead-owner', 'the dead lock was replaced by a fresh lock');
  assert.equal(observed.pid, process.pid, 'the fresh lock names its owning process');
  assert.equal(typeof observed.at, 'string');
  assert.equal(typeof observed.token, 'string');
  assert.ok(observed.token.length > 0);
  assert.equal(existsSync(lock), false, 'the fresh lock is gone after the write');
  const tickets = store.list(root).tickets;
  assert.deepEqual(tickets.map(ticket => ticket.id).sort(), [posted.id, next.id].sort());
});

test('a live lock held by someone else makes the write fail clearly without touching the file or the lock', () => {
  const { file, root, lock } = workspace();
  const store = createBoardStore({ file });
  store.post(root, { title: 'kept intact', ask: 'do not change' }, alice);
  const before = readFileSync(file, 'utf8');
  const live = JSON.stringify({ pid: 424242, at: new Date().toISOString(), token: 'live-owner' });
  writeFileSync(lock, live, 'utf8');
  const contender = createBoardStore({ file, lock: { staleMs: 30000, retryMs: 180, pollMs: 15 } });
  const started = Date.now();
  assert.throws(() => contender.post(root, { title: 'should not land', ask: 'blocked' }, bob), error => {
    assert.equal(error.code, 'BOARD_LOCKED');
    assert.match(error.message, /lock/iu);
    assert.ok(error.message.includes(file), 'the error names the board file');
    return true;
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 120, `the writer retried before giving up (waited ${elapsed}ms)`);
  assert.ok(elapsed < 5000, `the writer gave up promptly (waited ${elapsed}ms)`);
  assert.equal(readFileSync(file, 'utf8'), before, 'the board file is unchanged');
  assert.equal(readFileSync(lock, 'utf8'), live, 'the live lock was not broken or removed');
  unlinkSync(lock);
  const posted = contender.post(root, { title: 'lands once the lock is free', ask: 'now allowed' }, bob);
  assert.equal(posted.id, 'T2');
  assert.equal(existsSync(lock), false);
});

test('the lock is released after a failed mutation, a failed write, and an unreadable board', () => {
  const { file, root, lock } = workspace();
  const store = createBoardStore({ file });
  const posted = store.post(root, { title: 'baseline', ask: 'stay' }, alice);
  const before = readFileSync(file, 'utf8');
  assert.throws(() => store.claim(root, 'T404', bob, { rev: 1 }), error => error.code === 'TICKET_NOT_FOUND');
  assert.equal(existsSync(lock), false, 'a rejected mutation releases the lock');
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.throws(() => store.update(root, posted.id, alice, { rev: 99, note: 'stale' }), error => error.code === 'TICKET_CHANGED');
  assert.equal(existsSync(lock), false, 'a stale-revision rejection releases the lock');
  const brokenClock = createBoardStore({ file, clock: () => { throw new Error('clock exploded'); } });
  assert.throws(() => brokenClock.post(root, { title: 'never written', ask: 'boom' }, bob), /clock exploded/u);
  assert.equal(existsSync(lock), false, 'a failure after the board was modified still releases the lock');
  assert.equal(readFileSync(file, 'utf8'), before, 'the failed write left the file intact');
  const replacing = workspace();
  const seeded = createBoardStore({ file: replacing.file });
  seeded.post(replacing.root, { title: 'seed', ask: 'seed' }, alice);
  let swapped = false;
  const blockedWrite = createBoardStore({ file: replacing.file, clock: () => {
    if (!swapped) {
      swapped = true;
      unlinkSync(replacing.file);
      mkdirSync(replacing.file);
    }
    return new Date().toISOString();
  } });
  assert.throws(() => blockedWrite.post(replacing.root, { title: 'cannot replace a directory', ask: 'fails' }, bob));
  assert.equal(existsSync(replacing.lock), false, 'a failed atomic replace releases the lock');
  const badFile = join(workspace().folder, 'unreadable.json');
  writeFileSync(badFile, '{ not json', 'utf8');
  const onBadBoard = createBoardStore({ file: badFile });
  assert.throws(() => onBadBoard.post(root, { title: 'x', ask: 'y' }, bob), error => error.code === 'BOARD_UNREADABLE');
  assert.equal(existsSync(badFile + '.lock'), false, 'an unreadable board releases its lock');
  assert.equal(readFileSync(badFile, 'utf8'), '{ not json');
});

test('releasing a held lock leaves a lock file that now belongs to another owner', () => {
  const { file, root, lock } = workspace();
  let replaced = false;
  const store = createBoardStore({ file, clock: () => {
    if (!replaced) {
      replaced = true;
      writeFileSync(lock, JSON.stringify({ pid: process.pid + 1, at: new Date().toISOString(), token: 'usurper' }), 'utf8');
    }
    return new Date().toISOString();
  } });
  const posted = store.post(root, { title: 'mine', ask: 'finish' }, alice);
  assert.equal(posted.id, 'T1');
  assert.equal(existsSync(lock), true, 'the lock that replaced ours survives our release');
  assert.equal(JSON.parse(readFileSync(lock, 'utf8')).token, 'usurper');
  unlinkSync(lock);
});
