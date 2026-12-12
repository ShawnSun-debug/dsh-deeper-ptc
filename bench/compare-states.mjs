// Two recorded states side by side: per task, does each state's two runs agree, and where do the
// states differ from each other? Reads the run files, so every column comes from the judge itself.
//
//   node bench/compare-states.mjs <baselineDir> <fusedDir> [--json]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareRuns } from './judge.mjs';

const RUN_FILE = /^(?<id>[a-z0-9]+)-(?<run>\d+)\.json$/u;

/** The run records in one directory, keyed by task and run. */
export function readRuns(dir) {
  const runs = [];
  for (const name of readdirSync(dir)) {
    if (!RUN_FILE.test(name)) continue;
    runs.push(JSON.parse(readFileSync(join(dir, name), 'utf8')));
  }
  return runs;
}

const fields = compared => compared ? compared.differences.map(item => item.field).join(', ') || '—' : 'missing';

/** One row per task: within-state agreement, then the states against each other run for run. */
export function compareStates(baselineDir, fusedDir) {
  const left = readRuns(resolve(baselineDir));
  const right = readRuns(resolve(fusedDir));
  const ids = [...new Set([...left, ...right].map(run => run.task))].sort();
  return ids.map(id => {
    const pick = (runs, number) => runs.find(run => run.task === id && run.run === number);
    const pair = (a, b) => a && b ? compareRuns(a.transcript ?? [], b.transcript ?? []) : null;
    const baseline = pair(pick(left, 1), pick(left, 2));
    const fused = pair(pick(right, 1), pick(right, 2));
    const cross1 = pair(pick(left, 1), pick(right, 1));
    const cross2 = pair(pick(left, 2), pick(right, 2));
    return {
      task: id,
      baseline: baseline ? { coreSame: baseline.coreSame, strictSame: baseline.same, fields: fields(baseline) } : null,
      fused: fused ? { coreSame: fused.coreSame, strictSame: fused.same, fields: fields(fused) } : null,
      cross1: cross1 ? { coreSame: cross1.coreSame, fields: fields(cross1) } : null,
      cross2: cross2 ? { coreSame: cross2.coreSame, fields: fields(cross2) } : null,
      coreAcross: !!cross1?.coreSame && !!cross2?.coreSame,
    };
  });
}

/** The comparison as a markdown table, the way the evidence note reads it. */
export function toMarkdown(rows) {
  const lines = [
    '| 题 | 基线核心 | 基线严格差异 | 融合核心 | 融合严格差异 | run1 跨形态差异 | run2 跨形态差异 | 核心跨形态 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const mark = value => value === null ? '缺失' : value ? '一致' : '不一致';
    lines.push(`| ${row.task} | ${mark(row.baseline?.coreSame)} | ${row.baseline?.fields ?? '缺失'} | ${mark(row.fused?.coreSame)} | ${row.fused?.fields ?? '缺失'} | ${row.cross1?.fields ?? '缺失'} | ${row.cross2?.fields ?? '缺失'} | ${row.coreAcross ? '一致' : '不一致'} |`);
  }
  return lines.join('\n');
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  const [left, right] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  if (!left || !right) { console.error('usage: node bench/compare-states.mjs <baselineDir> <fusedDir> [--json]'); process.exit(2); }
  const rows = compareStates(left, right);
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  else console.log(toMarkdown(rows));
}
