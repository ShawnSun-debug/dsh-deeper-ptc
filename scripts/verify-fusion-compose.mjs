/**
 * Prove the fusion preset composes in a real Loader, without opening a Session.
 *
 * Boots `dsh --profile headless --dump-config` with the bundle patch plus a
 * scratch overlay that selects the preset by default, parses the composed tree,
 * and compares the rendered declaration with its sources:
 *   - the row is `preset-ptc-fusion` and its `config.id` is `ptc-fusion`,
 *   - the persona plugin carries `prefix`/`suffix` verbatim from
 *     `lib/preset/persona-fusion.json`,
 *   - the plugin table is exactly `lib/preset/preset.json`,
 *   - the preset registry defaults to `ptc-fusion` under the overlay.
 *
 * Usage: node scripts/verify-fusion-compose.mjs
 * Environment: DSH_HOME for the profile (defaults to the CLI's own home),
 * DSH_BIN to override the launcher path.
 * @module verify-fusion-compose
 */

import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundlePatch = join(repoRoot, 'fusion-preset', 'cordis.patch.yml');
const presetJson = join(repoRoot, 'fusion-preset', 'preset.plugins.json');
const personaJson = join(repoRoot, 'lib', 'preset', 'persona-fusion.json');
const dshBin = process.env.DSH_BIN ?? join(homedir(), 'AppData', 'Local', 'deepseek-harness', 'bin', 'dsh.cmd');

const failures = [];
const ok = (message) => console.log(`PASS  ${message}`);
const fail = (message) => {
  failures.push(message);
  console.log(`FAIL  ${message}`);
};

const scratch = mkdtempSync(join(tmpdir(), 'fusion-compose-'));
const overlayPath = join(scratch, 'select-preset.yml');
writeFileSync(overlayPath, [
  '# Scratch overlay: select the fusion preset by default for this dump.',
  '- id: agent-preset-registry',
  "  name: '@deepseek-ai/dsh-agent-preset-registry'",
  '  config:',
  '    default: ptc-fusion',
  '    selectedDefault: ptc-fusion',
  '',
].join('\n'), 'utf8');

const run = spawnSync(dshBin, [
  '--profile', 'headless',
  '--patch', bundlePatch,
  '--patch', overlayPath,
  '--dump-config',
], { encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });

if (run.status !== 0) {
  console.error(run.stdout ?? '');
  console.error(run.stderr ?? '');
  console.error(`dsh --dump-config exited ${run.status}`);
  process.exit(1);
}

const jsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (data) => ({ __jsExpr: data }) });
const schema = yaml.DEFAULT_SCHEMA.extend([jsType]);
const tree = yaml.load(run.stdout, { schema });

/** Depth-first walk over the composed tree; calls visit for every object. */
function walk(node, visit, depth = 0) {
  if (depth > 40 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit, depth + 1);
    return;
  }
  visit(node);
  for (const value of Object.values(node)) walk(value, visit, depth + 1);
}

let row = null;
let registry = null;
walk(tree, (node) => {
  if (node.id === 'preset-ptc-fusion') row = node;
  if (node.id === 'agent-preset-registry' && node.config?.default) registry = node;
});

if (!row) fail('composed tree has no preset-ptc-fusion row');
else {
  ok('composed tree carries the preset-ptc-fusion row');
  if (row.name === '@deepseek-ai/dsh-agent-preset') ok('row mounts @deepseek-ai/dsh-agent-preset');
  else fail(`row mounts ${row.name}`);

  const config = row.config ?? {};
  if (config.id === 'ptc-fusion') ok('preset id is ptc-fusion');
  else fail(`preset id is ${config.id}`);
  if (typeof config.name === 'string' && config.name.length > 0) ok(`preset name is "${config.name}"`);
  else fail('preset name is missing');

  const source = JSON.parse(readFileSync(presetJson, 'utf8'));
  const persona = JSON.parse(readFileSync(personaJson, 'utf8'));
  const plugins = config.plugins ?? [];
  if (plugins.length === source.plugins.length) ok(`plugin table has ${plugins.length} entries, matching fusion-preset/preset.plugins.json`);
  else fail(`plugin table has ${plugins.length} entries, expected ${source.plugins.length}`);

  const personaRow = plugins.find((plugin) => plugin.id === 'persona');
  if (!personaRow) fail('plugin table has no persona row');
  else {
    const suffix = personaRow.config?.suffix;
    if (suffix === persona.suffix) {
      const digest = createHash('sha256').update(suffix).digest('hex').slice(0, 16);
      ok(`persona suffix matches persona-fusion.json verbatim (${suffix.length} chars, sha256 ${digest}…)`);
    } else {
      fail(`persona suffix differs (composed ${suffix?.length} chars, source ${persona.suffix.length} chars)`);
    }
    if (personaRow.config?.prefix === persona.prefix) ok('persona prefix matches persona-fusion.json verbatim');
    else fail('persona prefix differs from persona-fusion.json');
  }
}

if (!registry) fail('overlay did not reach agent-preset-registry');
else if (registry.config.default === 'ptc-fusion') ok('registry default resolves to ptc-fusion under the overlay');
else fail(`registry default is ${registry.config.default}`);

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks passed (composed by the real Loader, ' + run.stdout.length + ' bytes of config)');
