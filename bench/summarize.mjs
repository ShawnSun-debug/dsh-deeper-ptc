// The bench summary: what two recorded rounds compare on, derived from the run files themselves.
//
//   node bench/summarize.mjs <runsDir> [--out <summary.json>]
//
// The judge extracts the structure of one turn. This file says how those features add up per task,
// so the baseline round and a later round publish the same shape and compare field by field.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareRuns, featuresOf } from './judge.mjs';

const TASKS = JSON.parse(readFileSync(new URL('./tasks.json', import.meta.url), 'utf8')).tasks;
const RUN_FILE = /^(?<id>[a-z0-9]+)-(?<run>\d+)\.json$/u;
const TOOL_CALL = /^\[tool call\] /u;

/** One published feature row: the judge's signature, plus the two things a reader compares by eye. */
export function rowOf(turn = []) {
  const features = featuresOf(turn);
  const lines = turn.filter(line => typeof line === 'string');
  return {
    uniqueEntry: features.uniqueEntry,
    firstTool: features.firstTool,
    wrote: features.wrote,
    verified: features.verified,
    asked: features.asked,
    taskCard: features.taskCard,
    background: features.background,
    toolCalls: lines.filter(line => TOOL_CALL.test(line)).length,
  };
}

/** One task's row: a feature row per run, and for two runs where their shapes part. */
export function rowFor(task, runs) {
  const row = { task: task.id, kind: task.kind };
  runs.forEach((run, index) => { row[`run${index + 1}`] = rowOf(run.transcript ?? []); });
  if (runs.length === 2) {
    const compared = compareRuns(runs[0].transcript ?? [], runs[1].transcript ?? []);
    row.coreSame = compared.coreSame;
    row.strictSame = compared.same;
    row.differences = compared.differences;
  }
  return row;
}

/** The whole summary of one state: its switches (from the run records) and one row per task. */
export function summaryOf(runs, { now = new Date().toISOString(), tasks = TASKS } = {}) {
  const first = runs[0] ?? {};
  const rows = tasks.map(task => {
    const mine = runs.filter(run => run.task === task.id).sort((a, b) => (a.run ?? 0) - (b.run ?? 0));
    return mine.length === 0 ? null : rowFor(task, mine);
  }).filter(Boolean);
  return {
    state: first.state ?? null,
    personaFusion: first.personaFusion ?? null,
    planGate: first.planGate ?? null,
    generatedAt: now,
    rows,
  };
}

/** The run records in one directory, in task order and run order (`summary.json` is not one). */
export function readRuns(dir) {
  const runs = [];
  for (const name of readdirSync(dir)) {
    const match = RUN_FILE.exec(name);
    if (!match) continue;
    const document = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    runs.push({ ...document, task: document.task ?? match.groups.id, run: document.run ?? Number(match.groups.run) });
  }
  return runs.sort((a, b) => String(a.task).localeCompare(String(b.task)) || a.run - b.run);
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node bench/summarize.mjs <runsDir> [--out <summary.json>]'); process.exit(2); }
  const at = process.argv.indexOf('--out');
  const out = at >= 0 ? resolve(process.argv[at + 1]) : join(resolve(dir), 'summary.json');
  const summary = summaryOf(readRuns(resolve(dir)));
  writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log(`${summary.rows.length} row(s) -> ${out}`);
}
