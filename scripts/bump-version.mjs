// Release version bumper: one command updates every file that names the package version.
//
//   node scripts/bump-version.mjs <x.y.z> [--dry-run] [--root <dir>]
//   node scripts/bump-version.mjs --check [--root <dir>]
//
// JSON files are edited per field (never re-serialized), so package-lock.json entries such as
// js-tokens@4.0.0 are untouched. Each write goes to a temporary file beside the target and is renamed
// over it; if a rename fails, the files already renamed are restored.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION_FILES = Object.freeze([
  'package.json', 'package-lock.json', 'tui/package.json', 'tui/dsh-plugin.json', 'README.md', 'README.zh.md', 'tui/README.md',
]);

const README_FILES = Object.freeze(['README.md', 'README.zh.md', 'tui/README.md']);
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
const JSON_WS = /\s/u;

function escapeRegExp(text) {
  return text.replace(/[.*+?^?$()|[\]{}\\]/gu, '\\$&');
}

function assertVersion(version, label = 'version') {
  if (typeof version !== 'string' || !SEMVER.test(version)) {
    throw new Error(label + ' must be x.y.z (got ' + JSON.stringify(version) + ')');
  }
  return version;
}

// Offsets of every string value in a JSON document, keyed by its path, so a single field can be
// rewritten without re-serializing the rest of the file.
function jsonStringRanges(text) {
  const ranges = new Map();
  let at = 0;
  const fail = what => { throw new Error('unsupported JSON layout: ' + what + ' at offset ' + at); };
  const skip = () => { while (at < text.length && JSON_WS.test(text[at])) at += 1; };
  const readString = () => {
    if (text[at] !== '"') fail('expected a string');
    const start = at;
    at += 1;
    while (at < text.length) {
      const ch = text[at];
      if (ch === '\\') { at += 2; continue; }
      at += 1;
      if (ch === '"') return text.slice(start, at);
      if (ch === '\n' || ch === '\r') fail('unterminated string');
    }
    return fail('unterminated string');
  };
  const readValue = path => {
    skip();
    const ch = text[at];
    if (ch === '"') {
      const start = at;
      readString();
      ranges.set(JSON.stringify(path), { start: start + 1, end: at - 1 });
      return;
    }
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      at += 1;
      skip();
      if (text[at] === close) { at += 1; return; }
      let index = 0;
      for (;;) {
        skip();
        if (ch === '{') {
          const key = JSON.parse(readString());
          skip();
          if (text[at] !== ':') fail('expected ":"');
          at += 1;
          readValue(path.concat([key]));
        } else {
          readValue(path.concat([index]));
          index += 1;
        }
        skip();
        if (text[at] === ',') { at += 1; continue; }
        if (text[at] === close) { at += 1; return; }
        fail('expected "," or "' + close + '"');
      }
    }
    if (ch === 't' || ch === 'f' || ch === 'n') {
      while (at < text.length && /[a-z]/u.test(text[at])) at += 1;
      return;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      while (at < text.length && /[-+0-9.eE]/u.test(text[at])) at += 1;
      return;
    }
    fail('unexpected token');
  };
  readValue([]);
  skip();
  if (at !== text.length) fail('trailing content');
  return ranges;
}

function setJsonString(text, path, nextValue) {
  const ranges = jsonStringRanges(text);
  const range = ranges.get(JSON.stringify(path));
  if (!range) throw new Error('missing string field ' + path.join('.'));
  const previous = JSON.parse('"' + text.slice(range.start, range.end) + '"');
  const encoded = JSON.stringify(nextValue).slice(1, -1);
  return { text: text.slice(0, range.start) + encoded + text.slice(range.end), previous };
}

function readText(rootDir, file) {
  return readFileSync(join(rootDir, file), 'utf8');
}

function planVersionSync(rootDir, nextVersion) {
  assertVersion(nextVersion);
  const packageText = readText(rootDir, 'package.json');
  const fromVersion = assertVersion(JSON.parse(packageText).version, 'package.json version');
  const toTui = nextVersion + '-tui';
  const files = [];

  {
    const changed = setJsonString(packageText, ['version'], nextVersion);
    files.push({
      file: 'package.json', before: packageText, after: changed.text,
      changes: changed.previous === nextVersion ? [] : [{ field: 'version', from: changed.previous, to: nextVersion }],
    });
  }
  {
    const before = readText(rootDir, 'package-lock.json');
    const top = setJsonString(before, ['version'], nextVersion);
    const rootPackage = setJsonString(top.text, ['packages', '', 'version'], nextVersion);
    const changes = [];
    if (top.previous !== nextVersion) changes.push({ field: 'version', from: top.previous, to: nextVersion });
    if (rootPackage.previous !== nextVersion) changes.push({ field: 'packages[""].version', from: rootPackage.previous, to: nextVersion });
    files.push({ file: 'package-lock.json', before, after: rootPackage.text, changes });
  }
  {
    const before = readText(rootDir, 'tui/package.json');
    const version = setJsonString(before, ['version'], toTui);
    const dependency = setJsonString(version.text, ['dependencies', 'dsh-deeper-ptc'], nextVersion);
    const changes = [];
    if (version.previous !== toTui) changes.push({ field: 'version', from: version.previous, to: toTui });
    if (dependency.previous !== nextVersion) changes.push({ field: 'dependencies.dsh-deeper-ptc', from: dependency.previous, to: nextVersion });
    files.push({ file: 'tui/package.json', before, after: dependency.text, changes });
  }
  {
    const before = readText(rootDir, 'tui/dsh-plugin.json');
    const version = setJsonString(before, ['version'], toTui);
    files.push({
      file: 'tui/dsh-plugin.json', before, after: version.text,
      changes: version.previous === toTui ? [] : [{ field: 'version', from: version.previous, to: toTui }],
    });
  }

  const readmePattern = new RegExp('(?<![0-9.])' + escapeRegExp(fromVersion) + '(?:-tui(?![A-Za-z0-9]))?(?![0-9]|\\.\\d)', 'gu');
  for (const file of README_FILES) {
    const before = readText(rootDir, file);
    const matches = before.match(readmePattern) ?? [];
    const after = before.replace(readmePattern, match => match === fromVersion + '-tui' ? toTui : nextVersion);
    files.push({
      file, before, after,
      changes: after === before ? [] : [{ field: 'versions', count: matches.length, from: fromVersion, to: nextVersion }],
    });
  }
  return { fromVersion, toVersion: nextVersion, files };
}

function writeFilesAtomically(rootDir, files) {
  const pending = files.filter(file => file.after !== file.before);
  if (pending.length === 0) return [];
  const staged = [];
  try {
    for (const file of pending) {
      const target = join(rootDir, file.file);
      const temp = join(dirname(target), '.' + basename(target) + '.' + process.pid + '.' + staged.length + '.tmp');
      writeFileSync(temp, file.after, 'utf8');
      staged.push({ ...file, target, temp });
    }
  } catch (error) {
    for (const file of staged) rmSync(file.temp, { force: true });
    throw error;
  }
  const renamed = [];
  try {
    for (const file of staged) {
      renameSync(file.temp, file.target);
      renamed.push(file);
    }
  } catch (error) {
    for (const file of renamed) writeFileSync(file.target, file.before, 'utf8');
    for (const file of staged) rmSync(file.temp, { force: true });
    throw error;
  }
  return pending.map(file => file.file);
}

/**
 * Update the seven version files under rootDir to nextVersion (package.json drives the old version).
 * @returns {{ ok: boolean, dryRun: boolean, from: string, to: string, files: Array<{ file: string, changed: boolean, changes: Array<object> }>, written: string[] }}
 */
export function syncVersionFiles(rootDir, nextVersion, { dryRun = false } = {}) {
  const root = resolve(rootDir);
  const plan = planVersionSync(root, nextVersion);
  const written = dryRun ? [] : writeFilesAtomically(root, plan.files);
  return {
    ok: true,
    dryRun: Boolean(dryRun),
    from: plan.fromVersion,
    to: nextVersion,
    files: plan.files.map(({ file, changes }) => ({ file, changed: changes.length > 0, changes })),
    written,
  };
}

function readJson(rootDir, file, problems) {
  try {
    return JSON.parse(readText(rootDir, file));
  } catch (error) {
    problems.push({ file, message: 'cannot read JSON: ' + error.message });
    return undefined;
  }
}

/**
 * Check the seven version files against package.json and require a CHANGELOG heading for its version.
 * @returns {{ ok: boolean, version: string | undefined, problems: Array<{ file: string, message: string }> }}
 */
export function checkVersionSync(rootDir) {
  const root = resolve(rootDir);
  const problems = [];
  const packageJson = readJson(root, 'package.json', problems);
  const version = packageJson?.version;
  if (typeof version !== 'string' || !SEMVER.test(version)) {
    problems.push({ file: 'package.json', message: 'version ' + JSON.stringify(version) + ' is not x.y.z' });
    return { ok: false, version, problems };
  }
  const tuiVersion = version + '-tui';
  const expect = (file, actual, wanted, field) => {
    if (actual !== wanted) problems.push({ file, message: field + ' is ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(wanted) });
  };

  const lock = readJson(root, 'package-lock.json', problems);
  if (lock) {
    expect('package-lock.json', lock.version, version, 'version');
    expect('package-lock.json', lock.packages?.['']?.version, version, 'packages[""].version');
  }
  const tuiPackage = readJson(root, 'tui/package.json', problems);
  if (tuiPackage) {
    expect('tui/package.json', tuiPackage.version, tuiVersion, 'version');
    expect('tui/package.json', tuiPackage.dependencies?.['dsh-deeper-ptc'], version, 'dependencies["dsh-deeper-ptc"]');
  }
  const tuiPlugin = readJson(root, 'tui/dsh-plugin.json', problems);
  if (tuiPlugin) expect('tui/dsh-plugin.json', tuiPlugin.version, tuiVersion, 'version');

  const readmes = {};
  for (const file of README_FILES) {
    try { readmes[file] = readText(root, file); }
    catch (error) { problems.push({ file, message: 'cannot read: ' + error.message }); }
  }
  for (const file of ['README.md', 'README.zh.md']) {
    const text = readmes[file];
    if (text === undefined) continue;
    const header = /\*\*([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)\*\*/u.exec(text);
    if (!header) problems.push({ file, message: 'missing **' + version + '** header' });
    else expect(file, header[1], version, 'header version');
    if (!text.includes('dsh-deeper-ptc@' + version)) problems.push({ file, message: 'missing install target dsh-deeper-ptc@' + version });
    if (!text.includes(tuiVersion)) problems.push({ file, message: 'missing TUI version ' + tuiVersion });
  }
  const tuiReadme = readmes['tui/README.md'];
  if (tuiReadme !== undefined) {
    const row = (name, wanted) => new RegExp('\\|\\s*' + escapeRegExp(name) + '\\s*\\|\\s*' + escapeRegExp(wanted) + '\\s*\\|', 'u').test(tuiReadme);
    if (!row('dsh-deeper-ptc', version)) problems.push({ file: 'tui/README.md', message: 'version table row for dsh-deeper-ptc should read ' + version });
    if (!row('dsh-deeper-ptc-tui', tuiVersion)) problems.push({ file: 'tui/README.md', message: 'version table row for dsh-deeper-ptc-tui should read ' + tuiVersion });
    if (!tuiReadme.includes('## ' + tuiVersion)) problems.push({ file: 'tui/README.md', message: 'missing heading ## ' + tuiVersion });
    if (!tuiReadme.includes('dsh-deeper-ptc@' + version)) problems.push({ file: 'tui/README.md', message: 'missing dsh-deeper-ptc@' + version });
    if (!tuiReadme.includes('dsh-deeper-ptc-tui@' + tuiVersion)) problems.push({ file: 'tui/README.md', message: 'missing dsh-deeper-ptc-tui@' + tuiVersion });
  }
  for (const [file, text] of Object.entries(readmes)) {
    for (const match of text.matchAll(/dsh-deeper-ptc-tui@([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?)/gu)) {
      expect(file, match[1], tuiVersion, 'dsh-deeper-ptc-tui@version');
    }
    for (const match of text.matchAll(/dsh-deeper-ptc@([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?)/gu)) {
      expect(file, match[1], version, 'dsh-deeper-ptc@version');
    }
  }

  try {
    const changelog = readText(root, 'CHANGELOG.md');
    if (!changelog.includes('## ' + version + ' — ')) problems.push({ file: 'CHANGELOG.md', message: 'missing release heading "## ' + version + ' — "' });
  } catch (error) {
    problems.push({ file: 'CHANGELOG.md', message: 'cannot read: ' + error.message });
  }
  return { ok: problems.length === 0, version, problems };
}

function usage() {
  return [
    'Usage:',
    '  node scripts/bump-version.mjs <x.y.z> [--dry-run] [--root <dir>]',
    '  node scripts/bump-version.mjs --check [--root <dir>]',
  ].join('\n');
}

function summaryLine(entry) {
  if (!entry.changed) return '  ' + entry.file + ': unchanged';
  const parts = entry.changes.map(change => change.field === 'versions'
    ? change.count + ' occurrence(s): ' + change.from + ' -> ' + change.to
    : change.field + ': ' + change.from + ' -> ' + change.to);
  return '  ' + entry.file + ': ' + parts.join('; ');
}

function runCli(argv) {
  const args = argv.slice(2);
  let dryRun = false;
  let check = false;
  let rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let version;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--check') check = true;
    else if (arg === '--root') {
      const next = args[index + 1];
      if (!next) { console.error('--root needs a directory'); return 1; }
      rootDir = resolve(next);
      index += 1;
    } else if (arg === '--help' || arg === '-h') { console.log(usage()); return 0; }
    else if (arg.startsWith('--')) { console.error('Unknown option: ' + arg + '\n' + usage()); return 1; }
    else if (version === undefined) version = arg;
    else { console.error('Unexpected argument: ' + arg + '\n' + usage()); return 1; }
  }
  if (check) {
    if (version !== undefined || dryRun) { console.error('--check takes no version and no --dry-run'); return 1; }
    const report = checkVersionSync(rootDir);
    if (report.ok) {
      console.log('OK: version files match ' + report.version + ', and CHANGELOG.md has "## ' + report.version + ' — "');
      return 0;
    }
    console.log('Version sync check failed for ' + (report.version ?? '(unreadable package.json)') + ':');
    for (const problem of report.problems) console.log('  ' + problem.file + ': ' + problem.message);
    return 1;
  }
  if (version === undefined) { console.error(usage()); return 1; }
  const report = syncVersionFiles(rootDir, version, { dryRun });
  console.log((report.dryRun ? 'Dry run' : 'Version files updated') + ': ' + report.from + ' -> ' + report.to + (report.dryRun ? ' (nothing written)' : ''));
  for (const entry of report.files) if (!report.dryRun || entry.changed) console.log(summaryLine(entry));
  if (!report.ok) return 1;
  return 0;
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try { process.exitCode = runCli(process.argv); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
