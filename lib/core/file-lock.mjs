// A cross-process lock around one read-modify-write of a file.
//
// The stores under $DSH_HOME/storages rewrite a whole JSON file (board, sounds, project bookkeeping).
// Two hosts sharing one DSH_HOME would otherwise read the same bytes and each write its own copy:
// the second write silently drops the first one's change. The lock file sits beside the target, is
// created exclusively (`wx`), and is removed by its owner; a lock older than `staleMs` is taken over,
// so a crashed writer cannot block the store for good.

import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const STALE_MS = 15_000;
const ATTEMPTS = 300;
const WAIT_MS = 10;

export const lockPathOf = path => `${path}.lock`;

/**
 * Run `work` while holding the lock of `path`; the lock is removed afterwards.
 * @param options - test seams: `attempts`, `waitMs`, `staleMs`, `now`, `wait`.
 * @returns whatever `work` resolves to; throws a `LOCK_TIMEOUT` error while another writer holds it.
 */
export async function withFileLock(path, work, { attempts = ATTEMPTS, waitMs = WAIT_MS, staleMs = STALE_MS, now = Date.now, wait = delay } = {}) {
  const lock = lockPathOf(path);
  const token = randomUUID();
  // The store's first write creates its folder; the lock must not fail on a folder that is not there yet.
  mkdirSync(dirname(path), { recursive: true });
  let handle;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { handle = openSync(lock, 'wx'); break; }
    catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      let age;
      try { age = now() - statSync(lock).mtimeMs; } catch { continue; }
      if (age > staleMs) { try { unlinkSync(lock); } catch { /* taken meanwhile */ } continue; }
      await wait(waitMs);
    }
  }
  if (handle === undefined) {
    const error = new Error(`another process is writing ${path}; remove ${lock} if no writer is left`);
    error.code = 'LOCK_TIMEOUT';
    throw error;
  }
  try { writeSync(handle, JSON.stringify({ pid: process.pid, token, at: now() })); }
  finally { try { closeSync(handle); } catch { /* already closed */ } }
  try { return await work(); }
  finally {
    try {
      const held = JSON.parse(readFileSync(lock, 'utf8'));
      if (held?.token === token) unlinkSync(lock);
    } catch { /* the lock is gone or was taken over as stale */ }
  }
}
