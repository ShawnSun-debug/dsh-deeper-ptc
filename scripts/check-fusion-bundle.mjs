/**
 * Manifest and asset checks for the fusion preset bundle.
 *
 * The Plugin Manager checklist (references/host-plugin.md) and the agent-preset
 * declaration rules (references/compositions.md) are things a person can forget;
 * this turns them into a machine verdict:
 *   - `dsh.bundle.patch` exists and declares exactly one preset row,
 *   - the preset id uses lowercase letters, digits and hyphens, and plugin ids
 *     inside the table are unique,
 *   - `exports` exposes the icon and locale files and `files` ships them,
 *   - the icon is a small self-contained SVG with no script, image, style,
 *     foreignObject or text elements,
 *   - every locale file parses and carries a non-empty `meta.title` and
 *     `meta.description`.
 *
 * Usage: node scripts/check-fusion-bundle.mjs
 * @module check-fusion-bundle
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import { asarEntry, parseAsar } from './asar.mjs';

const SEMVER = String.raw`\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?`;
const COMPARATOR = new RegExp(`^(?:>=|<=|>|<|=|~|\\^)?${SEMVER}$`, 'u');
const HYPHEN_RANGE = new RegExp(`^${SEMVER}\\s+-\\s+${SEMVER}$`, 'u');
export const usableRange = range => typeof range === 'string' && range.length > 0
  && range.split('||').map(part => part.trim()).every(part => part !== '' && (HYPHEN_RANGE.test(part) || part.split(/\s+/u).every(token => COMPARATOR.test(token))));

function main() {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const bundleDir = join(repoRoot, 'fusion-preset');
  const failures = [];
  const ok = (message) => console.log(`PASS  ${message}`);
  const fail = (message) => {
    failures.push(message);
    console.log(`FAIL  ${message}`);
  };

  const manifest = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8'));

  if (manifest.dsh?.bundle?.patch) ok(`manifest declares bundle patch ${manifest.dsh.bundle.patch}`);
  else fail('manifest has no dsh.bundle.patch');

  const range = manifest.engines?.dsh;
  if (usableRange(range)) ok(`engines.dsh = ${range}`);
  else fail(`engines.dsh is not a usable SemVer range (${String(range)})`);

  /** 1. Patch file and its declaration. */
  const patchRel = (manifest.dsh?.bundle?.patch ?? './cordis.patch.yml').replace(/^\.\//, '');
  const patchPath = join(bundleDir, patchRel);
  if (!existsSync(patchPath)) {
    fail(`patch missing at ${patchRel}`);
  } else {
    const jsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (data) => ({ __jsExpr: data }) });
    const tree = yaml.load(readFileSync(patchPath, 'utf8'), { schema: yaml.DEFAULT_SCHEMA.extend([jsType]) });
    const rows = (Array.isArray(tree) ? tree : []).flatMap((entry) => entry.insert ?? []);
    if (rows.length !== 1) fail(`patch declares ${rows.length} rows, expected 1`);
    else {
      const row = rows[0];
      const id = row.config?.id;
      if (row.name === '@deepseek-ai/dsh-agent-preset') ok('row mounts @deepseek-ai/dsh-agent-preset');
      else fail(`row mounts ${row.name}`);
      if (typeof id === 'string' && /^[a-z0-9-]+$/.test(id)) ok(`preset id "${id}" matches the id rule`);
      else fail(`preset id ${JSON.stringify(id)} is not lowercase letters, digits and hyphens`);
      if (row.id === `preset-${id}`) ok(`row id follows preset-<id> convention (${row.id})`);
      else fail(`row id ${row.id} does not follow preset-${id}`);

      const plugins = row.config?.plugins ?? [];
      const ids = plugins.map((plugin) => plugin.id);
      const duplicates = ids.filter((value, index) => ids.indexOf(value) !== index);
      if (plugins.length > 0) ok(`declaration carries ${plugins.length} plugin entries`);
      else fail('declaration carries no plugin entries');
      if (duplicates.length === 0) ok('plugin ids are unique');
      else fail(`duplicate plugin ids: ${[...new Set(duplicates)].join(', ')}`);
      if (ids[0] === 'persona') ok('first plugin is the persona row');
      else fail(`first plugin is ${ids[0]}, expected persona`);

      /**
       * Every declared package must exist in the running installation. A table
       * adapted for another runtime once named `dsh-tool-executor-ptc`, which is
       * absent here: the preset composed but the roster showed it as unavailable.
       */
      const asarPath = process.env.DSH_CORE_ASAR
        ?? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'dsh-tauri', 'dependencies', 'dsh', 'core.asar');
      if (!existsSync(asarPath)) {
        console.log(`NOTE  no core.asar at ${asarPath}; package-existence check skipped`);
      } else {
        const { header } = parseAsar(readFileSync(asarPath));
        const lookup = path => asarEntry(header, path);
        const missing = [];
        for (const plugin of plugins) {
          if (plugin.name === 'cordis:group' || plugin.name.startsWith('cordis:')) continue;
          const root = plugin.name.startsWith('@') ? plugin.name.split('/').slice(0, 2).join('/') : plugin.name.split('/')[0];
          if (!lookup(`node_modules/${root}/package.json`)) missing.push(root);
        }
        if (missing.length === 0) ok(`every declared package exists in ${asarPath.split(/[\\/]/).slice(-3).join('/')}`);
        else fail(`packages not installed in the running DSH: ${[...new Set(missing)].join(', ')}`);
      }
    }
  }

  /** 2. Exports and shipped files. */
  for (const key of ['./icon', './locale/*.json', `./${patchRel}`]) {
    if (manifest.exports?.[key]) ok(`exports ${key}`);
    else fail(`exports is missing ${key}`);
  }
  const files = manifest.files ?? [];
  for (const needed of [patchRel, 'locale/*.json', 'icon.svg', 'README.md']) {
    if (files.includes(needed)) ok(`files ships ${needed}`);
    else fail(`files is missing ${needed}`);
  }

  /** 3. Icon. */
  const iconPath = join(bundleDir, 'icon.svg');
  if (!existsSync(iconPath)) {
    fail('icon.svg is missing');
  } else {
    const bytes = statSync(iconPath).size;
    const svg = readFileSync(iconPath, 'utf8');
    if (bytes <= 256 * 1024) ok(`icon is ${bytes} bytes (limit 256 KiB)`);
    else fail(`icon is ${bytes} bytes, over the 256 KiB limit`);
    if (/^<svg[\s>]/m.test(svg.trimStart())) ok('icon is an SVG document');
    else fail('icon does not start with <svg');
    if (/viewBox="0 0 36 36"/.test(svg)) ok('icon uses the 36×36 viewBox');
    else fail('icon does not declare viewBox="0 0 36 36"');
    const banned = ['<script', '<image', '<style', '<foreignObject', '<text', 'javascript:'];
    const found = banned.filter((token) => svg.includes(token));
    if (found.length === 0) ok('icon has no script, image, style, foreignObject or text element');
    else fail(`icon contains disallowed elements: ${found.join(', ')}`);
  }

  /** 4. Locales. */
  const localeDir = join(bundleDir, 'locale');
  const localeFiles = existsSync(localeDir) ? readdirSync(localeDir).filter((name) => name.endsWith('.json')) : [];
  if (localeFiles.includes('en.json') && localeFiles.includes('zh.json')) ok('locale has en.json and zh.json');
  else fail(`locale files are ${localeFiles.join(', ') || 'none'}`);
  for (const name of localeFiles) {
    const data = JSON.parse(readFileSync(join(localeDir, name), 'utf8'));
    const title = data.meta?.title;
    const description = data.meta?.description;
    if (typeof title === 'string' && title.trim().length > 0) ok(`${name} has meta.title`);
    else fail(`${name} has no meta.title`);
    if (typeof description === 'string' && description.trim().length > 20) ok(`${name} has a substantive meta.description`);
    else fail(`${name} has no substantive meta.description`);
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log(`\nall checks passed (${localeFiles.length} locales, ${files.length} shipped paths)`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
