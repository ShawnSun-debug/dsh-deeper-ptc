// One bench round: the fixed task bank, twice each, against a running virtual DSH.
//
//   node bench/run-round.mjs --url <virtual DSH url> --workspace <dir> --out <dir> [--state fused]
//                             [--persona-fusion true] [--plan-gate false] [--runs 2] [--tasks t1,t2]
//                             [--wait 300] [--expected-persona <persona.json>]
//
// Every run resets the workspace to its fixture, sends the task's fixed message, waits for the turn
// to end and records the transcript in the same shape the baseline round used. --expected-persona
// reads the session log the host wrote and checks the system prompt it actually sent carries that
// persona document, so a switch that did not take effect fails loudly instead of scoring quietly.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { cancel, chat, connect, transcript } from '../lib/creative/virtual-client.mjs';
import { summaryOf } from './summarize.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TASKS = JSON.parse(readFileSync(join(HERE, 'tasks.json'), 'utf8')).tasks;
const PREPARE = join(HERE, 'prepare.mjs');

/** The session's own log file inside a virtual home, wherever the host filed it. */
function findSessionLog(home, sessionId) {
  const root = join(home, 'sessions');
  let groups = [];
  try { groups = readdirSync(root); } catch { return null; }
  for (const group of groups) {
    const path = join(root, group, sessionId, 'session.v4.jsonl.zstd');
    if (existsSync(path)) return path;
  }
  return null;
}

/** Whether the system prompt recorded in `log` carries `wanted` verbatim, and its digest. */
export function sentPersona(log, wanted) {
  const text = zstdDecompressSync(readFileSync(log)).toString('utf8');
  const target = String(wanted ?? '').trim();
  if (target.length === 0) return { matched: false, reason: 'the persona document is empty' };
  for (const line of text.split(/\r?\n/u)) {
    if (!line.includes('system/message')) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (record?.type !== 'system/message') continue;
    const blocks = record?.data?.message?.content;
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue;
      if (block.text.trim() !== target) continue;
      return { matched: true, length: block.text.length, sha256: createHash('sha256').update(block.text).digest('hex') };
    }
  }
  return { matched: false, reason: 'no system text block equals the expected persona' };
}

/** Run every selected task `runs` times, recording each turn; returns the records and the summary. */
export async function runRound(options) {
  const { url, workspace, outDir } = options;
  const runs = options.runs ?? 2;
  const wanted = options.tasks ?? TASKS.map(task => task.id);
  const waitSeconds = options.waitSeconds ?? 300;
  const say = options.log ?? (line => console.log(line));
  mkdirSync(outDir, { recursive: true });
  const client = await connect(url);
  const records = [];
  for (const id of wanted) {
    const task = TASKS.find(entry => entry.id === id);
    if (!task) throw new Error(`unknown task ${id}`);
    for (let run = 1; run <= runs; run++) {
      const prepared = spawnSync(process.execPath, [PREPARE, task.id, workspace], { encoding: 'utf8' });
      if (prepared.status !== 0) throw new Error(`prepare ${task.id} failed: ${prepared.stderr || prepared.stdout}`);
      const started = new Date();
      const result = await chat(client, { message: task.message, preset: 'deeper-ptc', cwd: workspace, waitSeconds });
      let cancelled = false;
      if (result.outcome === 'timeout') {
        try { await cancel(client, result.session); cancelled = true; } catch { /* the turn already ended */ }
      }
      const whole = await transcript(client, result.session, 400);
      const record = {
        task: task.id,
        run,
        state: options.state ?? 'round',
        personaFusion: options.personaFusion ?? null,
        planGate: options.planGate ?? null,
        session: result.session,
        capturedAt: started.toISOString(),
        outcome: result.outcome,
        ...cancelled ? { cancelled: true } : {},
        transcript: whole.lines,
        truncated: whole.truncated,
      };
      const file = join(outDir, `${task.id}-${run}.json`);
      writeFileSync(file, JSON.stringify(record, null, 2));
      records.push(record);
      say(`${task.id}-${run}: ${result.outcome} · ${whole.lines.length} lines · ${file}`);
      if (options.expectedPersona && records.length === 1) {
        const home = join(dirname(resolve(workspace)), '.dsh');
        const log = findSessionLog(home, result.session);
        if (!log) throw new Error(`the session log for ${result.session} is not under ${home}`);
        const document = JSON.parse(readFileSync(options.expectedPersona, 'utf8'));
        const sent = sentPersona(log, document.suffix ?? document.prefix ?? '');
        const report = { session: result.session, source: resolve(options.expectedPersona), log: resolve(log), ...sent };
        writeFileSync(join(outDir, 'persona.json'), JSON.stringify(report, null, 2));
        if (!sent.matched) throw new Error(`the system prompt of ${result.session} does not carry ${options.expectedPersona}: ${sent.reason}`);
        say(`persona: ${sent.sha256} (${sent.length} chars) matches ${report.source}`);
      }
    }
  }
  const summary = summaryOf(records, { tasks: TASKS.filter(task => wanted.includes(task.id)) });
  const summaryFile = join(outDir, 'summary.json');
  writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
  say(`summary: ${summaryFile}`);
  return { records, summary, summaryFile };
}

function parseArgs(argv) {
  const options = { runs: 2, waitSeconds: 300 };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--url') options.url = value();
    else if (arg === '--workspace') options.workspace = value();
    else if (arg === '--out') options.outDir = value();
    else if (arg === '--state') options.state = value();
    else if (arg === '--runs') options.runs = Number(value());
    else if (arg === '--tasks') options.tasks = value().split(',').map(name => name.trim()).filter(Boolean);
    else if (arg === '--wait') options.waitSeconds = Number(value());
    else if (arg === '--expected-persona') options.expectedPersona = value();
    else if (arg === '--persona-fusion') options.personaFusion = value() === 'true';
    else if (arg === '--plan-gate') options.planGate = value() === 'true';
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.url || !options.workspace || !options.outDir) throw new Error('--url, --workspace and --out are required');
  return options;
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArgs(process.argv.slice(2));
    await runRound(options);
  } catch (error) {
    console.error(error?.stack ?? String(error));
    process.exit(1);
  }
}
