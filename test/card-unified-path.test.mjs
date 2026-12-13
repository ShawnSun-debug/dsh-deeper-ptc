// One posting path for every card.
//
// The chat cards of the task system, deep sleep, project cards, the virtual DSH approval and Deep
// Group all go through lib/cards/, so grouping, the DSH Go note and the wait semantics cannot drift
// between them. A module that reaches ledgerRuntime.store.post itself skips all three.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { postSessionCard } from '../lib/cards/card-session-post.mjs';

const lib = new URL('../lib/', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/u, '');

function modules(dir = lib, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) modules(path, found);
    else if (entry.name.endsWith('.mjs')) found.push(path);
  }
  return found;
}

test('no module posts a card behind the shared entry', () => {
  const bypassing = modules()
    .filter(path => /\.store\??\.post\(/u.test(readFileSync(path, 'utf8')))
    .map(path => relative(lib, path).replaceAll('\\', '/'))
    .filter(path => !path.startsWith('cards/'));
  assert.deepEqual(bypassing, [], 'these reach the ledger store directly instead of lib/cards');
});

test('a session card joins the chat node and takes a generated id', async () => {
  const posted = [];
  const runtime = {
    store: {
      read: () => ({ seq: 2, turn: 1, textSeq: -1, versions: [] }),
      post: async (session, id, body, options) => { posted.push({ id, body, options }); return { state: {}, version: { id } }; },
    },
  };
  const { version } = await postSessionCard({ id: 's' }, undefined, { kind: 'card', title: 'x' }, { runtime, rootCallId: 'call-1' });
  assert.equal(version.id, 'card-3');
  assert.equal(posted[0].id, 'card-3');
  assert.equal(posted[0].options.group, 'call-1', 'a display card keeps the caller node');
});

test('a session card says the ledger is not ready instead of failing on undefined', async () => {
  await assert.rejects(
    () => postSessionCard({ id: 's' }, undefined, { kind: 'card' }, { runtime: { store: undefined } }),
    /not ready yet/u,
  );
});
