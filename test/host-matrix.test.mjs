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

// Where each recorded host carries the writer, and whether it still exports ./surface. The move
// happened once; naming a line by a substring of its version is what made 0.3.0-rc.1 look like a
// pre-move host. A new fixture has to be added here deliberately.
const KNOWN = {
  '0.2.2-rc.1': { carrier: '@deepseek-ai/dsh-session', surface: true },
  '0.2.2-rc.5': { carrier: '@deepseek-ai/dsh-session', surface: true },
  '0.2.3-alpha.4': { carrier: '@deepseek-ai/dsh-session-store', surface: false },
  '0.3.0-alpha.1': { carrier: '@deepseek-ai/dsh-session-store', surface: false },
  '0.3.0-rc.1': { carrier: '@deepseek-ai/dsh-session-store', surface: false },
  '0.3.0-rc.4': { carrier: '@deepseek-ai/dsh-session-store', surface: false },
};

test('every recorded host is listed with the package that carries the writer', () => {
  for (const fixture of fixtures) {
    const known = KNOWN[fixture.host];
    assert.ok(known, `${fixture.host}: add this line to KNOWN before recording it`);
    const carriers = RECORD_SOURCES.filter(specifier => carries(fixture, specifier));
    assert.deepEqual(carriers, [known.carrier], `${fixture.host}: the writer's home`);
  }
});

test('the dsh-session/surface subpath matches what each line exported', () => {
  for (const fixture of fixtures) {
    const known = KNOWN[fixture.host];
    const exportsList = fixture.packages['@deepseek-ai/dsh-session']?.exports ?? [];
    assert.equal(exportsList.includes('./surface'), known.surface, `${fixture.host}: ./surface export`);
  }
});

test('verifiedHosts lists exactly the recorded host fixtures', () => {
  const compatibility = JSON.parse(readFileSync(new URL('../compatibility.json', import.meta.url), 'utf8'));
  assert.deepEqual([...compatibility.verifiedHosts].sort(), fixtures.map(fixture => fixture.host).sort());
});
