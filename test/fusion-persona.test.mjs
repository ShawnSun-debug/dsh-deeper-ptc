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

test('the fusion persona no longer grants shortcuts around the task card and plan gates', () => {
  const text = persona().suffix;
  for (const old of ['然后直接做；不要写计划信', '立刻开工，不等批准', '任务已被同意时', '用户明确要求更自主时可以不等确认']) {
    assert.equal(text.includes(old), false, `old shortcut still present: ${old}`);
  }
  assert.match(text, /先判断规模只决定调查与计划的深度，\*\*不授权\*\*跳过任务卡或计划批准/u);
  assert.match(text, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(text, /计划批准与任务卡确认都已完成时/u);
  assert.match(text, /任务卡、计划与审批的拒绝不属于这类障碍/u);
  assert.match(text, /提交计划、提交确认卡或调用 `task` 提卡、提问本身就是一步行动/u);
  assert.match(text, /在已获批准的范围内\*\*（计划已批准，任务卡已确认）已经掌握足够信息就动手/u);
  assert.match(text, /任务卡确认之后，多步目标先用 `timeline_tree`/u);
  assert.match(text, /`pwsh` 连只读命令也不可用/u);
});

test('the fusion persona carries the new-workspace kickoff flow', () => {
  const text = persona().suffix;
  const start = text.indexOf('## 新工作区起步');
  assert.ok(start >= 0, 'the kickoff section is missing');
  const next = text.indexOf('\n## ', start + 1);
  const section = next === -1 ? text.slice(start) : text.slice(start, next);
  for (const needle of ['没有任何工程文件', '/setup-matt-pocock-skills', '`deeper-ptc-grill`', '`deeper-ptc-to-spec`', '`deeper-ptc-to-tickets`', '`Blocked by`', '确认这份规格', '确认拆分', '默认发布到共享看板', '`board`', '`title`', '`background`', '`ask`', '`acceptance`', '已确认任务卡', '不豁免计划闸门和任务卡规则']) {
    assert.ok(section.includes(needle), 'the kickoff section is missing ' + needle);
  }
  assert.match(section, /先问形式/u);
});

test('the kickoff flow names every step in order through shared-board publishing', () => {
  const text = persona().suffix;
  const start = text.indexOf('## 新工作区起步');
  const next = text.indexOf('\n## ', start + 1);
  const section = next === -1 ? text.slice(start) : text.slice(start, next);
  const order = ['**每次先问形式**', '**再拷问需求**', '**再写规格**', '**再拆成票**', '**默认发布到共享看板**', '**出票不等于开工**'];
  let at = -1;
  for (const step of order) {
    const found = section.indexOf(step);
    assert.ok(found > at, `${step} is missing or out of order`);
    at = found;
  }
  for (const needle of ['写规格', '拆成垂直切片票', '`board` 的 `list` 查重', '按依赖顺序', '不实现票里的活']) {
    assert.ok(section.includes(needle), 'the kickoff flow is missing ' + needle);
  }
});

test('the fusion persona carries core software engineering disciplines', () => {
  const text = persona().suffix;
  for (const needle of [
    '## 工程调查与阅读纪律',
    '## 系统化排障与根因分析',
    '## 专项工程场景纪律',
    '先读后改，零盲写',
    '先复现，再定位，后修复',
    '单变量验证与反死循环纪律',
    'disjoint write scope',
    '收尾前自审清单',
    '禁止测试造假与弱化检查',
    '修改后必重跑',
    '绝不把用户的明确要求"解释掉"',
    '确认基线与远端新鲜度',
    '排障 CI 与跨环境差异',
    '同类缺陷横扫',
    '前端与 UI 交互工程纪律',
    '跨平台与多 Shell 实战排雷',
    'expand → migrate → contract',
    'characterization tests',
    '绝不未经定位或基线对照就把失败测试草率归咎为',
  ]) {
    assert.ok(text.includes(needle), `the fusion persona is missing engineering discipline: ${needle}`);
  }
});
