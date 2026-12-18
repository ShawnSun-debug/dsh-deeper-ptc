// The plan gate is prompt-level on purpose, so what is testable is what it says and when it exists:
// the clause itself, the switch that registers it, and its silence outside Deeper PTC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_TEXT, SECTION_NAME, SECTION_ORDER, installPlanGate } from '../lib/plan/plan-gate.mjs';

function harness() {
  const sections = new Map();
  const effects = [];
  const ctx = {
    on: () => {},
    effect: fn => { effects.push(fn()); },
    get: () => ({ presetForSession: session => session?.header?.agentPreset }),
    systemPrompt: { section: row => { sections.set(row.name, row); return () => sections.delete(row.name); } },
  };
  return { ctx, sections, effects };
}

const deepPtc = { session: { header: { agentPreset: 'deeper-ptc' } } };

test('the gate clause names its trigger, both halves of the plan and the order', () => {
  assert.match(PLAN_TEXT, /\*\*Context\*\*/u);
  assert.match(PLAN_TEXT, /\*\*Verification\*\*/u);
  assert.match(PLAN_TEXT, /\*\*没有例外\*\*/u);
  assert.match(PLAN_TEXT, /优先于任何"小任务直接做"的判断/u, 'the gate overrides the persona\'s small-task shortcut');
  assert.match(PLAN_TEXT, /用 `read`、`glob`、`grep` 等只读工具读、搜，以及问答、解释免闸门/u);
  assert.match(PLAN_TEXT, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(PLAN_TEXT, /不写文件、不改配置、不跑会改变状态的命令/u);
  assert.match(PLAN_TEXT, /`ui_card` 提问卡（`kind: 'question'`/u);
  assert.match(PLAN_TEXT, /提问卡不可用时/u, 'a host without cards still gets a plan the user can approve');
  assert.doesNotMatch(PLAN_TEXT, /跑只读命令/u, 'no shell command is promised before the plan is approved');
  assert.match(PLAN_TEXT, /`pwsh` 在任务卡确认前不可用/u);
  assert.match(PLAN_TEXT, /只读的 shell 命令也不可用/u);
  assert.match(PLAN_TEXT, /会改状态的工作先提交计划并获批/u);
  assert.match(PLAN_TEXT, /随后才提交任务卡确认卡/u);
  assert.match(PLAN_TEXT, /草稿不算授权/u);
  assert.match(PLAN_TEXT, /两道都过才动手/u);
  assert.doesNotMatch(PLAN_TEXT, /卡还没立就先立卡/u, 'a plan-stage draft does not turn the order around');
});

test('the gate says a plan approval is not the card confirmation and covers run_code side effects', () => {
  assert.match(PLAN_TEXT, /计划闸门覆盖所有改状态的方式/u);
  assert.match(PLAN_TEXT, /Node API、子进程、动态 import、联网写入/u);
  assert.match(PLAN_TEXT, /计划批准不是任务卡确认/u);
  assert.match(PLAN_TEXT, /口头同意、批准计划、“继续”都不算/u);
  assert.match(PLAN_TEXT, /发出计划提问卡后必须真的停下等待回答/u);
  assert.match(PLAN_TEXT, /shell 和 Node 直调都不算“只读调查”/u);
});

test('the switch adds and removes the section, which stays empty outside Deeper PTC', () => {
  const h = harness();
  let on = true;
  let listener;
  installPlanGate(h.ctx, { enabled: () => on, watch: fn => { listener = fn; return () => { listener = undefined; }; } });
  assert.equal(h.sections.has(SECTION_NAME), true, 'on by default');
  const entry = h.sections.get(SECTION_NAME);
  assert.equal(entry.order, SECTION_ORDER);
  assert.match(entry.text({ agent: deepPtc }), /计划闸门/u);
  assert.equal(entry.text({ agent: { session: { header: { agentPreset: 'ptc' } } } }), '', 'other presets are untouched');
  assert.equal(entry.text({ agent: {} }), '');

  on = false;
  listener();
  assert.equal(h.sections.has(SECTION_NAME), false, 'turning the switch off removes the clause');
  on = true;
  listener();
  assert.equal(h.sections.has(SECTION_NAME), true, 'and turning it back on restores it');
});
