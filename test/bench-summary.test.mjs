import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compareStates } from '../bench/compare-states.mjs';
import { readRuns, summaryOf } from '../bench/summarize.mjs';

const BASELINE = fileURLToPath(new URL('../bench/runs/baseline/', import.meta.url));
const COMMITTED = JSON.parse(readFileSync(new URL('../bench/runs/baseline/summary.json', import.meta.url), 'utf8'));

test('the summarizer reproduces the committed baseline round from its transcripts', () => {
  const again = summaryOf(readRuns(BASELINE), { now: COMMITTED.generatedAt });
  assert.deepEqual(again, COMMITTED);
});

test('a state compared with itself agrees on every task', () => {
  const rows = compareStates(BASELINE, BASELINE);
  assert.equal(rows.length, COMMITTED.rows.length);
  for (const row of rows) {
    assert.equal(row.baseline.coreSame, true, `${row.task}: the contract core holds within the baseline`);
    assert.equal(row.coreAcross, true, `${row.task}: comparing the state with itself finds no difference`);
    assert.equal(row.cross1.fields, '—');
  }
});
