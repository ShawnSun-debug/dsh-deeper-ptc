// Workspace-scoped shared board tickets, stored under $DSH_HOME/storages.
//
// PROJECT-CARDS.md holds the project's long-lived cards; a ticket is work a conversation publishes for
// another conversation in the same workspace. The board file is keyed by the workspace root so every
// conversation there reads the same tickets, and every change checks the ticket revision it was given.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { atomicWrite } from '../core/files.mjs';
import { updateFile } from '../core/file-updates.mjs';

export const BOARD_STORAGE_FILE = 'deeper-ptc-shared-board.json';
export const BOARD_STATUSES = Object.freeze(['open', 'claimed', 'done']);
export const BOARD_LIMITS = Object.freeze({ title: 160, background: 6000, ask: 6000, acceptance: 4000, note: 2000, ticketsPerWorkspace: 1000 });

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
function safeActor(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.sessionId !== 'string') return undefined;
  const sessionId = value.sessionId.trim();
  if (sessionId === '') return undefined;
  return { sessionId, title: typeof value.title === 'string' ? value.title.trim().slice(0, 160) : '' };
}

// Tickets come back from a file people can edit by hand: a partial or legacy row is repaired or
// dropped on read, so one bad entry never makes the whole board unreadable.
function normalizeTicket(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  if (typeof raw.id !== 'string' || raw.id === '' || !BOARD_STATUSES.includes(raw.status)) return undefined;
  const author = safeActor(raw.author);
  if (author === undefined) return undefined;
  const claimedBy = safeActor(raw.assignee);
  const status = raw.status === 'claimed' && claimedBy === undefined ? 'open' : raw.status;
  const events = Array.isArray(raw.events) ? raw.events.flatMap(event => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return [];
    return [{ at: typeof event.at === 'string' ? event.at : '', type: typeof event.type === 'string' && event.type !== '' ? event.type : 'updated',
      by: safeActor(event.by) ?? author, ...(typeof event.text === 'string' && event.text !== '' ? { text: event.text } : {}) }];
  }) : [];
  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '',
    background: typeof raw.background === 'string' ? raw.background : '',
    ask: typeof raw.ask === 'string' ? raw.ask : '',
    acceptance: typeof raw.acceptance === 'string' ? raw.acceptance : '',
    status,
    rev: Number.isInteger(raw.rev) && raw.rev >= 1 ? raw.rev : 1,
    author,
    assignee: status === 'open' ? null : claimedBy ?? null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    events,
  };
}

function normalizeBoard(raw, root) {
  const board = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const seen = new Set();
  const tickets = [];
  for (const row of Array.isArray(board.tickets) ? board.tickets : []) {
    const ticket = normalizeTicket(row);
    if (ticket === undefined || seen.has(ticket.id)) continue;
    seen.add(ticket.id);
    tickets.push(ticket);
  }
  let highest = 0;
  for (const ticket of tickets) {
    const match = /^T(\d+)$/u.exec(ticket.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  const next = Math.max(Number.isInteger(board.next) && board.next >= 1 ? board.next : 1, highest + 1);
  return { root: typeof board.root === 'string' ? board.root : resolve(root), next, tickets };
}

function cleanRev(rev) {
  if (rev === undefined || rev === null) return undefined;
  if (!Number.isInteger(rev) || rev < 1) throw boardError('TICKET_INVALID', 'rev must be a positive integer from board get or list');
  return rev;
}

function checkRevision(ticket, rev) {
  const wanted = cleanRev(rev);
  if (wanted !== undefined && wanted !== ticket.rev) {
    throw boardError('TICKET_CHANGED', `Ticket ${ticket.id} changed (you have rev ${wanted}, current rev ${ticket.rev}). Read it again before changing it.`);
  }
}

export function createBoardStore({ file = join(dshHome(), 'storages', BOARD_STORAGE_FILE), clock = () => new Date().toISOString() } = {}) {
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
    return normalizeBoard(board, root);
  }

  // The read-edit-write runs inside the file lock (lib/core/file-lock.mjs), so two hosts sharing one
  // DSH_HOME cannot drop each other's tickets; the file is re-read while the lock is held.
  function mutate(root, change) {
    return updateFile(file, () => {
      const all = readAll();
      const key = boardWorkspaceKey(root);
      const board = normalizeBoard(all.boards[key], root);
      const result = change(board);
      all.v = 1;
      all.boards[key] = board;
      writeAll(all);
      return result;
    });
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
    list(root, { status = 'all' } = {}) {
      if (status !== 'all' && !BOARD_STATUSES.includes(status)) {
        throw boardError('TICKET_INVALID', `status must be one of: all, ${BOARD_STATUSES.join(', ')}`);
      }
      const board = readBoard(root);
      const tickets = [...board.tickets].sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)) || right.id.localeCompare(left.id));
      return { workspace: board.root, counts: countsOf(board.tickets), tickets: status === 'all' ? tickets : tickets.filter(ticket => ticket.status === status) };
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
          throw boardError('TICKET_LIMIT', `This workspace already has ${BOARD_LIMITS.ticketsPerWorkspace} tickets. Close some before posting another.`);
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
  };
}
