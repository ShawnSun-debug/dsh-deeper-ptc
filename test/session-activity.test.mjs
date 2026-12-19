import test from 'node:test';
import assert from 'node:assert/strict';
import { activityView, blankActivity, foldActivity, mutationPath, parseActivity, parseActivityView } from '../lib/environment/session-activity.mjs';

const fold = events => events.reduce((state, event, index) => foldActivity(state, { seq: index + 1, ...event }), blankActivity());
const call = (callId, name, args) => ({ type: 'tool/call', data: { callId, name, arguments: JSON.stringify(args) } });
const result = (callId, extra = {}) => ({ type: 'tool/result', data: { message: { source: { callId }, isError: extra.isError }, meta: extra.meta } });

test('mutation paths follow the official deliverables rule', () => {
  assert.equal(mutationPath('write', { file_path: 'a.md', content: '' }), 'a.md');
  assert.equal(mutationPath('write', { file_path: 'a.md' }), undefined);
  assert.equal(mutationPath('edit', { file_path: 'b.js', old_string: 'x', new_string: 'y' }), 'b.js');
  assert.equal(mutationPath('edit', { file_path: 'b.js', old_string: 'x', new_string: 'x' }), undefined);
  assert.equal(mutationPath('str_replace_editor', { command: 'create', path: 'c.txt' }), 'c.txt');
  assert.equal(mutationPath('str_replace_editor', { command: 'view', path: 'c.txt' }), undefined);
  assert.equal(mutationPath('read', { file_path: 'a.md' }), undefined);
});

test('successful writes, dispatched writes and presented files are outputs, newest first and deduplicated', () => {
  const state = fold([
    { type: 'turn/start', data: { turn: 1 } },
    call('c1', 'write', { file_path: 'notes.md', content: 'x' }),
    result('c1', { meta: { path: 'C:\\work\\notes.md' } }),
    call('c2', 'write', { file_path: 'broken.md', content: 'x' }),
    result('c2', { isError: true }),
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'tool/ptc-dispatch-start', data: { subCallId: 's1', name: 'edit', arguments: { file_path: 'app.js', old_string: 'a', new_string: 'b' } } },
    { type: 'tool/ptc-dispatch', data: { subCallId: 's1', name: 'edit' } },
    { type: 'deliverables/presented', data: { files: [{ path: 'report.pdf' }, { nope: 1 }] } },
    call('c3', 'edit', { file_path: 'C:\\work\\notes.md', old_string: 'x', new_string: 'y' }),
    result('c3'),
  ]);
  assert.deepEqual(state.outputs.map(row => [row.path, row.kind, row.turn]), [
    ['C:\\work\\notes.md', 'produced', 2], ['report.pdf', 'presented', 2], ['app.js', 'produced', 2],
  ]);
  assert.deepEqual(state.pending, []);
  assert.deepEqual(Object.keys(activityView(state)).sort(), ['outputs', 'v']);
});

test('persisted activity snapshots with legacy ssh fields still parse cleanly', () => {
  const state = parseActivity({ v: 1, turn: 2, pending: [], outputs: [{ path: 'a.md', kind: 'produced', turn: 2, seq: 1 }], ssh: [{ host: 'old', ok: true, count: 1, turn: 1 }] });
  assert.deepEqual(Object.keys(state).sort(), ['outputs', 'pending', 'turn', 'v']);
  assert.equal(state.outputs.length, 1);
  const view = parseActivityView({ v: 1, outputs: [{ path: 'a.md' }], ssh: [{ host: 'old' }] });
  assert.deepEqual(Object.keys(view).sort(), ['outputs', 'v']);
  assert.equal(view.outputs.length, 1);
});
