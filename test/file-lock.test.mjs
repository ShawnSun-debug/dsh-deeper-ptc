// One read-modify-write of a file at a time, across processes: two hosts sharing one DSH_HOME must
// not drop each other's change (lib/core/file-lock.mjs, used by lib/core/file-updates.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lockPathOf, withFileLock } from '../lib/core/file-lock.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'dpt-lock-'));

test('a second writer waits for the lock and both run in order; the lock file is removed', async () => {
  const folder = dir();
  const file = join(folder, 'store.json');
  const order = [];
  try {
    const inside = Promise.withResolvers();
    let release;
    const first = withFileLock(file, async () => { inside.resolve(); await new Promise(done => { release = done; }); order.push('first'); });
    await inside.promise;
    const second = withFileLock(file, () => { order.push('second'); });
    await new Promise(done => setTimeout(done, 25));
    assert.deepEqual(order, [], 'the second writer waits while the lock is held');
    assert.equal(existsSync(lockPathOf(file)), true, 'the lock file exists while work runs');
    release();
    await Promise.all([first, second]);
    assert.deepEqual(order, ['first', 'second']);
    assert.equal(existsSync(lockPathOf(file)), false, 'the lock file is gone');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('a lock left by a crashed writer is taken over once it is old enough', async () => {
  const folder = dir();
  const file = join(folder, 'store.json');
  try {
    writeFileSync(lockPathOf(file), JSON.stringify({ pid: 999999, token: 'dead', at: 0 }));
    const old = new Date(Date.now() - 60_000);
    utimesSync(lockPathOf(file), old, old);
    assert.equal(await withFileLock(file, () => 'taken'), 'taken');
    assert.equal(existsSync(lockPathOf(file)), false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('a lock a live writer holds times out with a named error instead of hanging', async () => {
  const folder = dir();
  const file = join(folder, 'store.json');
  try {
    writeFileSync(lockPathOf(file), JSON.stringify({ pid: process.pid, token: 'live', at: Date.now() }));
    await assert.rejects(withFileLock(file, () => 'never', { attempts: 3, waitMs: 1 }), error => error.code === 'LOCK_TIMEOUT');
    assert.equal(readFileSync(lockPathOf(file), 'utf8').includes('live'), true, 'the other writer\'s lock is left alone');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
