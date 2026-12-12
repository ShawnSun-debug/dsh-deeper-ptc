// Record what one installed Harness exposes on the surface the compatibility layer reads.
//
//   node scripts/host-fixture.mjs --host <npm prefix> --version <label> --out <fixture.json>
//
// The fixture keeps, for each host package this plugin names, its version, its export subpaths and the
// symbols its entry module exports. A test can then answer offline: would the record writer resolve on
// this host, and from which package? Add a package here only when the plugin starts naming it.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Packages whose API this plugin calls (or may fall back to); the fixture stays on this surface. */
export const COMPAT_SURFACE = [
  '@deepseek-ai/dsh-session',
  '@deepseek-ai/dsh-session-store',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-scope',
  '@deepseek-ai/dsh-skill',
  '@deepseek-ai/schemastery',
];

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--host') options.host = value();
    else if (arg === '--version') options.version = value();
    else if (arg === '--out') options.out = value();
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.host || !options.version || !options.out) throw new Error('--host, --version and --out are required');
  return options;
}

/** The names an ES module entry exports, from its export clauses and declarations. */
export function exportedSymbols(text) {
  const names = new Set();
  for (const match of text.matchAll(/export\s*\{([^}]*)\}/gu)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/u).pop()?.trim();
      if (name) names.add(name);
    }
  }
  for (const match of text.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/gu)) names.add(match[1]);
  for (const match of text.matchAll(/export\s+(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/gu)) names.add(match[1]);
  for (const match of text.matchAll(/export\s+default\s+([A-Za-z0-9_$]+)/gu)) names.add(match[1]);
  return [...names].sort();
}

const options = parseArgs(process.argv.slice(2));
const scope = join(options.host, 'node_modules', '@deepseek-ai');
const packages = {};
for (const specifier of COMPAT_SURFACE) {
  const name = specifier.slice('@deepseek-ai/'.length);
  const dir = join(scope, name);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) { packages[specifier] = null; continue; }
  let manifest;
  try { manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); } catch { packages[specifier] = null; continue; }
  const entry = manifest.exports?.['.'] ?? manifest.exports;
  const main = typeof entry === 'string' ? entry : entry?.default ?? manifest.main ?? 'index.js';
  let symbols = [];
  try { symbols = exportedSymbols(readFileSync(join(dir, main), 'utf8')); } catch { /* minified or missing */ }
  packages[specifier] = {
    version: manifest.version ?? null,
    exports: manifest.exports === undefined ? ['*'] : Object.keys(manifest.exports).sort(),
    symbols,
  };
}
const fixture = { host: options.version, generatedFrom: options.host, packages };
writeFileSync(options.out, JSON.stringify(fixture, null, 2));
const present = Object.values(packages).filter(Boolean).length;
console.log(`${present}/${COMPAT_SURFACE.length} package(s) present -> ${options.out}`);
