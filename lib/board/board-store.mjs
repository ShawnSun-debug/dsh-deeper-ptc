// Workspace-scoped shared board tickets, stored under $DSH_HOME/storages.
//
// PROJECT-CARDS.md holds the project's long-lived cards; a ticket is work a conversation publishes for
// another conversation in the same workspace. The board file is keyed by the workspace root so every
// conversation there reads the same tickets, and every change checks the ticket revision it was given.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { atomicWrite } from '../core/files.mjs';

export const BOARD_STORAGE_FILE = 'deeper-ptc-shared-board.json';
export const BOARD_STATUSES = Object.freeze(['open', 'claimed', 'done']);
export const BOARD_LIMITS = Object.freeze({ title: 160, background: 6000, ask: 6000, acceptance: 4000, note: 2000, ticketsPerWorkspace: 1000, ticketsPerPage: 100 });
const LOCK_DEFAULTS = Object.freeze({ staleMs: 30000, retryMs: 2000, pollMs: 20 });
const pause = ms => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

function dshHome(env = process.env) {
  return typeof env.DSH_HOME === 'string' && env.DSH_HOME !== '' ? env.DSH_HOME : join(homedir(), '.dsh');
}

export function boardWorkspaceKey(root) {
  const full = resolve(root);
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

function boardError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function textField(value, field, max, required) {
  if (value === undefined || value === null) {
    if (required) throw boardError('TICKET_INVALID', `${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw boardError('TICKET_INVALID', `${field} must be a string`);
  const text = value.trim();
  if (text === '') {
    if (required) throw boardError('TICKET_INVALID', `${field} cannot be empty`);
    return '';
  }
  if (text.length > max) throw boardError('TICKET_INVALID', `${field} is longer than ${max} characters`);
  return text;
}

function onlyText(value, field, max) {
  const text = textField(value, field, max, false);
  return text === undefined ? undefined : text;
}

function cleanActor(actor) {
  const sessionId = typeof actor?.sessionId === 'string' ? actor.sessionId.trim() : '';
  if (sessionId === '') throw boardError('TICKET_INVALID', 'An active conversation is required');
  const title = typeof actor?.title === 'string' ? actor.title.trim().slice(0, 160) : '';
  return { sessionId, title };
}

const actorLabel = actor => actor?.title || actor?.sessionId || 'another conversation';

function cleanRev(rev) {
  if (rev === undefined || rev === null) throw boardError('TICKET_INVALID', 'rev is required: pass the current ticket rev from board get or list');
  if (!Number.isInteger(rev) || rev < 1) throw boardError('TICKET_INVALID', 'rev must be a positive integer from board get or list');
  return rev;
}

function withoutEvents(ticket) {
  const { events: _events, ...summary } = ticket;
  return summary;
}

function checkRevision(ticket, rev) {
  const wanted = cleanRev(rev);
  if (wanted !== ticket.rev) {
    throw boardError('TICKET_CHANGED', `Ticket ${ticket.id} changed (you have rev ${wanted}, current rev ${ticket.rev}). Read it again before changing it.`);
  }
}

function requiredRev(rev) {
  const wanted = cleanRev(rev);
  if (wanted === undefined) throw boardError('TICKET_INVALID', 'rev is required: pass the current rev from board get or list');
  return wanted;
}


function detachLockFile(lockPath) {
  const quarantine = `${lockPath}.${process.pid}-${randomUUID()}.detached`;
  try { renameSync(lockPath, quarantine); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let content = null;
  try { content = readFileSync(quarantine, 'utf8'); } catch { /* an unreadable lock is still detached */ }
  return { quarantine, content };
}

function discardDetached(detached) {
  try { unlinkSync(detached.quarantine); } catch { /* already gone */ }
}

// Put back a lock we detached by mistake because another process replaced it between our check and the rename.
function restoreDetached(lockPath, detached) {
  try {
    if (detached.content !== null) writeFileSync(lockPath, detached.content, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    discardDetached(detached);
  }
}

function breakStaleLock(lockPath) {
  let observed;
  try { observed = readFileSync(lockPath, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const detached = detachLockFile(lockPath);
  if (detached === null) return;
  if (detached.content === observed) { discardDetached(detached); return; }
  restoreDetached(lockPath, detached);
}

// A lock holder still exists while its pid answers: kill(pid, 0) succeeds or is refused only for
// permissions (EPERM). ESRCH (no such process) means the holder is gone.
function holderAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function readLockHolder(lockPath) {
  try { return JSON.parse(readFileSync(lockPath, 'utf8')); } catch { return undefined; }
}

function acquireBoardLock(boardFile, options) {
  const lockPath = `${boardFile}.lock`;
  mkdirSync(dirname(lockPath), { recursive: true });
  const token = randomUUID();
  const deadline = Date.now() + options.retryMs;
  for (;;) {
    const body = JSON.stringify({ pid: process.pid, at: new Date().toISOString(), token });
    try {
      writeFileSync(lockPath, body, { encoding: 'utf8', flag: 'wx' });
      return { lockPath, token };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const now = Date.now();
    let held;
    try { held = statSync(lockPath); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (now - held.mtimeMs > options.staleMs) {
      // An old lock is only stale when its holder is gone: a slow, sleeping or suspended process
      // still owns it, and breaking it would let two writers in at once.
      const holder = readLockHolder(lockPath);
      const pid = Number.isInteger(holder?.pid) && holder.pid > 0 ? holder.pid : undefined;
      if (pid === undefined || !holderAlive(pid)) { breakStaleLock(lockPath); continue; }
    }
    if (now >= deadline) {
      const holder = readLockHolder(lockPath);
      const who = Number.isInteger(holder?.pid) ? ` by process ${holder.pid}` : '';
      const error = boardError('BOARD_LOCKED', `The shared board file is locked${who}: ${lockPath}. Another process is still writing it; try again shortly.`);
      error.lockFile = lockPath;
      throw error;
    }
    pause(Math.min(options.pollMs, Math.max(1, deadline - now)));
  }
}

function releaseBoardLock(handle) {
  let current;
  try { current = readFileSync(handle.lockPath, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  let owner;
  try { owner = JSON.parse(current); } catch { return; }
  if (owner?.token !== handle.token) return;
  const detached = detachLockFile(handle.lockPath);
  if (detached === null) return;
  let moved;
  try { moved = detached.content === null ? null : JSON.parse(detached.content); } catch { moved = null; }
  if (moved?.token !== handle.token) { restoreDetached(handle.lockPath, detached); return; }
  discardDetached(detached);
}

export function createBoardStore({ file = join(dshHome(), 'storages', BOARD_STORAGE_FILE), clock = () => new Date().toISOString(), lock: lockOptions = {} } = {}) {
  const lockSettings = { ...LOCK_DEFAULTS, ...lockOptions };
  function readAll() {
    let raw;
    try { raw = readFileSync(file, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return { v: 1, boards: {} };
      throw error;
    }
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch { throw boardError('BOARD_UNREADABLE', `The shared board file is not valid JSON: ${file}`); }
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !parsed.boards || typeof parsed.boards !== 'object' || Array.isArray(parsed.boards)) {
      throw boardError('BOARD_UNREADABLE', `The shared board file has an unsupported shape: ${file}`);
    }
    return parsed;
  }

  function writeAll(all) {
    atomicWrite(file, JSON.stringify(all, null, 1) + '\n');
  }

  function readBoard(root) {
    const board = readAll().boards[boardWorkspaceKey(root)];
    return board ?? { root: resolve(root), next: 1, tickets: [] };
  }

  function mutate(root, change) {
    const lock = acquireBoardLock(file, lockSettings);
    try {
      const all = readAll();
      const key = boardWorkspaceKey(root);
      const board = all.boards[key] ?? { root: resolve(root), next: 1, tickets: [] };
      if (!Array.isArray(board.tickets)) board.tickets = [];
      if (!Number.isInteger(board.next) || board.next < 1) board.next = 1;
      board.root = typeof board.root === 'string' ? board.root : resolve(root);
      const result = change(board);
      all.v = 1;
      all.boards[key] = board;
      writeAll(all);
      return result;
    } finally {
      releaseBoardLock(lock);
    }
  }

  function ticketIn(board, rawId) {
    const id = typeof rawId === 'string' ? rawId.trim().toUpperCase() : '';
    const ticket = id === '' ? undefined : board.tickets.find(item => item.id === id);
    if (ticket === undefined) {
      throw boardError('TICKET_NOT_FOUND', id === '' ? 'A ticket id is required' : `No ticket ${id}. Call board list to see the tickets.`);
    }
    return ticket;
  }

  function record(ticket, type, actor, text, at) {
    const event = { at, type, by: actor };
    if (typeof text === 'string' && text !== '') event.text = text;
    ticket.events.push(event);
    ticket.updatedAt = at;
    ticket.rev += 1;
  }

  function involved(ticket, actor) {
    return ticket.author.sessionId === actor.sessionId || ticket.assignee?.sessionId === actor.sessionId;
  }

  function countsOf(tickets) {
    const counts = { all: tickets.length, open: 0, claimed: 0, done: 0 };
    for (const ticket of tickets) if (ticket.status in counts) counts[ticket.status] += 1;
    return counts;
  }

  return {
    file,
    list(root, { status = 'all', summary = false, limit, offset = 0 } = {}) {
      if (status !== 'all' && !BOARD_STATUSES.includes(status)) {
        throw boardError('TICKET_INVALID', `status must be one of: all, ${BOARD_STATUSES.join(', ')}`);
      }
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > BOARD_LIMITS.ticketsPerPage)) {
        throw boardError('TICKET_INVALID', `limit must be an integer from 1 to ${BOARD_LIMITS.ticketsPerPage} (got ${JSON.stringify(limit)})`);
      }
      if (!Number.isInteger(offset) || offset < 0) {
        throw boardError('TICKET_INVALID', `offset must be an integer of 0 or more (got ${JSON.stringify(offset)})`);
      }
      const board = readBoard(root);
      const sorted = [...board.tickets].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id));
      const selected = status === 'all' ? sorted : sorted.filter(ticket => ticket.status === status);
      const page = limit === undefined ? selected.slice(offset) : selected.slice(offset, offset + limit);
      return {
        workspace: board.root,
        counts: countsOf(board.tickets),
        total: selected.length,
        limit: limit ?? null,
        offset,
        hasMore: offset + page.length < selected.length,
        tickets: summary ? page.map(withoutEvents) : page,
      };
    },

    get(root, rawId) {
      return ticketIn(readBoard(root), rawId);
    },

    post(root, input = {}, actorInput) {
      const actor = cleanActor(actorInput);
      const title = textField(input.title, 'title', BOARD_LIMITS.title, true);
      const ask = textField(input.ask, 'ask', BOARD_LIMITS.ask, true);
      const background = textField(input.background, 'background', BOARD_LIMITS.background, false) ?? '';
      const acceptance = textField(input.acceptance, 'acceptance', BOARD_LIMITS.acceptance, false) ?? '';
      return mutate(root, board => {
        if (board.tickets.length >= BOARD_LIMITS.ticketsPerWorkspace) {
          throw boardError('TICKET_LIMIT', `This workspace already has ${BOARD_LIMITS.ticketsPerWorkspace} tickets. Delete some done tickets before posting another.`);
        }
        const at = clock();
        const ticket = { id: `T${board.next}`, title, background, ask, acceptance, status: 'open', rev: 0, author: actor, assignee: null,
          createdAt: at, updatedAt: at, events: [] };
        board.next += 1;
        record(ticket, 'created', actor, '', at);
        board.tickets.push(ticket);
        return ticket;
      });
    },

    claim(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, input.rev);
        if (ticket.status === 'claimed') {
          throw boardError('TICKET_STATE', ticket.assignee?.sessionId === actor.sessionId
            ? `Ticket ${ticket.id} is already claimed by this conversation.`
            : `Ticket ${ticket.id} is already claimed by ${actorLabel(ticket.assignee)}.`);
        }
        if (ticket.status !== 'open') throw boardError('TICKET_STATE', `Ticket ${ticket.id} is done; reopen it before claiming.`);
        const note = onlyText(input.note, 'note', BOARD_LIMITS.note) ?? '';
        ticket.status = 'claimed';
        ticket.assignee = actor;
        record(ticket, 'claimed', actor, note, clock());
        return ticket;
      });
    },

    update(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, input.rev);
        if (!involved(ticket, actor)) throw boardError('TICKET_FORBIDDEN', `Only the author or the assignee can update ${ticket.id}.`);
        if (ticket.status === 'done') throw boardError('TICKET_STATE', `Ticket ${ticket.id} is done; reopen it before updating.`);
        const title = input.title === undefined ? undefined : textField(input.title, 'title', BOARD_LIMITS.title, true);
        const background = input.background === undefined ? undefined : textField(input.background, 'background', BOARD_LIMITS.background, false);
        const ask = input.ask === undefined ? undefined : textField(input.ask, 'ask', BOARD_LIMITS.ask, true);
        const acceptance = input.acceptance === undefined ? undefined : textField(input.acceptance, 'acceptance', BOARD_LIMITS.acceptance, false);
        const note = input.note === undefined ? undefined : textField(input.note, 'note', BOARD_LIMITS.note, false);
        if ([title, background, ask, acceptance, note].every(value => value === undefined)) {
          throw boardError('TICKET_INVALID', 'update needs at least one of title, background, ask, acceptance or note');
        }
        if (title !== undefined) ticket.title = title;
        if (background !== undefined) ticket.background = background;
        if (ask !== undefined) ticket.ask = ask;
        if (acceptance !== undefined) ticket.acceptance = acceptance;
        record(ticket, 'updated', actor, note ?? '', clock());
        return ticket;
      });
    },

    release(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, input.rev);
        if (ticket.status !== 'claimed' || ticket.assignee?.sessionId !== actor.sessionId) {
          throw boardError('TICKET_STATE', `Only the conversation that claimed ${ticket.id} can release it.`);
        }
        const note = onlyText(input.note, 'note', BOARD_LIMITS.note) ?? '';
        ticket.status = 'open';
        ticket.assignee = null;
        record(ticket, 'released', actor, note, clock());
        return ticket;
      });
    },

    complete(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, input.rev);
        if (ticket.status === 'done') throw boardError('TICKET_STATE', `Ticket ${ticket.id} is already done.`);
        if (ticket.status === 'claimed') {
          if (ticket.assignee?.sessionId !== actor.sessionId) throw boardError('TICKET_FORBIDDEN', `Only ${actorLabel(ticket.assignee)} can complete ${ticket.id}.`);
        } else if (ticket.author.sessionId !== actor.sessionId) {
          throw boardError('TICKET_FORBIDDEN', `Claim ${ticket.id} before completing it.`);
        }
        const note = onlyText(input.note, 'note', BOARD_LIMITS.note) ?? '';
        ticket.status = 'done';
        record(ticket, 'completed', actor, note, clock());
        return ticket;
      });
    },

    reopen(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, input.rev);
        if (ticket.status !== 'done') throw boardError('TICKET_STATE', `Ticket ${ticket.id} is not done.`);
        if (ticket.author.sessionId !== actor.sessionId && ticket.assignee?.sessionId !== actor.sessionId) {
          throw boardError('TICKET_FORBIDDEN', `Only the author or the assignee can reopen ${ticket.id}.`);
        }
        const note = onlyText(input.note, 'note', BOARD_LIMITS.note) ?? '';
        ticket.status = 'open';
        ticket.assignee = null;
        record(ticket, 'reopened', actor, note, clock());
        return ticket;
      });
    },

    delete(root, rawId, actorInput, input = {}) {
      const actor = cleanActor(actorInput);
      return mutate(root, board => {
        const ticket = ticketIn(board, rawId);
        checkRevision(ticket, requiredRev(input.rev));
        if (!involved(ticket, actor)) throw boardError('TICKET_FORBIDDEN', `Only the author or the assignee can delete ${ticket.id}.`);
        if (ticket.status !== 'done') throw boardError('TICKET_STATE', `Ticket ${ticket.id} is ${ticket.status}; only done tickets can be deleted.`);
        board.tickets.splice(board.tickets.indexOf(ticket), 1);
        return ticket;
      });
    },
  };
}
