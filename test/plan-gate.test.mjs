// The plan gate is prompt-level on purpose, so what is testable is what it says and when it exists:
// the clause itself, the switch that registers it, and its silence outside Deep PTC.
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

const deepPtc = { session: { header: { agentPreset: 'deep-ptc' } } };

test('the gate clause names its trigger, both halves of the plan and the order', () => {
  assert.match(PLAN_TEXT, /\*\*Context\*\*/u);
  assert.match(PLAN_TEXT, /\*\*Verification\*\*/u);
  assert.match(PLAN_TEXT, /纯读、纯搜索、纯问答、纯解释\*\*不触发\*\*/u);
  assert.match(PLAN_TEXT, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(PLAN_TEXT, /不写文件、不改配置、不跑会改变状态的命令/u);
  assert.match(PLAN_TEXT, /ask_user/u);
  assert.match(PLAN_TEXT, /提问卡不可用时/u, 'a host without cards still gets a plan the user can approve');
});

test('the switch adds and removes the section, which stays empty outside Deep PTC', () => {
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
