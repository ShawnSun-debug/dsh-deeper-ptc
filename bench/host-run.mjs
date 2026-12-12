// Start one isolated virtual DSH from a chosen CLI, run the card smoke, stop it and remove its home.
//
//   node bench/host-run.mjs --cli <dsh.cmd | lib/bin.js> [--tgz <built.tgz>] --label <name>
//                           --work <dir> [--out <report.json>] [--keep]
//
// `--cli` is the Harness to test: the desktop shim (which the desktop app ships) or an npm install's
// `@deepseek-ai/dsh/lib/bin.js`. The launcher copies the desktop profile, so this tests one host line
// at a time; the report says whether both card tools were stored rather than refused.
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from '../lib/creative/virtual-cleanup.mjs';
import { cardSmoke } from './card-smoke.mjs';

const PREVIEW = fileURLToPath(new URL('../lib/creative/preview.mjs', import.meta.url));
const sleep = ms => new Promise(done => setTimeout(done, ms));

function parseArgs(argv) {
  const options = { kinds: 'basic' };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--cli') options.cli = value();
    else if (arg === '--tgz') options.tgz = value();
    else if (arg === '--label') options.label = value();
    else if (arg === '--work') options.work = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--kinds') options.kinds = value();
    else if (arg === '--keep') options.keep = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.cli || !options.work) throw new Error('--cli and --work are required');
  options.label ??= 'host';
  return options;
}

const say = line => console.log(`[${new Date().toISOString()}] ${line}`);

async function waitFor(file, timeoutMs) {
  const until = Date.now() + timeoutMs;
  let last = '';
  for (;;) {
    let status = {};
    try { status = JSON.parse(readFileSync(file, 'utf8')); } catch { /* starting */ }
    const line = `${status.state ?? 'unknown'}${status.error ? ` (${status.error})` : ''}`;
    if (line !== last) { say(`launcher: ${line}`); last = line; }
    if (status.state === 'running' && status.url) return status;
    if (status.state === 'failed') throw new Error(`the virtual DSH failed: ${status.error ?? 'no detail'}`);
    if (status.state === 'stopped') throw new Error('the virtual DSH stopped before it was ready');
    if (Date.now() > until) throw new Error(`timed out waiting for the virtual DSH (last: ${line})`);
    await sleep(2000);
  }
}

const MODEL_FAILURE = /\[turn ended: error|\[model request failed\]/u;

const options = parseArgs(process.argv.slice(2));
const work = resolve(options.work);
mkdirSync(work, { recursive: true });
const stateFile = join(work, 'launcher.json');
const logFile = join(work, 'launcher.log');
const child = fork(PREVIEW, ['--state', stateFile, '--cli', resolve(options.cli), ...options.tgz ? ['--package', resolve(options.tgz)] : [], '--port', '0'],
  { cwd: dirname(PREVIEW), stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => appendFileSync(logFile, chunk));
let root = null;
try {
  const status = await waitFor(stateFile, 15 * 60_000);
  root = status.root;
  say(`home: ${root}`);
  say(`url: ${status.url}`);
  // A model-side failure (502 and friends) says nothing about this host, so it is retried, not scored.
  let smoke = await cardSmoke({ url: status.url, kinds: options.kinds, waitSeconds: 240 });
  for (let attempt = 1; attempt <= 2 && !smoke.ok && Object.values(smoke.kindsReport).every(kind => kind.calls === 0) && smoke.lines.some(line => MODEL_FAILURE.test(line)); attempt++) {
    say(`model-side failure, retry ${attempt}`);
    smoke = await cardSmoke({ url: status.url, kinds: options.kinds, waitSeconds: 240 });
  }
  const report = { label: options.label, cli: resolve(options.cli), home: root, url: status.url, ...smoke };
  if (options.out) writeFileSync(options.out, JSON.stringify(report, null, 2));
  say(`card smoke: ok=${smoke.ok} notReady=${smoke.cardNotReady} outcome=${smoke.outcome} ` + Object.entries(smoke.kindsReport).map(([name, value]) => `${name}=${value.ok}/${value.calls}`).join(' '));
  say(`report: ${JSON.stringify({ ...report, lines: undefined })}`);
} finally {
  if (child.connected) child.send({ type: 'stop', keep: options.keep === true });
  await Promise.race([new Promise(done => child.once('exit', done)), sleep(90_000)]);
  if (root && existsSync(root)) {
    if (options.keep) say(`kept: ${root}`);
    else { try { removeTree(root, { maxRetries: 5, retryDelay: 300 }); say(`removed: ${root}`); } catch (error) { say(`could not remove ${root}: ${error.message}`); } }
  }
}
