// The plan gate classifies writes in the prompt and enforces "plan before task card" at runtime,
// so tests check its compact phase-specific texts, dynamic shell derivation, switch registration,
// and silence outside Deeper PTC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAN_CONFIRMED_TEXT, PLAN_TEXT, SECTION_NAME, SECTION_ORDER, installPlanGate } from '../lib/plan/plan-gate.mjs';
import { PLAN_APPROVED_TEXT, PLAN_PENDING_TEXT } from '../lib/plan/plan-text.mjs';
import { PHASE_ORDER_TEXT, PHASE_SECTION_ORDER } from '../lib/plan/phase-rules.mjs';
import { REFUSED, toolNamesOf } from '../lib/interaction/unconfirmed-policy.mjs';

const SHELL_TOOLS = toolNamesOf(REFUSED).filter(name => ['pwsh', 'bash', 'zsh', 'fl_bash'].includes(name));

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
const confirmedState = {
  v: 1, turn: 1, rev: 2, draft: null,
  versions: [{ v: 1, seq: 1, via: 'new', items: [] }],
  progress: {}, messages: [], rounds: 0, paused: false, tasks: [],
};
const heldConfirmedState = { ...confirmedState, hold: { reason: 'paused', source: 'model', seq: 2 } };
const pendingState = { ...confirmedState, draft: { rev: 1, items: [] } };

test('PLAN_TEXT, phase texts, and PLAN_CONFIRMED_TEXT fit budgets and retain core invariants', () => {
  assert.equal(SECTION_NAME, 'deeper-ptc:plan-gate');
  assert.equal(SECTION_ORDER, 10199);
  assert.ok(SECTION_ORDER < PHASE_SECTION_ORDER, 'plan gate comes before phase rules');
  assert.ok(PLAN_TEXT.length <= 650, `PLAN_TEXT too long: ${PLAN_TEXT.length}`);
  assert.ok(PLAN_PENDING_TEXT.length <= 120, `PLAN_PENDING_TEXT too long: ${PLAN_PENDING_TEXT.length}`);
  assert.ok(PLAN_APPROVED_TEXT.length <= 200, `PLAN_APPROVED_TEXT too long: ${PLAN_APPROVED_TEXT.length}`);
  assert.ok(PLAN_CONFIRMED_TEXT.length <= 160, `PLAN_CONFIRMED_TEXT too long: ${PLAN_CONFIRMED_TEXT.length}`);

  assert.match(PLAN_TEXT, /\*\*Context\*\*/u);
  assert.match(PLAN_TEXT, /\*\*Verification\*\*/u);
  assert.match(PLAN_TEXT, /`ui_card` 提问卡（`kind: 'question'`/u);
  assert.match(PLAN_TEXT, /标题以「计划审批」开头/u);
  assert.match(PLAN_TEXT, /不可用时发消息等待/u);
  assert.match(PLAN_TEXT, /发出后立即停下等待/u);
  assert.match(PLAN_TEXT, /计划批准 != 任务卡确认/u);
  assert.match(PLAN_TEXT, /未获批前运行时会拒绝 `task action=propose`/u);
  assert.match(PLAN_TEXT, /task action=file/u);
  assert.match(PLAN_TEXT, /task action=propose/u);
  assert.match(PLAN_TEXT, /Node API\/子进程\/动态 import\/联网写入/u);
  assert.match(PLAN_TEXT, /计划批准 → 任务卡确认 → 动手/u);
  assert.ok(PLAN_TEXT.includes(PHASE_ORDER_TEXT));
  assert.doesNotMatch(PLAN_TEXT, /跑只读命令/u);
  assert.doesNotMatch(PLAN_TEXT, /卡还没立就先立卡/u);

  for (const shell of ['pwsh', 'bash', 'zsh', 'fl_bash']) {
    assert.ok(SHELL_TOOLS.includes(shell), `SHELL_TOOLS includes ${shell}`);
    assert.ok(PLAN_TEXT.includes('`' + shell + '`'), `PLAN_TEXT includes ${shell}`);
  }
  const source = readFileSync(new URL('../lib/plan/plan-gate.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /`pwsh`/u, 'must not hardcode backticked pwsh prose');
  assert.doesNotMatch(source, /prompt-level on purpose/u, 'header comment updated for runtime gate');
  assert.match(source, /toolNamesOf\(REFUSED\)\.filter\(/u);

  assert.match(PLAN_PENDING_TEXT, /计划审批卡等待用户回答/u);
  assert.match(PLAN_APPROVED_TEXT, /task action=file/u);
  assert.match(PLAN_APPROVED_TEXT, /task action=propose/u);
  assert.match(PLAN_CONFIRMED_TEXT, /重大新改动|扩大已确认范围/u);
  assert.match(PLAN_CONFIRMED_TEXT, /task action=adjust/u);
});

test('installPlanGate switches text per task confirmation and plan phase', () => {
  const h = harness();
  let state;
  let api = { read: () => state };
  let plan = { status: 'none' };
  let plans = () => plan;
  installPlanGate(h.ctx, {
    enabled: () => true,
    tasks: { get api() { return api; } },
    plans: session => plans(session),
  });
  const textFn = h.sections.get(SECTION_NAME).text;

  // Confirmed unheld task wins even when plan status is pending or none.
  state = confirmedState;
  plan = { status: 'pending' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_CONFIRMED_TEXT);

  // Held or unconfirmed tasks fall through to plan status.
  state = heldConfirmedState;
  plan = { status: 'approved' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_APPROVED_TEXT);

  state = pendingState;
  plan = { status: 'approved' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_APPROVED_TEXT);

  plan = { status: 'pending' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_PENDING_TEXT);

  for (const status of ['none', 'rejected', 'unknown', 'off']) {
    plan = { status };
    assert.equal(textFn({ agent: deepPtc }), PLAN_TEXT, `status=${status}`);
  }

  // Closed task uses plan phase.
  state = { ...confirmedState, closed: { status: 'done', seq: 2 } };
  plan = { status: 'approved' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_APPROVED_TEXT);

  // Errors fail closed to PLAN_TEXT.
  plans = () => { throw new Error('plan unreadable'); };
  assert.equal(textFn({ agent: deepPtc }), PLAN_TEXT);

  plans = () => plan;
  plan = { status: 'approved' };
  api = { read: () => { throw new Error('unreadable'); } };
  assert.equal(textFn({ agent: deepPtc }), PLAN_TEXT);

  api = undefined;
  assert.equal(textFn({ agent: deepPtc }), PLAN_APPROVED_TEXT);
  plan = { status: 'none' };
  assert.equal(textFn({ agent: deepPtc }), PLAN_TEXT);
});

test('the switch adds and removes the section, which stays empty outside Deeper PTC', () => {
  const h = harness();
  let on = true;
  let listener;
  installPlanGate(h.ctx, {
    enabled: () => on,
    watch: fn => { listener = fn; return () => { listener = undefined; }; },
    tasks: { api: undefined },
    plans: () => ({ status: 'none' }),
  });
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
