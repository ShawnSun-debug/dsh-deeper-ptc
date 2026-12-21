import test from 'node:test';
import assert from 'node:assert/strict';
import { runningWork } from '../lib/sleep/sleep-work.mjs';

const sessionId = 'sess-1';
const ctxOf = ({ jobs = [], children = [], agents = {}, fail = false }) => ({
  get: name => name === 'jobs' ? { list: () => jobs }
    : name === 'subagents' ? (fail ? { listDescendants: async () => { throw new Error('unreadable'); } } : { listDescendants: async () => children })
      : name === 'agents' ? { get: id => agents[id] } : undefined,
});

test('runningWork names this conversation\'s running jobs, not other or finished ones', async () => {
  assert.deepEqual(await runningWork(ctxOf({ jobs: [{ id: 'j1', owner: sessionId, status: 'running' }] }), sessionId), ['background job j1']);
  assert.deepEqual(await runningWork(ctxOf({ jobs: [{ id: 'j1', owner: sessionId, status: 'stopping' }] }), sessionId), ['background job j1']);
  assert.deepEqual(await runningWork(ctxOf({ jobs: [{ id: 'j1', owner: sessionId, status: 'completed' }] }), sessionId), []);
  assert.deepEqual(await runningWork(ctxOf({ jobs: [{ id: 'j1', status: 'running' }] }), sessionId), [], 'unowned jobs are not this conversation\'s');
  assert.deepEqual(await runningWork(ctxOf({ jobs: [{ id: 'j1', owner: 'other', status: 'running' }] }), sessionId), []);
  assert.deepEqual(await runningWork(ctxOf({}), sessionId), [], 'missing services count as nothing running');
});

test('runningWork names a running continuable subagent and tolerates an unreadable catalog', async () => {
  const child = { kind: 'child', mode: 'continuable', id: 'child-1', path: 'worker' };
  assert.deepEqual(await runningWork(ctxOf({ children: [child], agents: { 'child-1': { status: 'running' } } }), sessionId), ['subagent worker']);
  assert.deepEqual(await runningWork(ctxOf({ children: [child], agents: { 'child-1': { status: 'idle' } } }), sessionId), []);
  assert.deepEqual(await runningWork(ctxOf({ children: [{ ...child, mode: 'oneshot' }], agents: { 'child-1': { status: 'running' } } }), sessionId), []);
  assert.deepEqual(await runningWork(ctxOf({ children: [child], agents: { 'child-1': { status: 'running' } }, fail: true }), sessionId), [], 'unreadable catalog does not block');
});
