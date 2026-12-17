import test from 'node:test';
import assert from 'node:assert/strict';
import { canRecover } from '../lib/sleep/recovery.mjs';
import { blankTask } from '../lib/tasks/task-state.mjs';

// A restart may retry an unfinished turn, never reset the budget or approve a new task (2.9.1).
const running = (from, rounds) => ({ on: true, phase: 'running', run: { taskVersion: 1, startRound: from, roundBudget: rounds } });
const confirmed = (extra = {}) => ({ ...blankTask(), status: 'confirmed', versions: [{ seq: 1, v: 1, items: [] }], ...extra });

test('outside deep sleep the host keeps its own policy', () => {
  assert.equal(canRecover({ on: false }, undefined), true);
  assert.equal(canRecover(undefined, undefined), true);
});

test('a run with budget left recovers a confirmed, untouched task', () => {
  assert.equal(canRecover(running(0, 3), confirmed({ rounds: 1 })), true);
});

test('a held or stopped task is never resumed by a restart', () => {
  assert.equal(canRecover(running(0, 3), confirmed({ hold: { reason: 'user asked' } })), false);
  assert.equal(canRecover(running(0, 3), confirmed({ paused: true })), false);
});

test('a task that is not confirmed, or belongs to another version, is not resumed', () => {
  assert.equal(canRecover(running(0, 3), blankTask()), false, 'no confirmed card');
  assert.equal(canRecover({ ...running(0, 3), run: { ...running(0, 3).run, taskVersion: 2 } }, confirmed()), false, 'the run belongs to an older task version');
});

test('a run that already finished or spent its budget is not resumed', () => {
  assert.equal(canRecover({ ...running(0, 3), phase: 'done' }, confirmed()), false);
  assert.equal(canRecover(running(0, 3), confirmed({ rounds: 3 })), false);
});
