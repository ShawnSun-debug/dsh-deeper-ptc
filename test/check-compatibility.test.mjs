import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createPackageLoader, sessionPackages } = require('../scripts/check-compatibility.cjs');
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixture = version => JSON.parse(readFileSync(path.join(root, 'test/fixtures/hosts', version + '.json'), 'utf8'));

function fakeModules(t, packages) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ptc-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const modules = path.join(dir, 'node_modules');
  mkdirSync(modules, { recursive: true });
  for (const [name, info] of Object.entries(packages)) {
    if (info === null || !name.startsWith('@deepseek-ai/')) continue;
    const pkgDir = path.join(modules, name);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name, version: info.version ?? '0.0.0', type: 'module', main: './index.mjs' }));
    writeFileSync(path.join(pkgDir, 'index.mjs'), 'export class Session {}\n');
  }
  return modules;
}

test('the 0.2.2-rc.1 host fixture falls back from the missing session-store to the old dsh-session', async t => {
  const packages = fixture('0.2.2-rc.1').packages;
  assert.equal(packages['@deepseek-ai/dsh-session-store'], null);
  assert.ok(packages['@deepseek-ai/dsh-session'], 'the old host ships dsh-session');
  assert.deepEqual(sessionPackages, ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session']);
  const selected = await createPackageLoader(fakeModules(t, packages)).loadSession();
  assert.equal(selected.name, '@deepseek-ai/dsh-session');
  assert.equal(typeof selected.module.Session, 'function');
});

test('dsh-session-store is still preferred when both session packages exist', async t => {
  const modules = fakeModules(t, {
    '@deepseek-ai/dsh-session-store': { version: '0.3.0-rc.4' },
    '@deepseek-ai/dsh-session': { version: '0.2.2-rc.1' },
  });
  const selected = await createPackageLoader(modules).loadSession();
  assert.equal(selected.name, '@deepseek-ai/dsh-session-store');
});

test('when neither session package is installed the error lists every package tried', async t => {
  const loader = createPackageLoader(fakeModules(t, {}));
  await assert.rejects(loader.loadSession(), error => {
    for (const name of sessionPackages) assert.ok(error.message.includes(name), 'names ' + name);
    assert.match(error.message, /session service/u);
    assert.match(error.message, /tried:/u);
    return true;
  });
});
