import assert from 'node:assert/strict';
import test from 'node:test';
import { applyShadow, shadowCandidates } from '../lib/skill/skill-shadow.mjs';

const invocable = skill => skill?.invocation?.modelInvocable === true;
const rows = () => [
  { name: 'tdd', source: 'user-dsh', invocation: { modelInvocable: false } },
  { name: 'teach', source: 'user-dsh', invocation: { modelInvocable: false } },
  { name: 'visible', source: 'user-dsh', invocation: { modelInvocable: true } },
  { name: 'project', source: 'project-dsh', invocation: { modelInvocable: false } },
  { name: 'bundled', source: 'bundled', invocation: { modelInvocable: false } },
];
const scan = async () => [
  { name: 'tdd', source: 'user-agents', invocation: { modelInvocable: true }, content: 'pstack' },
  { name: 'teach', source: 'user-agents', invocation: { modelInvocable: false } },
  { name: 'visible', source: 'user-agents', invocation: { modelInvocable: true } },
  { name: 'project', source: 'user-agents', invocation: { modelInvocable: true } },
  { name: 'bundled', source: 'user-agents', invocation: { modelInvocable: true } },
  { name: 'tdd', source: 'user-agents', invocation: { modelInvocable: true }, content: 'second' },
];

test('only a user-dsh winner without model invocation gives way to a model-invocable namesake', async () => {
  const map = await shadowCandidates(rows(), { scan, isModelInvocable: invocable });
  assert.deepEqual([...map.keys()], ['tdd']);
  assert.equal(map.get('tdd').content, 'pstack');
  assert.deepEqual(applyShadow(rows(), map).map(row => [row.name, row.source]), [
    ['tdd', 'user-agents'], ['teach', 'user-dsh'], ['visible', 'user-dsh'], ['project', 'project-dsh'], ['bundled', 'bundled'],
  ]);
});

test('a remote lookup keeps the host view, and no target means no scan', async () => {
  const remote = await shadowCandidates(rows(), { scan, isModelInvocable: invocable, lookup: { host: 'remote' } });
  assert.equal(remote.size, 0);
  let scans = 0;
  const visible = await shadowCandidates([{ name: 'x', source: 'user-dsh', invocation: { modelInvocable: true } }], { scan: async () => { scans += 1; return []; }, isModelInvocable: invocable });
  assert.equal(visible.size, 0);
  assert.equal(scans, 0);
});
