/**
 * Rename the Deeper PTC kernel into the standalone `dsh-fusion` package.
 *
 * The kernel was written as `dsh-deeper-ptc-mode` with `deeper-ptc` / `Deeper PTC`
 * identifiers everywhere. Copying it by hand always misses a name, so the
 * rename is one table, applied by this script:
 *
 *   node scripts/rename-to-fusion.mjs                 dry run: report every change
 *   node scripts/rename-to-fusion.mjs --write         apply, then rewrite
 *   node scripts/rename-to-fusion.mjs --write --in-place
 *
 * Default output is a new tree under `build/fusion/`; `--in-place` rewrites the
 * repository instead (use it only after the dry run is reviewed).
 *
 * Ordering matters: package specifiers first, then the bare ids, then prose,
 * so `dsh-deeper-ptc-mode` never gets rewritten as `dsh-fusion` in two passes.
 *
 * Binary, lockfile, node_modules and .git are skipped. `evidence/` and
 * `docs/fusion-persona.zh.md` are prose records and are skipped too.
 * @module rename-to-fusion
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1');
const write = process.argv.includes('--write');
const inPlace = process.argv.includes('--in-place');
const outRoot = join(root, 'build', 'fusion');

/** Longest specifier first: `dsh-deeper-ptc-mode` must win over `deeper-ptc`. */
const RULES = [
  ['dsh-deeper-ptc-tui', 'dsh-deeper-ptc-tui'],
  ['dsh-deeper-ptc-mode', 'dsh-deeper-ptc-mode'],
  ['Deeper PTC', 'Deeper PTC'],
  ['Deeper PTC', 'Deeper PTC'],
  ['deeper-ptc', 'deeper-ptc'],
  ['DEEPER_PTC', 'DEEPER_PTC'],
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'evidence']);
const SKIP_FILES = new Set(['pnpm-lock.yaml', 'package-lock.json']);
const TEXT = /\.(mjs|cjs|js|json|yml|yaml|md|txt|ts|html|css|svg)$/u;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) yield* walk(path);
    else if (TEXT.test(name) && !SKIP_FILES.has(name)) yield path;
  }
}

const counts = new Map();
const touched = [];
let totalHits = 0;

for (const file of walk(root)) {
  const rel = relative(root, file).split(sep).join('/');
  if (rel === 'docs/fusion-persona.zh.md') continue;
  let text = readFileSync(file, 'utf8');
  const original = text;
  let hits = 0;
  for (const [from, to] of RULES) {
    const parts = text.split(from);
    if (parts.length === 1) continue;
    hits += parts.length - 1;
    text = parts.join(to);
    counts.set(from, (counts.get(from) ?? 0) + parts.length - 1);
  }
  if (text === original) continue;
  touched.push({ rel, hits });
  totalHits += hits;
  if (write) {
    const target = inPlace ? file : join(outRoot, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

console.log(write ? 'APPLIED' : 'DRY RUN');
for (const [from, to] of RULES) console.log(`  ${from} -> ${to}: ${counts.get(from) ?? 0}`);
console.log(`  files: ${touched.length}, occurrences: ${totalHits}`);
if (write) console.log(`  output: ${inPlace ? root : outRoot}`);

const top = touched.sort((a, b) => b.hits - a.hits).slice(0, 15);
for (const row of top) console.log(`  ${row.hits}\t${row.rel}`);
