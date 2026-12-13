// Start a fresh virtual DSH from this checkout's package, switch its profile, run one bench round,
// then stop it and remove its home.
//
//   node bench/virtual-round.mjs --tgz <built.tgz> --cli <dsh shim> --out <recordsDir>
//        [--work <dir>] [--persona-fusion true] [--plan-gate false] [--runs 2] [--tasks t1,t2]
//        [--wait 300] [--expected-persona <persona.json>] [--keep]
//
// A virtual home is isolated only when the shim respects DSH_HOME; the desktop shim overwrites it,
// so --cli names build/dsh-env-aware.cmd on this machine. The launcher is forked with an IPC channel
// so the profile switch restarts it in place (`restart`) instead of racing its process tree, and the
// final stop removes the home the same way the plugin's own side panel does.
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from '../lib/creative/virtual-cleanup.mjs';
import { runRound } from './run-round.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PREVIEW = fileURLToPath(new URL('../lib/creative/preview.mjs', import.meta.url));
const PROFILE = 'virtual';
const FUSION = join(HERE, '..', 'lib', 'preset', 'persona-fusion.json');
const yaml = createRequire(import.meta.url)('js-yaml');
const sleep = ms => new Promise(done => setTimeout(done, ms));

/** Set the plugin's switches in the profile config, leaving every other row untouched. */
export function applySwitches(text, switches) {
  const tree = yaml.load(text);
  if (!Array.isArray(tree)) throw new Error('the profile config is not a list');
  const row = tree.find(entry => entry?.id === 'deeper-ptc-settings');
  if (!row) throw new Error('the profile config has no deeper-ptc-settings row');
  row.config = { ...(row.config ?? {}), ...switches };
  return yaml.dump(tree, { lineWidth: -1 });
}

function readStatus(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
}

async function waitFor(file, timeoutMs, say, accept = () => true) {
  const until = Date.now() + timeoutMs;
  let last = '';
  for (;;) {
    const status = readStatus(file);
    const line = `${status.state ?? 'unknown'}${status.error ? ` (${status.error})` : ''}`;
    if (line !== last) { say(`launcher: ${line}`); last = line; }
    if (status.state === 'running' && accept(status)) return status;
    if (status.state === 'failed') throw new Error(`the virtual DSH failed: ${status.error ?? 'no detail'}`);
    if (status.state === 'stopped') throw new Error('the virtual DSH stopped before it was ready');
    if (Date.now() > until) throw new Error(`timed out waiting for the virtual DSH (last: ${line})`);
    await sleep(2000);
  }
}

function parseArgs(argv) {
  const options = { runs: 2, waitSeconds: 300, personaFusion: true, planGate: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--tgz') options.tgz = value();
    else if (arg === '--cli') options.cli = value();
    else if (arg === '--out') options.outDir = value();
    else if (arg === '--work') options.work = value();
    else if (arg === '--runs') options.runs = Number(value());
    else if (arg === '--tasks') options.tasks = value().split(',').map(name => name.trim()).filter(Boolean);
    else if (arg === '--wait') options.waitSeconds = Number(value());
    else if (arg === '--expected-persona') options.expectedPersona = value();
    else if (arg === '--persona-fusion') options.personaFusion = value() === 'true';
    else if (arg === '--plan-gate') options.planGate = value() === 'true';
    else if (arg === '--keep') options.keep = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.cli || !options.outDir) throw new Error('--cli and --out are required');
  return options;
}

const say = line => console.log(`[${new Date().toISOString()}] ${line}`);

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outDir = resolve(options.outDir);
  const work = resolve(options.work ?? join(tmpdir(), 'dsh-virtual-round'));
  mkdirSync(outDir, { recursive: true });
  mkdirSync(work, { recursive: true });
  const stateFile = join(work, 'launcher.json');
  const logFile = join(work, 'launcher.log');
  const switches = { personaFusion: options.personaFusion, planGate: options.planGate };
  const expectedPersona = options.expectedPersona ?? (options.personaFusion ? FUSION : undefined);
  const child = fork(PREVIEW, ['--state', stateFile, '--cli', resolve(options.cli), ...options.tgz ? ['--package', resolve(options.tgz)] : []],
    { cwd: dirname(PREVIEW), stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => appendFileSync(logFile, chunk));
  let root = null;
  try {
    let status = await waitFor(stateFile, 15 * 60_000, say);
    root = status.root;
    say(`home: ${root}`);
    const configPath = join(root, '.dsh', 'profiles', PROFILE, 'cordis.patch.yml');
    writeFileSync(configPath, applySwitches(readFileSync(configPath, 'utf8'), switches));
    const row = yaml.load(readFileSync(configPath, 'utf8')).find(entry => entry?.id === 'deeper-ptc-settings');
    say(`switches: ${JSON.stringify(row?.config)}`);
    // The switch only reaches a session through the host's boot config, so restart before any chat.
    const firstChild = status.childPid;
    child.send({ type: 'restart' });
    status = await waitFor(stateFile, 8 * 60_000, say, current => !!current.childPid && current.childPid !== firstChild);
    say(`url: ${status.url}`);
    const round = await runRound({
      url: status.url, workspace: join(root, 'workspace'), outDir,
      state: options.state ?? 'fused',
      personaFusion: switches.personaFusion, planGate: switches.planGate,
      runs: options.runs, tasks: options.tasks, waitSeconds: options.waitSeconds,
      expectedPersona, log: say,
    });
    say(`round: ${round.records.length} run(s), ${round.summary.rows.length} task row(s)`);
    return { home: root, url: status.url, switches, records: round.records.length, rows: round.summary.rows.length };
  } finally {
    if (root && existsSync(join(root, 'dsh.log'))) {
      try { writeFileSync(join(work, 'dsh.log'), readFileSync(join(root, 'dsh.log'))); } catch { /* the home may already be gone */ }
    }
    if (child.connected) child.send({ type: 'stop', keep: options.keep === true });
    await Promise.race([new Promise(done => child.once('exit', done)), sleep(90_000)]);
    if (root && existsSync(root)) {
      if (options.keep) say(`kept: ${root}`);
      else { try { removeTree(root, { maxRetries: 5, retryDelay: 300 }); say(`removed: ${root}`); } catch (error) { say(`could not remove ${root}: ${error.message}`); } }
    }
  }
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  try {
    const result = await main();
    say(`done: ${JSON.stringify(result)}`);
  } catch (error) {
    console.error(error?.stack ?? String(error));
    process.exit(1);
  }
}
