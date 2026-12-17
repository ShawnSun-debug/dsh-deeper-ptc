/**
 * Extract a file from an Electron asar archive with plain Node.
 *
 * A packaged DSH keeps its bundles inside `core.asar`, which only Electron can
 * read as a directory. The archive itself is simple:
 *
 *   [uint32 4][uint32 headerPickleSize][uint32 jsonLength][json header][data]
 *
 * File data starts at `8 + headerPickleSize`, and each header entry's `offset`
 * is relative to that base. This script exists so the preset-sync workflow is
 * reproducible without installing an asar tool:
 *
 *   node scripts/extract-asar.mjs <core.asar> \
 *     node_modules/@deepseek-ai/dsh-web-app/presets/ptc.patch.yml out/ptc.patch.yml
 *   node scripts/extract-asar.mjs <core.asar> --list node_modules/@deepseek-ai/dsh-tool
 *
 * Usage:
 *   node scripts/extract-asar.mjs <archive> --read <path> [outFile]
 *   node scripts/extract-asar.mjs <archive> --list <prefix>
 *   node scripts/extract-asar.mjs <archive> --has <path>
 * @module extract-asar
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { parseAsar, walkAsar } from './asar.mjs';

const [archivePath, mode, target, outFile] = process.argv.slice(2);

if (!archivePath || !mode) {
  console.error('usage: node scripts/extract-asar.mjs <archive> --read <path> [outFile] | --list <prefix> | --has <path>');
  process.exit(2);
}

const buf = readFileSync(archivePath);
const { header, dataBase } = parseAsar(buf);

const wanted = (target ?? '').replace(/^\/+/, '');

if (mode === '--list') {
  let count = 0;
  for (const { path, entry } of walkAsar(header)) {
    if (wanted && !path.startsWith(wanted)) continue;
    console.log(`${entry.size}\t${path}`);
    count += 1;
    if (count >= 500) {
      console.log('... more entries omitted; narrow the prefix');
      break;
    }
  }
  if (count === 0) {
    console.error(`no entry under ${wanted || '(root)'}`);
    process.exit(1);
  }
} else if (mode === '--has') {
  for (const { path } of walkAsar(header)) {
    if (path === wanted) {
      console.log(`present: ${wanted}`);
      process.exit(0);
    }
  }
  console.error(`absent: ${wanted}`);
  process.exit(1);
} else if (mode === '--read') {
  let found = null;
  for (const item of walkAsar(header)) {
    if (item.path === wanted) {
      found = item;
      break;
    }
  }
  if (!found) {
    console.error(`not found: ${wanted}`);
    process.exit(1);
  }
  if (found.entry.unpacked) {
    console.error(`entry is unpacked; read it from the archive's .unpacked sibling`);
    process.exit(1);
  }
  const start = dataBase + Number(found.entry.offset);
  const bytes = buf.subarray(start, start + found.entry.size);
  if (outFile) {
    writeFileSync(outFile, bytes);
    console.log(`wrote ${outFile} (${bytes.length} bytes)`);
  } else {
    process.stdout.write(bytes);
  }
} else {
  console.error(`unknown mode ${mode}`);
  process.exit(2);
}
