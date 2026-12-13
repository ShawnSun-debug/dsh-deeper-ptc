/**
 * Post-install checks for the standalone fusion preset bundle.
 *
 * Verifies the three facts a plain `plugin_manager` listing cannot prove after
 * the desktop app restarts:
 *   1. the profile still selects `dsh-ptc-fusion` as a bundle,
 *   2. its installed link still resolves to this checkout with an intact patch,
 *   3. the last startup did not retire it as a deprecated/orphaned preset plugin.
 *
 * The `preset-ptc-fusion` row's `active` state still has to be read from
 * `plugin_manager` `list_plugins`; this script does not open the app.
 *
 * Usage: node scripts/verify-fusion-preset.mjs
 * @module verify-fusion-preset
 */

import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PACKAGE = 'dsh-ptc-fusion';
const dshHome = (process.env.DSH_HOME ?? '').trim() || join(homedir(), '.dsh');
const profileDir = join(dshHome, 'profiles', 'desktop');
const failures = [];
const notes = [];

const ok = (message) => console.log(`PASS  ${message}`);
const fail = (message) => {
  failures.push(message);
  console.log(`FAIL  ${message}`);
};

/** 1. Profile bundle selection. */
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
} catch (err) {
  fail(`cannot read ${join(profileDir, 'package.json')}: ${err.message}`);
}

if (manifest) {
  const bundles = manifest.dsh?.profile?.bundles ?? [];
  if (bundles.includes(PACKAGE)) ok(`profile selects bundle ${PACKAGE}`);
  else fail(`profile does not select bundle ${PACKAGE} (bundles: ${bundles.join(', ')})`);

  const spec = manifest.dependencies?.[PACKAGE];
  if (spec) ok(`profile dependency ${PACKAGE} = ${spec}`);
  else fail(`profile has no dependency ${PACKAGE}`);

  /** 2. Installed link and its patch. */
  if (typeof spec === 'string' && spec.startsWith('link:')) {
    const target = spec.slice('link:'.length);
    const patchPath = join(target, 'cordis.patch.yml');
    if (existsSync(patchPath)) {
      const patch = readFileSync(patchPath, 'utf8');
      if (patch.includes('preset-ptc-fusion') && patch.includes('@deepseek-ai/dsh-agent-preset')) {
        ok(`linked bundle patch declares preset-ptc-fusion (${patch.length} bytes)`);
      } else {
        fail(`${patchPath} does not declare preset-ptc-fusion`);
      }
    } else {
      fail(`linked bundle patch missing at ${patchPath}`);
    }
  } else {
    notes.push(`dependency is not a directory link (${spec ?? 'missing'}), skipped link check`);
  }
}

/** 3. Retire/uninstall mentions in the newest startup. */
const desktopLog = join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'dsh-tauri', 'logs', 'desktop.log');
try {
  const lines = readFileSync(desktopLog, 'utf8').split(/\r?\n/);
  let start = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/STARTUP_PHASE: name=(ensure_internal_plugins|ensure_preset_plugins)/.test(lines[i])) {
      start = i;
      break;
    }
  }
  const startup = lines.slice(start);
  const verdict = startup.filter((line) => /retir|orphan|DEPRECATED_PLUGIN_UNINSTALL|Uninstalling/i.test(line));
  const ourHits = verdict.filter((line) => line.includes(PACKAGE));
  if (ourHits.length === 0) {
    ok(`newest startup (${startup.length} log lines) retired no bundle named ${PACKAGE}`);
  } else {
    for (const line of ourHits) fail(`newest startup mentions ${PACKAGE}: ${line.trim().slice(0, 240)}`);
  }
  for (const line of verdict.filter((entry) => !entry.includes(PACKAGE))) {
    notes.push(`unrelated retire line: ${line.trim().slice(0, 200)}`);
  }
} catch (err) {
  notes.push(`desktop log unreadable (${err.message}); retire check skipped`);
}

for (const note of notes) console.log(`NOTE  ${note}`);
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks passed');
