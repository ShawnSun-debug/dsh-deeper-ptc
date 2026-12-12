import test from 'node:test';
import assert from 'node:assert/strict';
import { pluginRecordWriter, RECORD_SOURCES } from '../lib/core/host-records.mjs';
import { sessionRecords } from '../lib/core/layer.mjs';

const writer = label => (...args) => ({ label, args });

test('the alpha line is served from dsh-session-store', async () => {
  const load = specifier => specifier === '@deepseek-ai/dsh-session-store'
    ? Promise.resolve({ appendPluginRecord: writer('store') })
    : Promise.resolve({ SessionSeq: 1 });
  const records = await pluginRecordWriter({ load });
  assert.equal(records('session', 'type', {}).label, 'store');
});

test('the RC line is served from dsh-session when the store is absent', async () => {
  const load = specifier => specifier === '@deepseek-ai/dsh-session-store'
    ? Promise.reject(new Error('not provided'))
    : Promise.resolve({ appendPluginRecord: writer('session') });
  const records = await pluginRecordWriter({ load });
  assert.equal(records('session', 'type', {}).label, 'session');
});

test('a package that exists without the writer is skipped, not fatal', async () => {
  const load = specifier => specifier === RECORD_SOURCES[0]
    ? Promise.resolve({ pluginRecordOf: () => undefined })
    : Promise.resolve({ appendPluginRecord: writer('second') });
  const records = await pluginRecordWriter({ load });
  assert.equal(records('session', 'type', {}).label, 'second');
});

test('neither package carrying it names every place tried', async () => {
  const load = () => Promise.resolve({});
  await assert.rejects(pluginRecordWriter({ load }), error => {
    for (const specifier of RECORD_SOURCES) assert.ok(error.message.includes(specifier), `names ${specifier}`);
    assert.match(error.message, /no appendPluginRecord export/u);
    return true;
  });
});

test('the ledger takes its records through the same resolver', async () => {
  const load = () => Promise.resolve({ appendPluginRecord: writer('resolved') });
  const records = await sessionRecords({ load });
  assert.equal(records('session', 'type', {}).label, 'resolved');
});
