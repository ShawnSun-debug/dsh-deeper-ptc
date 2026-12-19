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

const DOCS = ['README.md', 'README.zh.md', 'COMPATIBILITY.md', 'TEST_REPORT.md'];
const MATRIX_START = '<!-- host-matrix:start -->';
const MATRIX_END = '<!-- host-matrix:end -->';
const HOST_NAME = /^\d+\.\d+\.\d+(?:-(?:alpha|rc)\.\d+)?$/u;
const HOST_TOKEN = /\b\d+\.\d+\.\d+(?:-(?:alpha|rc)\.\d+)?\b/gu;
const SURFACES = { present: true, removed: false, 有: true, 无: false };
const NUMERALS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

const docText = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const hostsIn = text => text.match(HOST_TOKEN) ?? [];
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const numeralOf = word => word in NUMERALS ? NUMERALS[word] : Number(word);

function expectedMatrix() {
  const compatibility = JSON.parse(readFileSync(new URL('../compatibility.json', import.meta.url), 'utf8'));
  const byHost = new Map(fixtures.map(fixture => [fixture.host, fixture]));
  return compatibility.verifiedHosts.map(host => {
    const fixture = byHost.get(host);
    assert.ok(fixture, `compatibility.json lists ${host} without a fixture`);
    const carrier = RECORD_SOURCES.find(specifier => carries(fixture, specifier));
    assert.ok(carrier, `${host}: no package carries appendPluginRecord`);
    return {
      host,
      carrier: carrier.replace(/^@deepseek-ai\//u, ''),
      surface: (fixture.packages['@deepseek-ai/dsh-session']?.exports ?? []).includes('./surface'),
    };
  });
}

function matrixErrors(name, text, expected) {
  const start = text.indexOf(MATRIX_START);
  const end = text.indexOf(MATRIX_END);
  if (start === -1) return [`${name}: missing ${MATRIX_START}`];
  if (end === -1 || end < start) return [`${name}: missing ${MATRIX_END} after the start marker`];
  const errors = [];
  if (text.indexOf(MATRIX_START, start + 1) !== -1) errors.push(`${name}: more than one host matrix block`);
  if (text.indexOf(MATRIX_END, end + 1) !== -1) errors.push(`${name}: more than one host matrix end`);

  const rows = [];
  for (const rawLine of text.slice(start + MATRIX_START.length, end).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
    if (cells.length < 3) {
      errors.push(`${name}: matrix row needs 3 columns: ${line}`);
      continue;
    }
    if (cells.every(cell => /^:?-{3,}:?$/u.test(cell))) continue;
    if (cells[0] === 'Host' || cells[0] === '宿主') continue;
    const host = cells[0].replace(/`/gu, '');
    if (!HOST_NAME.test(host)) {
      errors.push(`${name}: not a host row: ${line}`);
      continue;
    }
    const packageName = /`([^`]+)`/u.exec(cells[1]);
    if (!packageName) {
      errors.push(`${name}: ${host} row has no backticked package in column 2`);
      continue;
    }
    const surface = SURFACES[cells[2]];
    if (surface === undefined) {
      errors.push(`${name}: ${host} row has unknown surface ${JSON.stringify(cells[2])}`);
      continue;
    }
    rows.push({ host, carrier: packageName[1].replace(/^@deepseek-ai\//u, ''), surface });
  }

  const expectedHosts = expected.map(row => row.host);
  const expectedByHost = new Map(expected.map(row => [row.host, row]));
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.host)) errors.push(`${name}: host ${row.host} listed twice`);
    seen.add(row.host);
    const want = expectedByHost.get(row.host);
    if (!want) {
      errors.push(`${name}: unexpected host ${row.host}`);
      continue;
    }
    if (row.carrier !== want.carrier) {
      errors.push(`${name}: ${row.host} carrier is ${row.carrier}, fixtures say ${want.carrier}`);
    }
    if (row.surface !== want.surface) {
      errors.push(`${name}: ${row.host} surface is ${row.surface}, fixtures say ${want.surface}`);
    }
  }
  for (const host of expectedHosts) if (!seen.has(host)) errors.push(`${name}: missing host ${host}`);
  return errors;
}

function listErrors(name, label, listed, expected, countWord) {
  const errors = [];
  const expectedHosts = expected.map(row => row.host);
  if (JSON.stringify(listed) !== JSON.stringify(expectedHosts)) {
    errors.push(`${name}: ${label} lists ${listed.join(', ') || 'no hosts'}, expected ${expectedHosts.join(', ')}`);
  }
  if (countWord !== undefined && numeralOf(countWord) !== expected.length) {
    errors.push(`${name}: ${label} says ${countWord}, expected ${expected.length} hosts`);
  }
  return errors;
}

function readmeEnListErrors(text, expected) {
  const match = /asserted on (.+)\.\s*$/mu.exec(text);
  if (!match) return ['README.md: missing the asserted-on host list'];
  return listErrors('README.md', 'asserted-on list', hostsIn(match[1]), expected);
}

function readmeZhListErrors(text, expected) {
  const match = /断言覆盖 ([^\n。]+)/u.exec(text);
  if (!match) return ['README.zh.md: missing the 断言覆盖 host list'];
  const count = /([一二三四五六七八九十\d]+)档/u.exec(match[0])?.[1];
  return listErrors('README.zh.md', '断言覆盖 list', hostsIn(match[1]), expected, count);
}

function currentListErrors(name, text, expected) {
  const lines = text.split(/\r?\n/u).filter(line => line.includes('宿主验证覆盖'));
  if (lines.length !== 1) return [`${name}: expected one 宿主验证覆盖 line, found ${lines.length}`];
  const match = /宿主验证覆盖([一二三四五六七八九十\d]+)档[：:]([^。\n]+)/u.exec(lines[0]);
  if (!match) return [`${name}: 宿主验证覆盖 line must read <count>档:<hosts>`];
  return listErrors(name, '宿主验证覆盖 line', hostsIn(match[2]), expected, match[1]);
}

function rangeErrors(name, text, expected) {
  const wanted = [expected[0].host, expected.at(-1).host];
  const matches = [...text.matchAll(/\*\*([^*]+?)\s*→\s*([^*]+?)\*\*/gu)];
  if (matches.length !== 1) return [`${name}: expected one bold host range, found ${matches.length}`];
  const got = [hostsIn(matches[0][1]), hostsIn(matches[0][2])];
  if (JSON.stringify(got) !== JSON.stringify(wanted.map(host => [host]))) {
    return [`${name}: host range is ${got.flat().join(' → ') || 'empty'}, expected ${wanted.join(' → ')}`];
  }
  return [];
}

test('every compatibility doc carries the recorded host matrix', () => {
  const expected = expectedMatrix();
  for (const name of DOCS) {
    assert.deepEqual(matrixErrors(name, docText(name), expected), [], name);
  }
});

test('host lists and ranges in the docs match compatibility.json and the fixtures', () => {
  const expected = expectedMatrix();
  for (const name of ['README.md', 'README.zh.md']) {
    assert.deepEqual(rangeErrors(name, docText(name), expected), [], name);
  }
  assert.deepEqual(readmeEnListErrors(docText('README.md'), expected), []);
  assert.deepEqual(readmeZhListErrors(docText('README.zh.md'), expected), []);
  for (const name of ['COMPATIBILITY.md', 'TEST_REPORT.md']) {
    assert.deepEqual(currentListErrors(name, docText(name), expected), [], name);
  }
});

test('drift injected into any doc is caught', () => {
  const expected = expectedMatrix();
  const last = expected.at(-1).host;
  for (const name of DOCS) {
    const original = docText(name);
    const row = new RegExp(`^\\| \`?${escapeRegExp(last)}\`? \\|.*$`, 'mu').exec(original);
    assert.ok(row, `${name}: has a ${last} row to mutate`);
    const dropped = original.replace(new RegExp(`^${escapeRegExp(row[0])}\\r?\\n`, 'mu'), '');
    assert.ok(
      matrixErrors(name, dropped, expected).some(error => error.includes(`missing host ${last}`)),
      `${name}: dropping ${last} fails`,
    );
    const extra = row[0].replace(last, '0.3.0-rc.9');
    const added = original.replace(row[0], `${row[0]}\n${extra}`);
    assert.ok(
      matrixErrors(name, added, expected).some(error => error.includes('unexpected host 0.3.0-rc.9')),
      `${name}: adding a host fails`,
    );
    const wrongCarrier = original.replace(row[0], row[0].replace('dsh-session-store', 'dsh-session'));
    assert.ok(
      matrixErrors(name, wrongCarrier, expected).some(error => error.includes('carrier')),
      `${name}: a wrong carrier fails`,
    );
  }

  const readme = docText('README.md');
  const driftedEn = readme.replace(/(asserted on .+\.\s*$)/mu, list => list.replace('0.3.0-rc.1', ''));
  assert.notEqual(driftedEn, readme);
  assert.ok(readmeEnListErrors(driftedEn, expected).length > 0, 'README.md: dropping a prose host fails');
  const extraEn = readme.replace(/(asserted on .+\.\s*$)/mu, list => list.replace('0.3.0-rc.4', '0.3.0-rc.4, 0.3.0-rc.9'));
  assert.notEqual(extraEn, readme);
  assert.ok(readmeEnListErrors(extraEn, expected).length > 0, 'README.md: adding a prose host fails');

  const zh = docText('README.zh.md');
  const driftedZh = zh.replace(/(断言覆盖 [^\n。]+)/u, list => list.replace('0.3.0-rc.1', ''));
  assert.notEqual(driftedZh, zh);
  assert.ok(readmeZhListErrors(driftedZh, expected).length > 0, 'README.zh.md: dropping a prose host fails');

  for (const name of ['COMPATIBILITY.md', 'TEST_REPORT.md']) {
    const text = docText(name);
    const drifted = text.replace(/(宿主验证覆盖[^\n]+)/u, line => line.replace('0.3.0-rc.1', '0.3.0-rc.9'));
    assert.notEqual(drifted, text, `${name}: current host line names 0.3.0-rc.1`);
    assert.ok(currentListErrors(name, drifted, expected).length > 0, `${name}: prose drift fails`);
  }

  const rangeDrift = readme.replace('**0.2.2-rc.1 → 0.3.0-rc.4**', '**0.2.2-rc.1 → 0.3.0-rc.1**');
  assert.notEqual(rangeDrift, readme);
  assert.ok(rangeErrors('README.md', rangeDrift, expected).length > 0, 'README.md: stale range fails');
});
