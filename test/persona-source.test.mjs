import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import snapshot from '../lib/preset/preset.json' with { type: 'json' };
import { PERSONA_LIMIT, parsePersonaSource, personaDigest, readPersonaSource } from '../lib/preset/persona-source.mjs';
import { deriveDeepPtc, personaFrom } from '../lib/preset/model.mjs';

const dir = mkdtempSync(join(tmpdir(), 'dpt-persona-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name, text) => { const path = join(dir, name); writeFileSync(path, text, 'utf8'); return path; };
const bundled = snapshot.plugins.find(row => row.id === 'persona' || row.name === '@deepseek-ai/dsh-persona').config;

test('a persona document carries the keys it names and nothing else', () => {
  assert.deepEqual(parsePersonaSource('{"prefix":"P","suffix":"S"}'), { prefix: 'P', suffix: 'S' });
  assert.deepEqual(parsePersonaSource('{"suffix":"S"}'), { suffix: 'S' });
  assert.deepEqual(parsePersonaSource('{"prefix":"P","note":"ignored"}'), { prefix: 'P' });
  for (const bad of ['nope', '[]', 'null', '{}', '{"suffix":""}', '{"suffix":3}', '{"prefix":null}']) {
    assert.throws(() => parsePersonaSource(bad), undefined, bad);
  }
});

test('a persona file that cannot be used reports one reason instead of throwing', () => {
  assert.deepEqual(readPersonaSource(''), {});
  assert.deepEqual(readPersonaSource('   '), {});
  assert.equal(readPersonaSource(join(dir, 'absent.json')).persona, undefined);
  assert.match(readPersonaSource(join(dir, 'absent.json')).warning, /cannot be read/u);
  assert.match(readPersonaSource(file('broken.json', '{ nope')).warning, /is not valid JSON/u);
  assert.match(readPersonaSource(file('empty.json', '{}')).warning, /declares neither/u);
  assert.match(readPersonaSource(file('big.json', 'x'.repeat(PERSONA_LIMIT + 1))).warning, /larger than/u);
  assert.match(readPersonaSource(dir).warning, /is not a file/u);
  assert.deepEqual(readPersonaSource(file('ok.json', '{"suffix":"S"}')), { persona: { suffix: 'S' } });
});

test('without a source the persona is the bundled text, byte for byte', () => {
  assert.deepEqual(personaFrom(), { prefix: bundled.prefix, suffix: bundled.suffix });
  assert.deepEqual(personaFrom(undefined, undefined), { prefix: bundled.prefix, suffix: bundled.suffix });
  assert.deepEqual(personaFrom(undefined, {}), { prefix: bundled.prefix, suffix: bundled.suffix });
});

test('a source replaces only the keys it names', () => {
  assert.deepEqual(personaFrom(undefined, { suffix: 'S' }), { prefix: bundled.prefix, suffix: 'S' });
  assert.deepEqual(personaFrom(undefined, { prefix: 'P' }), { prefix: 'P', suffix: bundled.suffix });
});

test('derived presets use the bundled persona unless a source is given', () => {
  const find = preset => preset.plugins.find(row => row.id === 'persona' || row.name === '@deepseek-ai/dsh-persona');
  const plain = find(deriveDeepPtc(snapshot, { environment: 'powershell' }, 'win32').preset);
  assert.equal(plain.config.prefix, bundled.prefix);
  assert.equal(plain.config.suffix, bundled.suffix);
  const sourced = find(deriveDeepPtc(snapshot, { environment: 'powershell', persona: { suffix: 'FUSED' } }, 'win32').preset);
  assert.equal(sourced.config.suffix, 'FUSED');
  assert.equal(sourced.config.prefix, bundled.prefix, 'the prefix keeps the bundled text');
});

test('the digest follows the file content, so an edit publishes a new generation', () => {
  const path = file('digest.json', '{"suffix":"A"}');
  const first = personaDigest(path);
  assert.equal(personaDigest(path), first);
  writeFileSync(path, '{"suffix":"B"}', 'utf8');
  assert.notEqual(personaDigest(path), first);
  assert.equal(personaDigest(''), '');
  assert.equal(personaDigest(join(dir, 'absent.json')), '');
});
