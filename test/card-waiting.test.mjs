import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire, registerHooks } from 'node:module';
import { archivedReason, isWaiting, owned, waiting } from '../lib/interaction/ledger-state.mjs';
import { waitsFor as ledgerWaitsFor } from '../lib/interaction/bodies.mjs';
import { createCardWaiting } from '../src/client/card-waiting.js';

const require = createRequire(import.meta.url);
const localPackage = require('../scripts/local-package.cjs');
registerHooks({ resolve(specifier, context, next) { return next(localPackage(specifier) ?? specifier, context); } });
const { cardsView } = await import('../tui/lib/views.js');

const card = (id, rev, extra = {}) => ({ id, rev, turn: 2, anchor: rev, posted: rev, kind: 'question', title: id, phase: 'open', ...extra });

function compare(state, label) {
  const web = createCardWaiting();
  const latest = new Map(state.versions.map(version => [version.id, version]));
  const ledgerWaiting = waiting(state).map(version => version.id);
  const tui = cardsView(state);
  assert.deepEqual(tui.waiting.map(row => row.id), ledgerWaiting, `${label}: TUI waiting matches ledger`);
  for (const version of state.versions) {
    assert.equal(web.waitsFor(version), ledgerWaitsFor(version), `${label}: waitsFor ${version.id}@${version.rev}`);
    assert.equal(web.isWaiting(version), isWaiting(version), `${label}: isWaiting ${version.id}@${version.rev}`);
    assert.equal(web.owned(state, version), owned(state, version), `${label}: owned ${version.id}@${version.rev}`);
    assert.equal(web.archivedReason(state, version, latest), archivedReason(state, version), `${label}: archivedReason ${version.id}@${version.rev}`);
  }
  for (const row of tui.all) {
    const version = latest.get(row.id);
    assert.equal(row.waits, isWaiting(version) && owned(state, version), `${label}: TUI waits ${row.id}`);
  }
  assert.equal(web.archivedReason(state, undefined, latest), archivedReason(state, undefined), `${label}: unknown version`);
  return ledgerWaiting;
}

test('ledger, web and TUI agree on waiting cards at every boundary', () => {
  const state = { turn: 2, versions: [
    card('display-actions', 1, { kind: 'card', actions: [{ id: 'go', label: 'Go' }] }),
    card('display-plain', 2, { kind: 'card' }),
    card('question', 3, { kind: 'question' }),
    card('stopping', 4, { kind: 'card', phase: 'stopping' }),
    card('answered', 5, { kind: 'question', phase: 'answered', result: { answers: {} } }),
    card('dismissed', 6, { kind: 'question', phase: 'dismissed' }),
    card('unanswered', 7, { kind: 'question', phase: 'unanswered' }),
    card('settled-open', 8, { kind: 'question', phase: 'open', result: { answers: {} } }),
  ] };
  const ids = compare(state, 'waiting sweep');
  assert.deepEqual(ids, ['display-actions', 'question', 'stopping']);
});

test('ledger, web and TUI agree on archived reasons, superseded and earlier-turn cards', () => {
  const state = { turn: 5, versions: [
    card('earlier', 1, { kind: 'card', turn: 1 }),
    card('still-waits', 2, { kind: 'question', turn: 1 }),
    card('settled-now', 3, { kind: 'question', turn: 5, phase: 'answered', result: {} }),
    card('settled-earlier', 4, { kind: 'question', turn: 1, phase: 'answered', result: {} }),
    card('dismissed', 5, { kind: 'question', turn: 5, phase: 'dismissed' }),
    card('unanswered', 6, { kind: 'question', turn: 5, phase: 'unanswered' }),
    card('stopping', 7, { kind: 'card', turn: 5, phase: 'stopping' }),
    card('superseded', 8, { kind: 'question', turn: 5 }),
    card('superseded', 9, { kind: 'question', turn: 5 }),
  ] };
  compare(state, 'reason sweep');
  const reason = (id, rev) => archivedReason(state, state.versions.find(version => version.id === id && version.rev === rev));
  assert.equal(reason('earlier', 1), 'earlier-turn');
  assert.equal(reason('still-waits', 2), undefined);
  assert.equal(reason('settled-now', 3), 'settled');
  assert.equal(reason('settled-earlier', 4), 'earlier-turn');
  assert.equal(reason('dismissed', 5), 'dismissed');
  assert.equal(reason('unanswered', 6), 'unanswered');
  assert.equal(reason('stopping', 7), 'running');
  assert.equal(reason('superseded', 8), 'superseded');
  assert.deepEqual(waiting(state).map(version => version.id), ['still-waits', 'stopping', 'superseded']);
});

test('fork ownership agrees across ledger, web and TUI', () => {
  const state = { turn: 2, delegated: true, own: 5, versions: [
    card('inherited', 1, { kind: 'question', posted: 4 }),
    card('own', 2, { kind: 'question', posted: 5 }),
    card('own-later', 3, { kind: 'question', posted: 6 }),
  ] };
  assert.deepEqual(compare(state, 'fork'), ['own', 'own-later']);
  assert.deepEqual(compare({ ...state, own: undefined }, 'fork without cutoff'), ['inherited', 'own', 'own-later']);
});
