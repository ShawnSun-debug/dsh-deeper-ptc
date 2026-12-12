import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { pluginRecordWriter, RECORD_SOURCES } from '../lib/core/host-records.mjs';

// Recorded with scripts/host-fixture.mjs from a real npm install of each Harness line.
const DIR = fileURLToPath(new URL('./fixtures/hosts/', import.meta.url));
const fixtures = readdirSync(DIR).filter(name => name.endsWith('.json')).sort()
  .map(name => ({ file: name, ...JSON.parse(readFileSync(join(DIR, name), 'utf8')) }));

/** A loader that answers like the host the fixture was recorded from. */
function loaderFor(fixture) {
  return async specifier => {
    const entry = fixture.packages[specifier];
    if (!entry) throw new Error(`the installed Harness provides no module ${JSON.stringify(specifier)}`);
    const module = {};
    for (const symbol of entry.symbols) module[symbol] = () => symbol;
    return module;
  };
}

const carries = (fixture, specifier) => !!fixture.packages[specifier]?.symbols?.includes('appendPluginRecord');

test('every recorded host resolves the plugin-record writer', async () => {
  assert.ok(fixtures.length >= 2, 'at least the two RC fixtures are recorded');
  for (const fixture of fixtures) {
    const records = await pluginRecordWriter({ load: loaderFor(fixture) });
    assert.equal(typeof records, 'function', `${fixture.host} resolves a writer`);
    const from = RECORD_SOURCES.find(specifier => carries(fixture, specifier));
    assert.ok(from, `${fixture.host} records the writer on the surface the plugin reads`);
    assert.equal(records(), 'appendPluginRecord');
  }
});

test('the writer has exactly one home on every host', () => {
  for (const fixture of fixtures) {
    const homes = RECORD_SOURCES.filter(specifier => carries(fixture, specifier));
    assert.equal(homes.length, 1, `${fixture.host}: one package carries appendPluginRecord, found ${homes.join(' and ') || 'none'}`);
  }
});

test('the RC line carries it in dsh-session; the alpha line moved it to dsh-session-store', () => {
  for (const fixture of fixtures) {
    const alpha = fixture.host.includes('alpha');
    assert.equal(carries(fixture, '@deepseek-ai/dsh-session'), !alpha, `${fixture.host}: dsh-session carries it only before the move`);
    assert.equal(carries(fixture, '@deepseek-ai/dsh-session-store'), alpha, `${fixture.host}: the store carries it only after the move`);
  }
});

test('the dsh-session/surface subpath existed on RC and was removed on the alpha line', () => {
  for (const fixture of fixtures) {
    const exportsList = fixture.packages['@deepseek-ai/dsh-session']?.exports ?? [];
    const alpha = fixture.host.includes('alpha');
    assert.equal(exportsList.includes('./surface'), !alpha, `${fixture.host}: ./surface export`);
  }
});
