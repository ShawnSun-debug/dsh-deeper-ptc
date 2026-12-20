import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION_FILES, checkVersionSync, syncVersionFiles } from '../scripts/bump-version.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(repoRoot, 'scripts', 'bump-version.mjs');
const OLD = '4.0.5';
const NEXT = '4.0.6';
const CHANGELOG_OLD = '# Changelog\n\n## ' + OLD + ' — 2026-12-19\n\n- previous release\n';

function fixture(options = {}) {
  const version = options.version ?? OLD;
  const root = mkdtempSync(join(tmpdir(), 'dpt-bump-version-'));
  const write = (file, text) => {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, 'utf8');
  };
  write('package.json', JSON.stringify({ name: 'dsh-deeper-ptc', version, scripts: { test: 'node --test' } }, null, 2) + '\n');
  const lock = {
    name: 'dsh-deeper-ptc',
    version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'dsh-deeper-ptc', version, license: 'MIT', dependencies: { 'js-yaml': '4.3.2' }, devDependencies: { 'js-tokens': '4.0.0' } },
      'node_modules/js-tokens': { version: '4.0.0', resolved: 'https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz', integrity: 'sha512-A' },
      'node_modules/js-yaml': { version: '4.3.2', resolved: 'https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.2.tgz', integrity: 'sha512-B' },
      'node_modules/unrelated-same-version': { version: OLD, resolved: 'https://registry.npmjs.org/unrelated-same-version/-/unrelated-same-version-4.0.5.tgz' },
    },
  };
  write('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
  write('tui/package.json', JSON.stringify({
    name: 'dsh-deeper-ptc-tui', version: version + '-tui',
    dependencies: { 'dsh-deeper-ptc': version, '@deepseek-ai/schemastery': '^3.18.4' },
  }, null, 2) + '\n');
  write('tui/dsh-plugin.json', JSON.stringify({ id: 'dsh-deeper-ptc-tui', version: version + '-tui' }, null, 2) + '\n');
  write('README.md', '[中文](README.zh.md) · MIT · **' + version + '**\n\nInstall target dsh-deeper-ptc@' + version
    + '.\nTUI: ' + version + '-tui with ' + version + '.\nHistorical upstream 2.9.9 stays.\n');
  write('README.zh.md', '[English](README.md) · MIT · **' + version + '**\n\n安装 dsh-deeper-ptc@' + version
    + '。\nTUI：' + version + '-tui，对应主包 ' + version + '。\n历史 2.9.9 保留。\n');
  write('tui/README.md', '| dsh-deeper-ptc | ' + version + ' | desktop |\n| dsh-deeper-ptc-tui | ' + version + '-tui | terminal |\n\n## '
    + version + '-tui\n\nUses dsh-deeper-ptc@' + version + '; install dsh-deeper-ptc-tui@' + version + '-tui.\n\nHistory: 2.8.1-tui and 2.7.4 stay.\n');
  write('CHANGELOG.md', options.changelog ?? CHANGELOG_OLD);
  return root;
}

test('syncVersionFiles updates the seven version files and leaves third-party lock entries alone', () => {
  const root = fixture();
  try {
    const beforeLock = readFileSync(join(root, 'package-lock.json'), 'utf8');
    const beforeLockJson = JSON.parse(beforeLock);
    const report = syncVersionFiles(root, NEXT);
    assert.equal(report.from, OLD);
    assert.equal(report.to, NEXT);
    assert.equal(report.dryRun, false);
    assert.deepEqual(report.written.slice().sort(), [...VERSION_FILES].sort());
    assert.ok(report.files.every(entry => entry.changed), 'every version file changes');

    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    assert.equal(pkg.version, NEXT);
    assert.deepEqual(pkg.scripts, { test: 'node --test' }, 'other package.json fields stay');

    const lockText = readFileSync(join(root, 'package-lock.json'), 'utf8');
    const lock = JSON.parse(lockText);
    assert.equal(lock.version, NEXT);
    assert.equal(lock.packages[''].version, NEXT);
    assert.deepEqual(lock.packages[''].dependencies, beforeLockJson.packages[''].dependencies, 'dependency ranges stay');
    assert.equal(lock.packages['node_modules/js-tokens'].version, '4.0.0');
    assert.deepEqual(lock.packages['node_modules/js-tokens'], beforeLockJson.packages['node_modules/js-tokens'], 'js-tokens 4.0.0 is untouched');
    assert.deepEqual(lock.packages['node_modules/js-yaml'], beforeLockJson.packages['node_modules/js-yaml']);
    assert.equal(lock.packages['node_modules/unrelated-same-version'].version, OLD, 'a third-party package at the old version stays');
    assert.ok(lockText.includes('https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz'));
    const oldLines = beforeLock.split('\n');
    const newLines = lockText.split('\n');
    assert.equal(newLines.length, oldLines.length);
    const changedLines = newLines.filter((line, index) => line !== oldLines[index]);
    assert.equal(changedLines.length, 2, 'only the top-level version and packages[""].version change');
    assert.ok(changedLines.every(line => line.includes(NEXT)));

    const tuiPackage = JSON.parse(readFileSync(join(root, 'tui/package.json'), 'utf8'));
    assert.equal(tuiPackage.version, NEXT + '-tui');
    assert.equal(tuiPackage.dependencies['dsh-deeper-ptc'], NEXT);
    assert.equal(tuiPackage.dependencies['@deepseek-ai/schemastery'], '^3.18.4');
    assert.equal(JSON.parse(readFileSync(join(root, 'tui/dsh-plugin.json'), 'utf8')).version, NEXT + '-tui');

    const english = readFileSync(join(root, 'README.md'), 'utf8');
    assert.ok(english.includes('**' + NEXT + '**'));
    assert.ok(english.includes('dsh-deeper-ptc@' + NEXT));
    assert.ok(english.includes(NEXT + '-tui with ' + NEXT));
    assert.ok(english.includes('2.9.9'), 'unrelated historical versions stay');
    assert.ok(!english.includes(OLD), 'old package version is fully replaced');
    const chinese = readFileSync(join(root, 'README.zh.md'), 'utf8');
    assert.ok(chinese.includes('**' + NEXT + '**'));
    assert.ok(chinese.includes(NEXT + '-tui，对应主包 ' + NEXT));
    assert.ok(chinese.includes('2.9.9'));
    assert.ok(!chinese.includes(OLD));
    const tuiReadme = readFileSync(join(root, 'tui/README.md'), 'utf8');
    assert.ok(tuiReadme.includes('## ' + NEXT + '-tui'));
    assert.ok(tuiReadme.includes('dsh-deeper-ptc-tui@' + NEXT + '-tui'));
    assert.ok(tuiReadme.includes('2.8.1-tui and 2.7.4'), 'historical TUI versions stay');
    assert.ok(!tuiReadme.includes(OLD));

    const staleChangelog = checkVersionSync(root);
    assert.equal(staleChangelog.ok, false, 'the new version still needs its CHANGELOG heading');
    assert.deepEqual(staleChangelog.problems.map(problem => problem.file), ['CHANGELOG.md']);
    writeFileSync(join(root, 'CHANGELOG.md'), readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
      + '\n## ' + NEXT + ' — 2026-12-20\n\n- next\n');
    assert.deepEqual(checkVersionSync(root), { ok: true, version: NEXT, problems: [] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('syncVersionFiles dry-run reports the changed files without writing anything', () => {
  const root = fixture();
  try {
    const files = [...VERSION_FILES, 'CHANGELOG.md'];
    const before = Object.fromEntries(files.map(file => [file, readFileSync(join(root, file), 'utf8')]));
    const report = syncVersionFiles(root, NEXT, { dryRun: true });
    assert.equal(report.dryRun, true);
    assert.deepEqual(report.written, []);
    assert.ok(report.files.every(entry => entry.changed));
    assert.deepEqual(report.files.find(entry => entry.file === 'package.json').changes,
      [{ field: 'version', from: OLD, to: NEXT }]);
    assert.equal(report.files.find(entry => entry.file === 'tui/package.json').changes[0].to, NEXT + '-tui');
    assert.equal(report.files.find(entry => entry.file === 'README.md').changes[0].count, 4);
    for (const file of files) assert.equal(readFileSync(join(root, file), 'utf8'), before[file], file + ' stays unchanged');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('checkVersionSync reports drifted version files and a missing CHANGELOG heading', () => {
  const root = fixture({ changelog: '# Changelog\n\n## ' + NEXT + ' — 2026-12-20\n\n- next\n' });
  try {
    assert.equal(checkVersionSync(root).ok, false, 'package.json 4.0.5 has no matching CHANGELOG heading');
    const changePackageVersion = version => {
      const path = join(root, 'package.json');
      const data = JSON.parse(readFileSync(path, 'utf8'));
      data.version = version;
      writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
    };
    changePackageVersion(NEXT);
    const report = checkVersionSync(root);
    assert.equal(report.version, NEXT);
    for (const file of ['package-lock.json', 'tui/package.json', 'tui/dsh-plugin.json', 'README.md', 'README.zh.md', 'tui/README.md']) {
      assert.ok(report.problems.some(problem => problem.file === file), 'expected a mismatch problem for ' + file);
    }
    assert.ok(!report.problems.some(problem => problem.file === 'CHANGELOG.md'), 'the NEXT heading exists');

    changePackageVersion(OLD);
    syncVersionFiles(root, NEXT);
    assert.deepEqual(checkVersionSync(root), { ok: true, version: NEXT, problems: [] });

    writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## 0.0.1 — old\n');
    const missing = checkVersionSync(root);
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.problems.map(problem => problem.file), ['CHANGELOG.md']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('syncVersionFiles rejects versions that are not x.y.z and leaves files untouched', () => {
  const root = fixture();
  try {
    for (const bad of ['1.2', 'v1.2.3', '1.2.3-beta', '', '01.2.3']) {
      assert.throws(() => syncVersionFiles(root, bad), /x\.y\.z/u, bad);
    }
    assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, OLD);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CLI dry-run, bump and --check exit codes', () => {
  const root = fixture({ changelog: CHANGELOG_OLD + '\n## ' + NEXT + ' — 2026-12-20\n\n- next\n' });
  try {
    const dry = spawnSync(process.execPath, [script, NEXT, '--dry-run', '--root', root], { encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Dry run/u);
    assert.match(dry.stdout, /package\.json/u);
    assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, OLD, 'dry run writes nothing');

    const bumped = spawnSync(process.execPath, [script, NEXT, '--root', root], { encoding: 'utf8' });
    assert.equal(bumped.status, 0, bumped.stderr);
    assert.match(bumped.stdout, /package\.json/u);

    const ok = spawnSync(process.execPath, [script, '--check', '--root', root], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /OK/u);

    writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n');
    const bad = spawnSync(process.execPath, [script, '--check', '--root', root], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /CHANGELOG\.md/u);

    const invalid = spawnSync(process.execPath, [script, 'nope', '--root', root], { encoding: 'utf8' });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /x\.y\.z/u);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
