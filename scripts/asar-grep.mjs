/**
 * Search the unpacked text of an Electron asar archive for a literal string.
 *
 * The archive itself is simple:
 *   [uint32 4][uint32 headerPickleSize][uint32 jsonLength][json header][data]
 *
 * Usage:
 *   node scripts/asar-grep.mjs <archive> <literal> [--all]
 *   node scripts/asar-grep.mjs <archive> --show <path> [limit]
 *
 * --all prints every hit (default: first 20). --show prints one file's text.
 * @module asar-grep
 */

import { readFileSync } from 'node:fs';
import { parseAsar, walkAsar } from './asar.mjs';

const [archivePath, needle, ...rest] = process.argv.slice(2);

if (!archivePath || !needle) {
  console.error('usage: node scripts/asar-grep.mjs <archive> <literal> [--all] | --show <path> [limit]');
  process.exit(2);
}

const buf = readFileSync(archivePath);
const { header, dataBase } = parseAsar(buf);

if (needle === '--show') {
  const wanted = rest[0]?.replace(/^\/+/, '');
  const limit = Number(rest[1] ?? 0);
  for (const { path, entry } of walkAsar(header)) {
    if (path !== wanted) continue;
    const text = buf.toString('utf8', dataBase + Number(entry.offset), dataBase + Number(entry.offset) + entry.size);
    process.stdout.write(limit > 0 ? text.split('\n').slice(0, limit).join('\n') : text);
    process.exit(0);
  }
  console.error('not found: ' + wanted);
  process.exit(1);
}

const all = rest.includes('--all');
const max = all ? Infinity : 20;
let hits = 0;
  for (const { path, entry } of walkAsar(header)) {
  if (!/\.(js|mjs|cjs|json|yml|yaml|md|ts)$/u.test(path)) continue;
  const start = dataBase + Number(entry.offset);
  const text = buf.toString('utf8', start, start + entry.size);
  let at = text.indexOf(needle);
  while (at !== -1) {
    const line = text.slice(0, at).split('\n').length;
    const excerpt = text.slice(Math.max(0, at - 120), at + 200).replace(/\n/g, ' ⏎ ');
    console.log(`${path}:${line}  ${excerpt}`);
    if (++hits >= max) process.exit(0);
    at = text.indexOf(needle, at + 1);
  }
}
console.log(`hits: ${hits}`);
