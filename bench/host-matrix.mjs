// Test one installed Harness version end to end, from a fresh home: compose a profile, install the
// plugin, boot the web app, post both card kinds, stop, clean up.
//
//   node bench/host-matrix.mjs --host <npm prefix> --label <version> --tgz <built.tgz> --work <dir>
//                              [--out <report.json>] [--credentials <dsh home>] [--keep] [--port 0]
//
// `--host` is an npm prefix (`node_modules/@deepseek-ai/dsh` under it). A fresh home is used instead of
// the desktop profile copy so each host composes its own bundles: the matrix tests host line + plugin,
// not the desktop app's profile. Credentials are copied from the user's home at run time and removed
// with the home; nothing outside `--work` is written.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree, killTree } from '../lib/creative/virtual-cleanup.mjs';
import { cardSmoke } from './card-smoke.mjs';

const sleep = ms => new Promise(done => setTimeout(done, ms));
const MODEL_FAILURE = /\[turn ended: error|\[model request failed\]/u;
const yaml = createRequire(import.meta.url)('js-yaml');

/**
 * The model selection to add to a fresh profile: a template profile answers with the official provider,
 * which has no balance here. The two entries come from the user's desktop profile so the matrix uses
 * the same account as the app under test.
 * @returns a patch file path, or undefined when the desktop profile has no selection to copy.
 */
function modelOverlay(credentials, work) {
  let entries;
  try { entries = yaml.load(readFileSync(join(credentials, 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8')); } catch { return undefined; }
  if (!Array.isArray(entries)) return undefined;
  const picked = entries.filter(entry => ['llm-pi-ai', 'agent-default-model', 'permission', 'agent-preset-registry', 'web'].includes(entry?.id) && !entry.disabled);
  // rc.5 leaves the tokenized URL to the caller unless asked; the harness reads it from stdout.
  const web = picked.find(entry => entry.id === 'web');
  if (web) web.config = { ...(web.config ?? {}), printUrl: true };
  else picked.push({ id: 'web', name: '@deepseek-ai/dsh-web-app', config: { printUrl: true } });
  if (picked.length === 0) return undefined;
  const file = join(work, 'model-overlay.yml');
  writeFileSync(file, yaml.dump(picked, { lineWidth: -1 }));
  return file;
}

function parseArgs(argv) {
  const options = { port: '0', credentials: join(homedir(), '.dsh'), kinds: 'basic' };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--host') options.host = value();
    else if (arg === '--label') options.label = value();
    else if (arg === '--tgz') options.tgz = value();
    else if (arg === '--work') options.work = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--credentials') options.credentials = value();
    else if (arg === '--port') options.port = value();
    else if (arg === '--kinds') options.kinds = value();
    else if (arg === '--keep') options.keep = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.host || !options.work) throw new Error('--host and --work are required');
  options.label ??= 'host';
  return options;
}

const say = line => console.log(`[${new Date().toISOString()}] ${line}`);
// The one web process this run owns; cleanup kills its tree, never every node.exe on the machine.
let webChild;

export async function runHost(options) {
  const work = resolve(options.work);
  const home = join(work, 'home');
  const tmp = join(work, 'tmp');
  // The sandbox refuses a workspace that is also the process temp root, so they are two directories.
  const cwd = join(work, 'cwd');
  mkdirSync(home, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const bin = join(resolve(options.host), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  if (!existsSync(bin)) throw new Error(`no Harness at ${bin}`);
  // This process may itself run inside a DSH session (DSH_PROFILE, DSH_HOME, DSH_SESSION_ID...), and the
  // CLI reads those as selections: carry none of them into the host under test.
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('DSH_')) delete env[key];
  Object.assign(env, { DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1', TEMP: tmp, TMP: tmp, TMPDIR: tmp });
  delete env.ELECTRON_RUN_AS_NODE;
  // The model keys, copied for this run only; the home is removed with them.
  for (const name of ['.credentials.yaml', 'llm-deepseek']) {
    const from = join(options.credentials, name);
    if (existsSync(from)) cpSync(from, join(home, name), { recursive: true });
  }
  const log = join(work, 'host.log');
  const overlay = modelOverlay(options.credentials, work);
  if (overlay) say(`model overlay: ${overlay}`);
  // A custom profile starts as a copy of a shipped template; without one it has no app to serve.
  const materialized = spawnSync(process.execPath, [bin, '--profile', 'main', '--from-default-profile', 'web', '--dump-config'], { cwd: tmp, env, encoding: 'utf8', timeout: 300_000 });
  appendFileSync(log, `$ from-default-profile web\n${materialized.stdout ?? ''}${materialized.stderr ?? ''}\n`);
  if (materialized.status !== 0) throw new Error(`creating the profile from the web template failed: ${(materialized.stderr || materialized.stdout).slice(-800)}`);
  const install = spawnSync(process.execPath, [bin, 'plugin', '--profile', 'main', 'add', resolve(options.tgz)], { cwd, env, encoding: 'utf8', timeout: 900_000 });
  appendFileSync(log, `$ plugin add\n${install.stdout ?? ''}${install.stderr ?? ''}\n`);
  if (install.status !== 0) throw new Error(`installing the plugin failed: ${(install.stderr || install.stdout).slice(-800)}`);
  // dsh <name> abbreviates dsh --profile <name>: select the profile once, then the web app's own flags.
  const child = spawn(process.execPath, [bin, '--profile', 'main', ...overlay ? ['--patch', overlay] : [], '--host', '127.0.0.1', '--port', options.port, '--no-open'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  webChild = child;
  let url = null;
  let output = '';
  const watch = chunk => {
    const text = chunk.toString();
    output = (output + text).slice(-40_000);
    try { appendFileSync(log, text); } catch { /* best effort */ }
    // A line can arrive split across chunks, so look at what has arrived, not at this chunk alone.
    const match = /https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)[^\s"'<>]*/u.exec(output);
    if (match && url === null) { url = match[0]; say(`url: ${url}`); }
  };
  child.stdout.on('data', watch);
  child.stderr.on('data', watch);
  // A host announces its tokenized URL only after every entry activates; on a busy machine that takes minutes.
  const deadline = Date.now() + 12 * 60_000;
  const exited = new Promise(done => child.once('exit', code => done(code)));
  let exitCode;
  void exited.then(code => { exitCode = code; });
  while (url === null && exitCode === undefined && Date.now() < deadline) await sleep(1000);
  if (url === null) throw new Error(`the host did not report a URL (exit ${exitCode}):\n${output.slice(-1200)}`);
  let smoke = await cardSmoke({ url, kinds: options.kinds, waitSeconds: 240 });
  for (let attempt = 1; attempt <= 2 && !smoke.ok && Object.values(smoke.kindsReport).every(kind => kind.calls === 0) && smoke.lines.some(line => MODEL_FAILURE.test(line)); attempt++) {
    say(`model-side failure, retry ${attempt}`);
    smoke = await cardSmoke({ url, kinds: options.kinds, waitSeconds: 240 });
  }
  return { label: options.label, host: resolve(options.host), bin, home, url, ...smoke };
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const work = resolve(options.work);
  let report;
  try {
    report = await runHost(options);
    say(`cards: ok=${report.ok} notReady=${report.cardNotReady} outcome=${report.outcome} ` + Object.entries(report.kindsReport).map(([name, value]) => `${name}=${value.ok}/${value.calls}`).join(' '));
  } finally {
    const home = join(work, 'home');
    if (webChild?.pid) killTree(webChild.pid);
    await sleep(500);
    if (options.keep) say(`kept: ${home}`);
    else {
      try { removeTree(home, { maxRetries: 5, retryDelay: 300 }); } catch (error) { say(`could not remove ${home}: ${error.message}`); }
    }
  }
  if (options.out && report) writeFileSync(options.out, JSON.stringify({ ...report, lines: report.lines }, null, 2));
  say(`report: ${JSON.stringify(report ? { ...report, lines: undefined } : null)}`);
}
