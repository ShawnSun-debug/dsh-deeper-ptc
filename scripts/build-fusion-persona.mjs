// Build the persona document the plugin loads from the readable source it is reviewed in.
//
//   node scripts/build-fusion-persona.mjs            rewrite lib/preset/persona-fusion.json
//   node scripts/build-fusion-persona.mjs --check    compare only (exit 1 on a difference)
//
// The Markdown is the source of truth: prose is reviewed and diffed there, and this step only splits
// it at the two markers. A test runs the same comparison, so the shipped document cannot drift.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE = new URL('../docs/fusion-persona.zh.md', import.meta.url);
const TARGET = new URL('../lib/preset/persona-fusion.json', import.meta.url);
const PREFIX_MARK = '<!-- persona-prefix -->';
const SUFFIX_MARK = '<!-- persona-suffix -->';

export function splitPersona(markdown) {
  const prefixAt = markdown.indexOf(PREFIX_MARK);
  const suffixAt = markdown.indexOf(SUFFIX_MARK);
  if (prefixAt < 0 || suffixAt < 0 || suffixAt < prefixAt) throw new Error('the persona source is missing its prefix/suffix markers');
  const prefix = markdown.slice(prefixAt + PREFIX_MARK.length, suffixAt).trim();
  const suffix = markdown.slice(suffixAt + SUFFIX_MARK.length).trim();
  if (prefix.length === 0) throw new Error('the persona source has an empty prefix');
  if (!suffix.startsWith('## ')) throw new Error('the persona source suffix must start with a section heading');
  return { prefix, suffix };
}

export function buildPersona() {
  return splitPersona(readFileSync(SOURCE, 'utf8'));
}

export function renderPersona(persona) {
  return `${JSON.stringify({ prefix: persona.prefix, suffix: persona.suffix }, null, 2)}\n`;
}

const entry = process.argv[1] ? fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file:///${process.argv[1].replace(/\\/gu, '/')}`)) : false;
if (entry) {
  const wanted = renderPersona(buildPersona());
  const check = process.argv.includes('--check');
  let current = '';
  try { current = readFileSync(TARGET, 'utf8'); } catch { /* first build */ }
  if (check) {
    if (current !== wanted) { console.error('persona-fusion.json is out of date: run node scripts/build-fusion-persona.mjs'); process.exit(1); }
    console.log('persona-fusion.json matches docs/fusion-persona.zh.md');
  } else {
    writeFileSync(TARGET, wanted, 'utf8');
    console.log(`wrote ${TARGET.pathname.slice(1)} (${wanted.length} bytes)`);
  }
}
