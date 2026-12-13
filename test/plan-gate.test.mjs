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
  assert.match(PLAN_TEXT, /读、搜、问答、解释免闸门/u);
  assert.match(PLAN_TEXT, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(PLAN_TEXT, /不写文件、不改配置、不跑会改变状态的命令/u);
  assert.match(PLAN_TEXT, /`ui_card` 提问卡（`kind: 'question'`/u);
  assert.match(PLAN_TEXT, /提问卡不可用时/u, 'a host without cards still gets a plan the user can approve');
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
