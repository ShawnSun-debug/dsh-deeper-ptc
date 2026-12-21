import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { usableRange } from '../scripts/check-fusion-bundle.mjs';

const scriptUrl = new URL('../scripts/check-fusion-bundle.mjs', import.meta.url).href;

const valid = [
  ['>= lower bound with prerelease', '>=0.3.0-rc.1'],
  ['caret with prerelease', '^0.2.3-alpha.4'],
  ['hyphen range', '0.3.0 - 0.4.0'],
  ['two comparator sets joined by ||', '>=0.3.0 <1.0.0 || >=1.2.0'],
  ['exact version', '1.2.3'],
  ['equals comparator', '=1.2.3'],
  ['greater than', '>1.0.0'],
  ['less or equal', '<=2.0.0'],
  ['tilde', '~1.2.3'],
  ['prerelease with numeric dot segments', '2.0.0-beta.1.2'],
  ['prerelease with hyphenated identifier', '1.0.0-alpha-beta'],
  ['build metadata', '1.2.3+build.5'],
  ['comparator with build metadata', '>=1.0.0+20130313144700'],
  ['prerelease and build metadata together', '1.2.3-rc.1+build.9'],
  ['multiple comparator tokens', '>=1.0.0 <=2.0.0'],
  ['surrounding whitespace is trimmed', '  >=1.0.0  '],
  ['whitespace around || is trimmed', '>=0.3.0  ||  <2.0.0'],
  ['mutually exclusive union', '<1.0.0 || >=2.0.0 || >=3.0.0'],
];

const invalid = [
  ['empty branch after ||', '>=0.3.0 || '],
  ['empty branch before ||', '|| >=0.3.0'],
  ['trailing ||', '>=0.3.0 ||'],
  ['dist-tag name', 'latest'],
  ['bare comparator', '>='],
  ['version with trailing garbage', '0.3.0 garbage'],
  ['empty string', ''],
  ['whitespace only', '   '],
  ['partial version', '1.2'],
  ['missing operator spacing', '>=0.3.0<1.0.0'],
  ['non-semver word within range', '>=1.0.0 next'],
  ['hyphen range with prerelease handled as whitespace tokens', '0.3.0 - nonsense'],
  ['leading v prefix', 'v1.2.3'],
  ['non-string null', null],
  ['non-string undefined', undefined],
  ['non-string number', 123],
  ['non-string object', { version: '1.0.0' }],
];

for (const [label, range] of valid) {
  test(`usableRange accepts ${label}: ${JSON.stringify(range)}`, () => {
    assert.equal(usableRange(range), true);
  });
}

for (const [label, range] of invalid) {
  test(`usableRange rejects ${label}: ${JSON.stringify(range)}`, () => {
    assert.equal(usableRange(range), false);
  });
}

test('importing the script does not run the bundle checks', () => {
  const output = execFileSync(process.execPath, [
    '--input-type=module',
    '-e',
    `await import(${JSON.stringify(scriptUrl)});`,
  ], { encoding: 'utf8' });
  assert.equal(output, '');
});
