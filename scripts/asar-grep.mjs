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

const [archivePath, needle, ...rest] = process.argv.slice(2);

if (!archivePath || !needle) {
  console.error('usage: node scripts/asar-grep.mjs <archive> <literal> [--all] | --show <path> [limit]');
  process.exit(2);
}

const buf = readFileSync(archivePath);
const headerPickleSize = buf.readUInt32LE(4);
const jsonLength = buf.readUInt32LE(12);
const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonLength));
const dataBase = 8 + headerPickleSize;

function* walk(node, prefix = '') {
  for (const [name, entry] of Object.entries(node.files ?? {})) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry.files) yield* walk(entry, path);
    else yield { path, entry };
  }
}

if (needle === '--show') {
  const wanted = rest[0]?.replace(/^\/+/, '');
  const limit = Number(rest[1] ?? 0);
  for (const { path, entry } of walk(header)) {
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
for (const { path, entry } of walk(header)) {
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
