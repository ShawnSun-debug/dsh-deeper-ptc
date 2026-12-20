// Child process for the board lock tests: runs real store operations in a separate Node process.
import { createBoardStore } from '../../lib/board/board-store.mjs';

const payload = JSON.parse(process.argv[2]);
const pause = ms => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

function waitUntil(startAt) {
  for (;;) {
    const remaining = startAt - Date.now();
    if (remaining <= 0) return;
    pause(Math.min(remaining, 25));
  }
}

function reply(value) {
  process.stdout.write(JSON.stringify(value) + '\n');
}

try {
  const store = createBoardStore({ file: payload.file, ...(payload.lock ? { lock: payload.lock } : {}) });
  waitUntil(payload.startAt ?? 0);
  if (payload.mode === 'hold') {
    reply({ ok: true, pid: process.pid });
    setInterval(() => {}, 1000);
  } else if (payload.mode === 'post') {
    const ids = [];
    for (let index = 0; index < payload.count; index++) {
      const ticket = store.post(payload.root, { title: `${payload.prefix} ${index}`, ask: 'hold the lock' }, payload.actor);
      ids.push(ticket.id);
    }
    reply({ ok: true, pid: process.pid, ids });
  } else if (payload.mode === 'claim') {
    try {
      const ticket = store.claim(payload.root, payload.ticketId, payload.actor, { rev: payload.rev });
      reply({ ok: true, pid: process.pid, ticket: { id: ticket.id, rev: ticket.rev, status: ticket.status, assignee: ticket.assignee } });
    } catch (error) {
      reply({ ok: false, pid: process.pid, code: error.code, message: error.message });
    }
  } else if (payload.mode === 'update') {
    try {
      const ticket = store.update(payload.root, payload.ticketId, payload.actor, { rev: payload.rev, title: payload.title, note: payload.note });
      reply({ ok: true, pid: process.pid, ticket: { id: ticket.id, rev: ticket.rev, title: ticket.title } });
    } catch (error) {
      reply({ ok: false, pid: process.pid, code: error.code, message: error.message });
    }
  } else {
    reply({ ok: false, pid: process.pid, code: 'WORKER_MODE', message: `unknown mode ${payload.mode}` });
  }
} catch (error) {
  reply({ ok: false, pid: process.pid, code: error?.code ?? 'WORKER_ERROR', message: String(error?.stack ?? error) });
}
