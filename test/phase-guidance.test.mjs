// Issue 02: the phase rules are the highest-priority reading of what may happen before the task card
// is confirmed. They appear for the Deeper PTC main conversation only, read the confirmation gate's
// own permission table, and are not owned by the plan gate switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PHASE_RULES, PHASE_SECTION_NAME, PHASE_SECTION_ORDER, installPhaseRules } from '../lib/plan/phase-rules.mjs';
import { PLAN_TEXT, SECTION_NAME as PLAN_SECTION_NAME, SECTION_ORDER as PLAN_SECTION_ORDER, installPlanGate } from '../lib/plan/plan-gate.mjs';
import { TASK_GUIDANCE } from '../lib/tasks/task-text.mjs';
import { PENDING } from '../lib/tasks/task-gate.mjs';
import { CARD_ASK, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, toolNamesOf, unconfirmedAccess } from '../lib/interaction/unconfirmed-policy.mjs';

function harness() {
  const sections = new Map();
  const effects = [];
  const ctx = {
    on: () => {},
    effect: fn => { effects.push(fn()); },
    get: name => name === 'agentPresets' ? { presetForSession: session => session?.header?.agentPreset } : undefined,
    systemPrompt: { section: row => { sections.set(row.name, row); return () => sections.delete(row.name); } },
  };
  return { ctx, sections, effects };
}

const deepPtc = { session: { header: { agentPreset: 'deeper-ptc' } } };
const subagent = { session: { header: { agentPreset: 'deeper-ptc', parentSession: 'parent' } } };
const plainPtc = { session: { header: { agentPreset: 'ptc' } } };

test('the phase rules are registered for the Deeper PTC main session only, above the task card and plan gate', () => {
  const h = harness();
  let on = true;
  let listener;
  installPhaseRules(h.ctx, { enabled: () => on, watch: fn => { listener = fn; return () => { listener = undefined; }; } });
  const entry = h.sections.get(PHASE_SECTION_NAME);
  assert.ok(entry);
  assert.equal(entry.order, PHASE_SECTION_ORDER);
  assert.equal(entry.interpolate, false);
  assert.ok(PHASE_SECTION_ORDER < PLAN_SECTION_ORDER, 'the phase rules come before the plan gate');
  assert.ok(PHASE_SECTION_ORDER < 10198, 'the phase rules come before the task card');
  assert.equal(entry.text({ agent: deepPtc }), PHASE_RULES);
  assert.equal(entry.text({ agent: subagent }), '', 'a subagent does not get the main-session phase rules');
  assert.equal(entry.text({ agent: plainPtc }), '', 'other presets are untouched');
  assert.equal(entry.text({ agent: {} }), '');
  assert.equal(entry.text({}), '');
  on = false;
  listener();
  assert.equal(h.sections.has(PHASE_SECTION_NAME), false, 'the task-system switch removes the phase rules');
  on = true;
  listener();
  assert.equal(h.sections.has(PHASE_SECTION_NAME), true);
});

test('turning the plan gate switch off leaves the phase rules in place', () => {
  const h = harness();
  installPlanGate(h.ctx, { enabled: () => false });
  installPhaseRules(h.ctx, { enabled: () => true });
  assert.equal(h.sections.has(PLAN_SECTION_NAME), false);
  assert.equal(h.sections.get(PHASE_SECTION_NAME)?.text({ agent: deepPtc }), PHASE_RULES);
  const source = readFileSync(new URL('../lib/index.mjs', import.meta.url), 'utf8');
  const line = source.split('\n').find(row => row.includes('installPhaseRules('));
  assert.ok(line, 'the index registers the phase rules');
  assert.doesNotMatch(line, /planGate/u, 'the registration must not read the plan gate switch');
  assert.match(line, /taskSystem/u);
});

test('the phase rules state the first action, the available calls, the denial and the required order', () => {
  assert.match(PHASE_RULES, /没有已确认任务卡时/u);
  assert.match(PHASE_RULES, /第一个动作是 `task` 的 ask\/file\/propose/u);
  assert.match(PHASE_RULES, /task action=ask/u);
  assert.match(PHASE_RULES, /task action=file/u);
  assert.match(PHASE_RULES, /task action=propose/u);
  assert.match(PHASE_RULES, /被闸门拒绝不是障碍/u);
  assert.match(PHASE_RULES, /最高裁决口径/u);
  assert.match(PHASE_RULES, /小任务捷径/u);
  assert.match(PHASE_RULES, /绕过障碍/u);
  assert.match(PHASE_RULES, /Timeline 建树/u);
  assert.match(PHASE_RULES, /项目卡 setup/u);
  assert.match(PHASE_RULES, /先做别的/u);
  assert.match(PHASE_RULES, /以本段为准/u);
  assert.match(PHASE_RULES, /纯问答与纯解释无需立卡/u);
  assert.match(PHASE_RULES, /纯只读调查仍可按现有任务卡约定先立卡/u);
  assert.match(PHASE_RULES, /只读工具不受闸门影响/u);
  assert.match(PHASE_RULES, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(PHASE_RULES, /草稿不算授权/u);
  assert.match(PHASE_RULES, /`pwsh` 未确认时整个不可用，连只读命令[^。]*也不能跑/u);
});

test('the prompt tool lists are generated from the confirmation gate permission table', () => {
  const line = needle => {
    const found = PHASE_RULES.split('\n').find(row => row.includes(needle));
    assert.ok(found, needle);
    return found;
  };
  const ticked = row => [...row.matchAll(/`([^`]+)`/gu)].map(match => match[1]);
  assert.deepEqual(ticked(line('只读工具（可用）')), toolNamesOf(READ_ONLY).filter(name => name !== 'run_code'));
  assert.equal(unconfirmedAccess('run_code', {}), READ_ONLY, 'run_code stays allowed in the permission table');
  assert.equal(ticked(line('只读工具（可用）')).includes('run_code'), false, 'the generic entry is not called a read-only tool');
  assert.match(PHASE_RULES, /`run_code` 是唯一的工具调用入口，未确认时也可用；它只是入口，内部每个工具调用仍按上表逐个判定；未确认时不要在 `run_code` 里直接用 Node API 读写文件、执行 shell 或其它改状态操作。/u);
  assert.deepEqual(ticked(line('提卡与提问（可用）')), [...toolNamesOf(CARD_ASK)]);
  assert.deepEqual(ticked(line('其余不可用：')), [...toolNamesOf(REFUSED)]);
  const taskLine = line('`task` 可用 action');
  for (const [action, cls] of Object.entries(UNCONFIRMED_TOOL_POLICY.task)) {
    if (action === 'default') continue;
    assert.ok(taskLine.includes('`' + action + '`'), 'task ' + action);
    assert.equal(unconfirmedAccess('task', { action }), cls, 'the table agrees for task ' + action);
  }
  for (const tool of ['project_cards', 'context', 'deep_ptc_tools', 'board']) {
    const row = line('`' + tool + '`');
    for (const [action, cls] of Object.entries(UNCONFIRMED_TOOL_POLICY[tool])) {
      if (action === 'default' || cls === REFUSED) continue;
      assert.ok(row.includes(action), tool + ' ' + action);
    }
  }
  const boardRow = line('`board`');
  assert.match(boardRow, /在任务卡确认前可用 action/u);
  for (const action of ['list', 'get', 'claim']) assert.ok(boardRow.includes('`' + action + '`'), 'board ' + action);
  for (const action of ['post', 'update', 'release', 'complete', 'reopen']) {
    assert.ok(boardRow.includes('`' + action + '`'), 'board ' + action + ' is named as waiting for the card');
  }
  assert.equal(unconfirmedAccess('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }), REFUSED);
  assert.match(PHASE_RULES, /带 verdict 的 complete/u);
  for (const name of ['read', 'glob', 'grep']) assert.equal(unconfirmedAccess(name, {}), READ_ONLY, name);
  for (const name of ['pwsh', 'write', 'edit', 'apply_patch', 'subagent', 'timeline_tree']) assert.equal(unconfirmedAccess(name, {}), REFUSED, name);
  assert.match(PHASE_RULES, /任何没有列进许可表的工具与 action/u);
});

test('the prompt module imports the one permission table rather than keeping a copy', () => {
  const source = readFileSync(new URL('../lib/plan/phase-rules.mjs', import.meta.url), 'utf8');
  assert.match(source, /from '\.\.\/interaction\/unconfirmed-policy\.mjs'/u);
  for (const name of ['UNCONFIRMED_TOOL_POLICY', 'toolNamesOf', 'READ_ONLY', 'CARD_ASK', 'REFUSED']) {
    assert.match(source, new RegExp('\\b' + name + '\\b', 'u'), name);
  }
  assert.match(source, /toolNamesOf\(READ_ONLY\)/u);
  assert.match(source, /toolNamesOf\(REFUSED\)/u);
});

test('the plan gate, the task card and the phase rules state one order and one permission', () => {
  assert.match(PLAN_TEXT, /顺序固定：\*\*计划批准 → 任务卡确认 → 动手\*\*/u);
  assert.match(TASK_GUIDANCE, /plan approval → task card confirmation → work/u);
  assert.match(TASK_GUIDANCE, /A draft may exist during the plan stage; it authorizes nothing/u);
  assert.match(TASK_GUIDANCE, /`pwsh` is unavailable even for read-only commands/u);
  assert.match(TASK_GUIDANCE, /A gate refusal is not an obstacle/u);
  for (const text of [PLAN_TEXT, TASK_GUIDANCE]) {
    assert.doesNotMatch(text, /跑只读命令|run read-only commands/iu);
    assert.doesNotMatch(text, /卡还没立就先立卡/u);
  }
  assert.doesNotMatch(TASK_GUIDANCE, /\*\*Ask, file, confirm, then work\.\*\*/u);
  assert.doesNotMatch(TASK_GUIDANCE, /Reading and searching are fine, and so is asking/u);
});

test('the hardened rules name the red lines, no-bypass paths, self-check and recovery', () => {
  for (const phrase of [
    '绝对红线：没有用户已确认的任务卡，就不得执行任何命令',
    '许可表没有明确允许的，一律当作禁止',
    '不得“先做再补卡”',
    '不得把 shell 或 Node 当作“只读调查”',
    '`node:fs`', '`node:child_process`', '`eval`', '`new Function`', '`fetch`',
    '不得把“没被拒绝”',
    '用户一般的“好的/继续/开始/直接做/不用问了”',
    '只有任务确认卡自己的确认结果才算确认',
    '被闸门拒绝后，不得换工具',
    '不得修改、伪造或绕过任务卡状态',
    '动手前自检',
    '绕过任务卡不会因为结果正确就变成合规',
    '这份清单里没有运行命令',
  ]) assert.ok(PHASE_RULES.includes(phrase), phrase);
  assert.ok(PHASE_RULES.length > 4000, 'the constraints are spelled out instead of trimmed');
});

test('the plan gate, task guidance and refusal all say a plan or a quiet gate is not permission', () => {
  assert.match(PLAN_TEXT, /计划闸门覆盖所有改状态的方式/u);
  assert.match(PLAN_TEXT, /计划批准不是任务卡确认/u);
  assert.match(PLAN_TEXT, /发出计划提问卡后必须真的停下等待回答/u);
  assert.match(TASK_GUIDANCE, /A plan approval is not a task card confirmation/u);
  assert.match(TASK_GUIDANCE, /No confirmed card, no work/u);
  assert.match(TASK_GUIDANCE, /do not use `node:fs`/u);
  assert.match(TASK_GUIDANCE, /Pre-call check/u);
  assert.match(TASK_GUIDANCE, /A good result never makes a bypass compliant/u);
  assert.match(PENDING, /A plan approval, an ordinary typed yes or a tool not being refused is not confirmation/u);
  assert.match(PENDING, /Do not retry a refused call through another tool/u);
});

test('the recorded prompt snapshot carries the phase rules for Deeper PTC only, with the old clauses gone', () => {
  const prompts = readFileSync(new URL('../scripts/snapshots/prompts.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const piece = title => {
    const start = prompts.indexOf('<!-- piece: ' + title + ' -->\n');
    assert.ok(start >= 0, 'missing snapshot piece: ' + title);
    const body = prompts.slice(start).split('\n````text\n')[1];
    return body.slice(0, body.indexOf('\n````\n'));
  };
  assert.equal(piece('Section deeper-ptc:phase-rules (index) — deeper-ptc'), PHASE_RULES);
  assert.equal(piece('Section deeper-ptc:phase-rules (index) — subagent'), '(empty)');
  assert.equal(piece('Section deeper-ptc:phase-rules (index) — ptc'), '(empty)');
  for (const old of ['跑只读命令', '卡还没立就先立卡', '立刻开工，不等批准', '已经掌握足够信息就动手：']) {
    assert.equal(prompts.includes(old), false, 'old clause still in snapshot: ' + old);
  }
  const contract = JSON.parse(readFileSync(new URL('../scripts/snapshots/contract.json', import.meta.url), 'utf8'));
  const section = contract.sections.find(row => row.name === PHASE_SECTION_NAME);
  assert.ok(section);
  assert.equal(section.order, PHASE_SECTION_ORDER);
  assert.equal(section.owner, 'index');
  assert.equal(contract.exports['plan/phase-rules.mjs:PHASE_RULES'], PHASE_RULES);
});
