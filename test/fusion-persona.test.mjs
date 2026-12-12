// The fusion persona and its reference checklist stay machine-checked: the shipped document is built
// from the Markdown prose, it loads through the persona seam the preset reads, and every reference the
// source persona made carries a decision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPersona, renderPersona } from '../scripts/build-fusion-persona.mjs';
import { parsePersonaSource } from '../lib/preset/persona-source.mjs';

const SHIPPED = new URL('../lib/preset/persona-fusion.json', import.meta.url);
const CHECKLIST = new URL('../docs/fusion-tool-references.md', import.meta.url);
const persona = () => JSON.parse(readFileSync(SHIPPED, 'utf8'));

test('the shipped fusion document is exactly what the reviewed Markdown produces', () => {
  assert.equal(readFileSync(SHIPPED, 'utf8'), renderPersona(buildPersona()), 'run node scripts/build-fusion-persona.mjs');
});

test('the fusion document loads through the persona seam the preset reads', () => {
  const parsed = parsePersonaSource(readFileSync(SHIPPED, 'utf8'));
  assert.ok(parsed.prefix.length > 0);
  assert.ok(parsed.suffix.length > 0);
  assert.match(parsed.prefix, /\{\{model\}\}/u, 'the host interpolates the model name');
  assert.ok(parsed.suffix.startsWith('## '), 'the suffix begins with a section');
  const sections = parsed.suffix.split('\n').filter(line => line.startsWith('## '));
  assert.ok(sections.length >= 12, `expected the mapped structure, found ${sections.length} sections`);
});

test('no Claude Code tool name survives in the fusion text', () => {
  const text = `${persona().prefix}\n${persona().suffix}`;
  for (const name of ['todo_write', 'TodoWrite', 'TodoRead', 'MultiEdit', 'NotebookEdit', 'ExitPlanMode', 'AskUserQuestion', 'BashOutput', 'KillShell', 'WebFetch', 'WebSearch', 'CLAUDE.md']) {
    assert.equal(text.includes(name), false, `${name} still appears in the fusion persona`);
  }
});

test('every reference the source persona made carries a decision', () => {
  const checklist = readFileSync(CHECKLIST, 'utf8');
  const rows = checklist.split('\n').filter(line => /^\| R\d+ \|/u.test(line));
  assert.ok(rows.length >= 13, `expected the full reference list, found ${rows.length} rows`);
  const ids = new Set();
  for (const row of rows) {
    const cells = row.split('|').map(cell => cell.trim());
    // cells: ['', id, location, mention, kind, decision, landing]
    const [, id, location, mention, kind, decision, landing] = cells;
    assert.match(id, /^R\d+$/u);
    assert.equal(ids.has(id), false, `${id} listed twice`);
    ids.add(id);
    for (const [label, value] of [['location', location], ['mention', mention], ['kind', kind], ['decision', decision], ['landing', landing]]) {
      assert.ok(value && value.length > 0, `${id} has no ${label}`);
    }
    assert.match(decision, /^(保留|改正|改写|删除|无来源|源头已无|不取)/u, `${id} has an unrecognized decision: ${decision}`);
  }
});

test('the run contract carries all five elements', () => {
  const text = persona().suffix;
  const required = [
    ['唯一入口 run_code', '**唯一入口**'],
    ['预算纪律', '## 预算与克制'],
    ['可达性', '## 可达性：长活不要挡住对话'],
    ['任务卡', '## 任务卡：会动东西的活先立卡'],
    ['timeline', '## 目标树（timeline）：多步目标要留痕'],
  ];
  for (const [label, needle] of required) assert.ok(text.includes(needle), `the fusion persona is missing ${label}`);
});
