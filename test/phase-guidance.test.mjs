// Phase rules are a compact, structured Protocol Block positioned after project-cards,
// shared-board, task and plan-gate so recency keeps the active phase contract last.
// Tool lists are derived from the confirmation gate's single permission table, and the
// section dynamically prunes its text by session phase (unconfirmed/waiting/hold/confirmed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PHASE_CONFIRMED_RULES,
  PHASE_HOLD_RULES,
  PHASE_ORDER_TEXT,
  PHASE_RULES,
  PHASE_SECTION_NAME,
  PHASE_SECTION_ORDER,
  PHASE_WAITING_RULES,
  installPhaseRules,
  renderPhaseRules,
  resolvePhase,
} from '../lib/plan/phase-rules.mjs';
import { SECTION_NAME as PLAN_SECTION_NAME, SECTION_ORDER as PLAN_SECTION_ORDER, installPlanGate } from '../lib/plan/plan-gate.mjs';
import { CARD_ASK, PRE_CARD, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, toolNamesOf, unconfirmedAccess } from '../lib/interaction/unconfirmed-policy.mjs';

const SHELL_TOOLS = toolNamesOf(REFUSED).filter(name => ['pwsh', 'bash', 'zsh', 'fl_bash'].includes(name));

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

const confirmedState = {
  v: 1, turn: 1, rev: 2, draft: null,
  versions: [{ v: 1, seq: 1, via: 'new', items: [] }],
  progress: {}, messages: [], rounds: 0, paused: false, tasks: [],
};
const heldConfirmedState = { ...confirmedState, hold: { reason: 'user paused', source: 'model', seq: 2 } };
const pendingState = { ...confirmedState, draft: { rev: 1, items: [] } };
const closedState = { ...confirmedState, closed: { status: 'done', seq: 2 } };

test('phase rules register for Deeper PTC main sessions only, strictly after other policy sections', () => {
  const h = harness();
  let on = true;
  let listener;
  const tasks = { api: { read: () => ({ v: 1, draft: null, versions: [], progress: {}, messages: [], rounds: 0, paused: false, tasks: [] }) } };
  installPhaseRules(h.ctx, {
    enabled: () => on,
    watch: fn => { listener = fn; return () => { listener = undefined; }; },
    tasks,
    awaiting: () => false,
  });
  const entry = h.sections.get(PHASE_SECTION_NAME);
  assert.ok(entry);
  assert.equal(entry.order, 10250);
  assert.equal(entry.order, PHASE_SECTION_ORDER);
  assert.equal(entry.interpolate, false);
  for (const other of [10195, 10195.5, 10198, 10199, PLAN_SECTION_ORDER]) {
    assert.ok(PHASE_SECTION_ORDER > other, `phase rules (${PHASE_SECTION_ORDER}) must come after ${other}`);
  }
  assert.equal(entry.text({ agent: deepPtc }), PHASE_RULES);
  assert.equal(entry.text({ agent: subagent }), '', 'a subagent does not get main-session phase rules');
  assert.equal(entry.text({ agent: plainPtc }), '', 'other presets are untouched');
  assert.equal(entry.text({ agent: {} }), '');
  assert.equal(entry.text({}), '');
  on = false;
  listener();
  assert.equal(h.sections.has(PHASE_SECTION_NAME), false, 'task-system switch removes phase rules');
  on = true;
  listener();
  assert.equal(h.sections.has(PHASE_SECTION_NAME), true);
});

test('turning the plan gate switch off leaves phase rules in place', () => {
  const h = harness();
  installPlanGate(h.ctx, { enabled: () => false });
  installPhaseRules(h.ctx, { enabled: () => true, tasks: { api: undefined }, awaiting: () => false });
  assert.equal(h.sections.has(PLAN_SECTION_NAME), false);
  assert.equal(h.sections.get(PHASE_SECTION_NAME)?.text({ agent: deepPtc }), PHASE_RULES);
  const source = readFileSync(new URL('../lib/index.mjs', import.meta.url), 'utf8');
  const line = source.split('\n').find(row => row.includes('installPhaseRules('));
  assert.ok(line, 'index registers phase rules');
  assert.doesNotMatch(line, /planGate/u, 'registration must not read the plan gate switch');
  assert.match(line, /taskSystem/u);
});

test('PHASE_RULES is a compact Protocol Block within budget and free of legacy conflict patches', () => {
  assert.ok(PHASE_RULES.length <= 2000, `PHASE_RULES too long: ${PHASE_RULES.length}`);
  assert.ok(PHASE_WAITING_RULES.length <= 300, `PHASE_WAITING_RULES too long: ${PHASE_WAITING_RULES.length}`);
  assert.ok(PHASE_HOLD_RULES.length <= 300, `PHASE_HOLD_RULES too long: ${PHASE_HOLD_RULES.length}`);
  assert.ok(PHASE_CONFIRMED_RULES.length <= 450, `PHASE_CONFIRMED_RULES too long: ${PHASE_CONFIRMED_RULES.length}`);

  for (const heading of [
    'PHASE: UNCONFIRMED',
    'ORDER: plan approval -> task card confirmation -> work',
    'ALLOWED',
    'BLOCKED:',
    'TRANSITION:',
    'ON_DENIAL:',
  ]) assert.ok(PHASE_RULES.includes(heading), `missing section: ${heading}`);

  assert.match(PHASE_ORDER_TEXT, /计划批准 → 任务卡确认 → 动手/u);
  assert.match(PHASE_ORDER_TEXT, /草稿不算授权/u);
  assert.ok(PHASE_RULES.includes(PHASE_ORDER_TEXT));
  assert.match(PHASE_RULES, /task action=ask\/file\/propose/u);
  assert.match(PHASE_RULES, /纯问答免卡/u);
  assert.match(PHASE_RULES, /task\(ask\|file\|propose\|read\)/u);
  assert.match(PHASE_RULES, /run_code.*node:fs.*node:child_process.*worker_threads.*import\(\).*eval.*new Function.*fetch/u);
  assert.match(PHASE_RULES, /带 verdict 的 complete/u);
  assert.match(PHASE_RULES, /未知工具\/action/u);
  assert.match(PHASE_RULES, /连只读命令也不可用/u);
  assert.match(PHASE_RULES, /计划批准\/口头同意\/沉默\/未报错\/未被拦截均不算确认/u);

  for (const removed of [
    '最高裁决口径',
    '其它段落里与它相反的说法',
    '一律以本段为准',
    '绝对红线',
    '硬禁令',
    '动手前自检',
    '绕过任务卡不会因为结果正确就变成合规',
  ]) assert.equal(PHASE_RULES.includes(removed), false, `legacy patch phrase remained: ${removed}`);
});

test('prompt tool and shell lists are dynamically derived from UNCONFIRMED_TOOL_POLICY', () => {
  const line = needle => {
    const found = PHASE_RULES.split('\n').find(row => row.startsWith(needle));
    assert.ok(found, `missing line starting with ${needle}`);
    return found;
  };
  const readOnlyLine = line('- read-only: ');
  const readOnlyExpected = toolNamesOf(READ_ONLY).filter(name => name !== 'run_code');
  assert.deepEqual(readOnlyLine.slice('- read-only: '.length).split(', '), readOnlyExpected);
  assert.equal(unconfirmedAccess('run_code', {}), READ_ONLY);
  assert.equal(readOnlyExpected.includes('run_code'), false);

  const cardAskLine = line('- card/ask: ');
  assert.deepEqual(cardAskLine.slice('- card/ask: '.length).split(', '), [...toolNamesOf(CARD_ASK)]);

  const toolsLine = line('- tools: ');
  assert.deepEqual(toolsLine.slice('- tools: '.length).split(', '), [...toolNamesOf(REFUSED)]);

  const shellLine = line('- shell: ');
  for (const tool of ['pwsh', 'bash', 'zsh', 'fl_bash']) {
    assert.ok(SHELL_TOOLS.includes(tool), `SHELL_TOOLS includes ${tool}`);
    assert.ok(shellLine.includes(tool), `shell line includes ${tool}`);
  }

  const taskLine = line('- task: ');
  for (const [action, cls] of Object.entries(UNCONFIRMED_TOOL_POLICY.task)) {
    if (action === 'default') continue;
    assert.ok(taskLine.includes(action), `task line includes ${action}`);
    assert.equal(unconfirmedAccess('task', { action }), cls);
  }
  assert.equal(unconfirmedAccess('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }), REFUSED);

  for (const tool of ['project_cards', 'context', 'deep_ptc_tools', 'board']) {
    const row = line(`- ${tool}: `);
    for (const [action, cls] of Object.entries(UNCONFIRMED_TOOL_POLICY[tool])) {
      if (action === 'default') continue;
      assert.ok(row.includes(action), `${tool} line includes ${action}`);
      assert.equal(
        unconfirmedAccess(tool, tool === 'context' ? { op: action } : { action }),
        cls,
      );
    }
  }
  const boardLine = line('- board: ');
  for (const action of ['list', 'get', 'claim']) assert.ok(boardLine.includes(action));
  for (const action of ['post', 'update', 'release', 'complete', 'reopen']) assert.ok(boardLine.includes(action));
  assert.ok(boardLine.includes('领取'));
  assert.equal(unconfirmedAccess('board', { action: 'claim' }), PRE_CARD);

  const source = readFileSync(new URL('../lib/plan/phase-rules.mjs', import.meta.url), 'utf8');
  assert.match(source, /from '\.\.\/interaction\/unconfirmed-policy\.mjs'/u);
  assert.doesNotMatch(source, /`pwsh`/u, 'must not hardcode backticked pwsh prose');
  assert.match(source, /toolNamesOf\(REFUSED\)\.filter\(/u);
});

test('resolvePhase and renderPhaseRules dynamically prune rules with fail-closed behavior', () => {
  const session = { id: 's1' };

  assert.equal(resolvePhase(null, { tasks: { api: { read: () => confirmedState } }, awaiting: () => false }), 'unconfirmed');
  assert.equal(resolvePhase(session, { tasks: { api: undefined }, awaiting: () => false }), 'unconfirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => { throw new Error('boom'); } } }, awaiting: () => false }), 'unconfirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => pendingState } }, awaiting: () => false }), 'unconfirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => closedState } }, awaiting: () => false }), 'unconfirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => confirmedState } }, awaiting: () => true }), 'waiting');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => heldConfirmedState } }, awaiting: () => false }), 'hold');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => heldConfirmedState } }, awaiting: () => true }), 'waiting');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => confirmedState } }, awaiting: () => false }), 'confirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => confirmedState } }, awaiting: () => { throw new Error('ledger fail'); } }), 'unconfirmed', 'awaiting error must never fail open to confirmed');
  assert.equal(resolvePhase(session, { tasks: { api: { read: () => heldConfirmedState } }, awaiting: () => { throw new Error('ledger fail'); } }), 'hold');

  assert.equal(renderPhaseRules('waiting'), PHASE_WAITING_RULES);
  assert.match(PHASE_WAITING_RULES, /PHASE: WAITING/u);
  assert.match(PHASE_WAITING_RULES, /\[Card answer\]/u);

  assert.equal(renderPhaseRules('hold'), PHASE_HOLD_RULES);
  assert.match(PHASE_HOLD_RULES, /PHASE: HOLD/u);
  assert.match(PHASE_HOLD_RULES, /暂停/u);

  assert.equal(renderPhaseRules('confirmed'), PHASE_CONFIRMED_RULES);
  assert.match(PHASE_CONFIRMED_RULES, /PHASE: CONFIRMED/u);
  assert.match(PHASE_CONFIRMED_RULES, /task action=adjust/u);
  assert.match(PHASE_CONFIRMED_RULES, /task action=progress/u);
  assert.match(PHASE_CONFIRMED_RULES, /requiresHostShutdown:\s*true/u);

  assert.equal(renderPhaseRules('unconfirmed'), PHASE_RULES);
  assert.equal(renderPhaseRules('unknown'), PHASE_RULES);

  const h = harness();
  let state = confirmedState;
  let waiting = false;
  installPhaseRules(h.ctx, { enabled: () => true, tasks: { api: { read: () => state } }, awaiting: () => waiting });
  const textFn = h.sections.get(PHASE_SECTION_NAME).text;
  // Dynamic phase transitions now emit through deeper-ptc:phase-state (registerPart),
  // so the systemPrompt section stays static at PHASE_RULES for KV caching.
  assert.equal(textFn({ agent: deepPtc }), PHASE_RULES);
  waiting = true;
  assert.equal(textFn({ agent: deepPtc }), PHASE_RULES);
  waiting = false;
  state = heldConfirmedState;
  assert.equal(textFn({ agent: deepPtc }), PHASE_RULES);
  state = pendingState;
  assert.equal(textFn({ agent: deepPtc }), PHASE_RULES);
});
