/**
 * Write `fusion-preset/preset.plugins.json` from a shipped agent-preset patch.
 *
 * The bundle must mount the plugin table the running DSH actually ships: the
 * fork's `lib/preset/preset.json` was adapted for an older runtime and names
 * `@deepseek-ai/dsh-tool-executor-ptc`, which does not exist in 0.2.3-alpha.4,
 * so the preset composed but never became selectable.
 *
 * The shipped patch lives inside `core.asar`; extract it first (plain Node
 * cannot read an asar directory):
 *
 *   node scripts/extract-asar.mjs <core.asar> \
 *     node_modules/@deepseek-ai/dsh-web-app/presets/ptc.patch.yml /tmp/ptc.patch.yml
 *   node scripts/sync-preset-plugins.mjs /tmp/ptc.patch.yml --source "dsh-web-app@0.2.3-alpha.4 presets/ptc.patch.yml"
 *
 * Usage: node scripts/sync-preset-plugins.mjs <shipped.patch.yml> --source <label> [--check]
 * @module sync-preset-plugins
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = join(repoRoot, 'fusion-preset', 'preset.plugins.json');

const argv = process.argv.slice(2);
const inputPath = argv.find((arg) => !arg.startsWith('--'));
const sourceIndex = argv.indexOf('--source');
const sourceLabel = sourceIndex >= 0 ? argv[sourceIndex + 1] : 'shipped preset';
const check = argv.includes('--check');

if (!inputPath) {
  console.error('usage: node scripts/sync-preset-plugins.mjs <shipped.patch.yml> --source <label> [--check]');
  process.exit(2);
}

const jsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (data) => ({ __jsExpr: data }) });
const schema = yaml.DEFAULT_SCHEMA.extend([jsType]);
const text = readFileSync(resolve(inputPath), 'utf8');
const tree = yaml.load(text, { schema });
const rows = (Array.isArray(tree) ? tree : []).flatMap((entry) => entry.insert ?? []);
if (rows.length !== 1) {
  console.error(`expected one inserted row, found ${rows.length}`);
  process.exit(1);
}
const row = rows[0];
const plugins = row.config?.plugins;
if (!Array.isArray(plugins) || plugins.length === 0) {
  console.error('shipped patch carries no plugins');
  process.exit(1);
}
const personaIndex = plugins.findIndex((plugin) => plugin.id === 'persona');
if (personaIndex !== 0) {
  console.error(`first plugin is "${plugins[0]?.id}", expected persona`);
  process.exit(1);
}

const digest = createHash('sha256').update(text).digest('hex').slice(0, 16);
const document = {
  _source: sourceLabel,
  _sourceSha256: digest,
  _presetId: row.config?.id,
  _pluginCount: plugins.length,
  plugins,
};
const body = `${JSON.stringify(document, null, 2)}\n`;

if (check) {
  if (!existsSync(outputPath)) {
    console.error(`missing ${outputPath}`);
    process.exit(1);
  }
  if (readFileSync(outputPath, 'utf8') !== body) {
    console.error(`${outputPath} is stale; re-run node scripts/sync-preset-plugins.mjs ${inputPath} --source "${sourceLabel}"`);
    process.exit(1);
  }
  console.log(`preset plugin table matches ${sourceLabel} (${plugins.length} plugins, sha256 ${digest}…)`);
} else {
  writeFileSync(outputPath, body, 'utf8');
  console.log(`wrote ${outputPath} (${plugins.length} plugins from ${sourceLabel}, sha256 ${digest}…)`);
}
