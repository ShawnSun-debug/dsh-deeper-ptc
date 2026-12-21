// The virtual DSH's state file as the panel and the tool read it: where it is, what it says, and the
// correction when the recorded process is gone.
// Split from lib/virtual-dsh.mjs, which still exports readStatus and stateFile.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alive, dshHome } from './preview.mjs';
import { sameProcess } from './virtual-identity.mjs';

export const LIVE = ['preparing', 'installing', 'adding package', 'starting', 'running', 'restarting'];
export const stateFile = (home = dshHome()) => join(home, 'storages', 'deeper-ptc-virtual-dsh.json');

export function readState(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return undefined; }
}

export const addedFile = root => join(root, 'added.json');
export const readAdded = root => { try { return JSON.parse(readFileSync(addedFile(root), 'utf8')); } catch { return []; } };

// A start-time lookup starts a helper process on Windows and macOS; the panel polls this file every
// two seconds, so a verified token is reused while the pid stays alive.
const VERIFY_TTL_MS = 30_000;
const verified = new Map();

function runningWith(pid, token) {
  if (!alive(pid)) return false;
  if (typeof token !== 'string' || token === '') return true;
  const key = `${pid}\n${token}`;
  const now = Date.now();
  const cached = verified.get(key);
  if (cached !== undefined && now - cached.at < VERIFY_TTL_MS) return cached.ok;
  const ok = sameProcess(pid, token);
  if (verified.size >= 64) verified.clear();
  verified.set(key, { at: now, ok });
  return ok;
}

/** What the panel and the tool see: the state file, corrected when its process is gone. */
export function readStatus(file = stateFile()) {
  const state = readState(file);
  if (state === undefined) return { state: 'stopped' };
  const live = LIVE.includes(state.state);
  const running = live && runningWith(state.pid, state.pidStart);
  if (live && !running) return { state: state.error ? 'failed' : 'stopped', error: state.error ?? null };
  const root = live && state.root && existsSync(state.root) ? state.root : null;
  return { state: state.state ?? 'stopped', url: live ? state.url ?? null : null, error: state.error ?? null,
    package: state.package ?? null, root, added: root ? readAdded(root) : [] };
}
