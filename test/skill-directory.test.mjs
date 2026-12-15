import assert from 'node:assert/strict';
import test from 'node:test';
import { directorySkillEntries } from '../lib/tools/skill-directory.mjs';

const invocable = skill => skill?.invocation?.modelInvocable === true;
const row = (name, modelInvocable, source = 'user-dsh') => ({ name, description: name + ' desc', source, invocation: { modelInvocable } });

test('an unavailable host service falls back to the local roots and filters hidden and disabled skills', async () => {
  const scan = async () => [row('alpha', true, 'user-agents'), row('disabled', false, 'user-agents'), row('hidden', true, 'user-agents')];
  const result = await directorySkillEntries({
    skills: { list: async () => { throw new Error('down'); } }, lookup: {}, hidden: ['hidden'], scan, isModelInvocable: invocable,
    shadow: async () => new Map(),
  });
  assert.equal(result.origin, 'disk');
  assert.deepEqual(result.entries.map(entry => entry.name), ['alpha']);
});

test('the host view keeps precedence and the shadow replacement shows through', async () => {
  const rows = [row('tdd', false)];
  const replacement = { name: 'tdd', description: 'pstack', source: 'user-agents', invocation: { modelInvocable: true } };
  const result = await directorySkillEntries({ skills: { list: async () => rows }, lookup: {},
    shadow: async () => new Map([['tdd', replacement]]), isModelInvocable: invocable });
  assert.equal(result.origin, 'host');
  assert.deepEqual(result.entries, [{ name: 'tdd', description: 'pstack' }]);
});

test('a working host view without a shadow is listed as-is', async () => {
  const result = await directorySkillEntries({ skills: { list: async () => [row('a', true)] }, lookup: {}, isModelInvocable: invocable });
  assert.equal(result.origin, 'host');
  assert.deepEqual(result.entries.map(entry => entry.name), ['a']);
});
