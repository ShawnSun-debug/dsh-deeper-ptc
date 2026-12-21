import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  BANNED_PATCH_PHRASES,
  BUDGETS,
  CARD_WAITS_EXEMPT,
  collectPromptInputs,
  lintPrompts,
} from '../scripts/check-prompt-lint.mjs';
import {
  CARD_ASK,
  PRE_CARD,
  READ_ONLY,
  REFUSED,
  UNCONFIRMED_TOOL_POLICY,
} from '../lib/interaction/unconfirmed-policy.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lintScript = resolve(repoRoot, 'scripts/check-prompt-lint.mjs');

function makePolicyText(policy = UNCONFIRMED_TOOL_POLICY) {
  const top = [];
  for (const [name, entry] of Object.entries(policy)) {
    if (typeof entry === 'string' && !(entry === READ_ONLY && name === 'run_code')) {
      top.push(name);
    }
  }
  const composites = ['task', 'project_cards', 'context', 'deep_ptc_tools', 'board']
    .filter(name => policy[name] && typeof policy[name] === 'object')
    .map(name => `${name}: ${Object.keys(policy[name]).filter(k => k !== 'default').join(', ')}`);
  return `Phase rules\n${top.join(' ')}\n${composites.join('\n')}`;
}

function makeValidFixture() {
  const phaseRules = makePolicyText();
  const planGate = 'Plan gate before edits. Shells blocked: pwsh, bash, zsh, fl_bash.';
  const taskGuidance = 'Task guidance concise.';
  const pendingRefusal = [
    'DENIED[TASK_UNCONFIRMED]',
    'phase: pending',
    'next_allowed_calls: task.read, task.ask, task.file, task.propose',
    'do_not: retry via another tool or Node API',
    'shells_blocked: pwsh, bash, zsh, fl_bash',
  ].join('\n');
  const unavailableRefusal = [
    'DENIED[TASK_UNCONFIRMED]',
    'phase: unavailable',
    'next_allowed_calls: task.read',
  ].join('\n');

  const makePlanRefusal = status => [
    'DENIED[PLAN_UNAPPROVED]',
    'blocked_tool: task(action=propose)',
    `phase: plan-${status}`,
    'next_allowed_calls: submit or wait',
  ].join('\n');

  return {
    phaseRules,
    planGate,
    planPending: 'Plan pending.',
    planApproved: 'Plan approved.',
    planRefusals: {
      none: makePlanRefusal('none'),
      pending: makePlanRefusal('pending'),
      rejected: makePlanRefusal('rejected'),
      unknown: makePlanRefusal('unknown'),
    },
    taskGuidance,
    pendingRefusal,
    unavailableRefusal,
    totalSections: phaseRules.length + planGate.length + taskGuidance.length + pendingRefusal.length,
    phaseRulesOrder: 10200,
    projectCardsOrder: 10195,
    sharedBoardOrder: 10195.5,
    taskOrder: 10198,
    planGateOrder: 10199,
    policy: UNCONFIRMED_TOOL_POLICY,
    sources: {
      'lib/plan/phase-rules.mjs': '// `pwsh` comment is ignored\nexport const X = "no hardcoded shell";\n',
      'lib/plan/plan-gate.mjs': 'export const Y = shells.join(", ");\n',
      'lib/plan/plan-text.mjs': 'export const P = "phase texts";\n',
      'lib/plan/plan-runtime.mjs': 'export const R = "plan gate";\n',
      'lib/tasks/task-text.mjs': 'export const Z = "`pwsh`, `bash`, `zsh`, `fl_bash`";\n',
      'lib/tasks/task-gate.mjs': 'export const W = "blocked";\n',
    },
  };
}

test('compliant synthetic fixture produces no violations', () => {
  const violations = lintPrompts(makeValidFixture());
  assert.deepEqual(violations, []);
});

test('budget rule reports section and totalSections overruns', () => {
  const checks = [
    ['phaseRules', BUDGETS.phaseRules + 1],
    ['planGate', BUDGETS.planGate + 1],
    ['planPending', BUDGETS.planPending + 1],
    ['planApproved', BUDGETS.planApproved + 1],
    ['taskGuidance', BUDGETS.taskGuidance + 1],
    ['pendingRefusal', BUDGETS.pendingRefusal + 1],
  ];
  for (const [key, len] of checks) {
    const fixture = makeValidFixture();
    fixture[key] = fixture[key].padEnd(len, 'x');
    const violations = lintPrompts(fixture);
    assert.ok(violations.some(v => v.rule === 'budget' && v.message.includes(key)), `expected budget violation for ${key}`);
  }

  const overTotal = makeValidFixture();
  overTotal.totalSections = BUDGETS.totalSections + 1;
  assert.ok(lintPrompts(overTotal).some(v => v.rule === 'budget' && v.message.includes('totalSections')));

  const noTotal = makeValidFixture();
  delete noTotal.totalSections;
  assert.deepEqual(lintPrompts(noTotal), []);
});

test('order-invariant rule requires phaseRulesOrder strictly greater than every peer order', () => {
  for (const peerKey of ['projectCardsOrder', 'sharedBoardOrder', 'taskOrder', 'planGateOrder']) {
    const equalFixture = makeValidFixture();
    equalFixture.phaseRulesOrder = equalFixture[peerKey];
    const eqViolations = lintPrompts(equalFixture);
    assert.ok(eqViolations.some(v => v.rule === 'order-invariant' && v.message.includes(peerKey)));

    const lowerFixture = makeValidFixture();
    lowerFixture.phaseRulesOrder = lowerFixture[peerKey] - 1;
    const lowViolations = lintPrompts(lowerFixture);
    assert.ok(lowViolations.some(v => v.rule === 'order-invariant' && v.message.includes(peerKey)));
  }
});

test('single-shell-source rule flags partial shell lists and hardcoded pwsh literals', () => {
  const missingFlBash = makeValidFixture();
  missingFlBash.planGate = 'Shells blocked: pwsh, bash, zsh.';
  const v1 = lintPrompts(missingFlBash);
  assert.ok(v1.some(v => v.rule === 'single-shell-source' && v.message.includes('planGate') && v.message.includes('fl_bash')));

  const missingInRefusal = makeValidFixture();
  missingInRefusal.pendingRefusal = missingInRefusal.pendingRefusal.replace('pwsh, bash, zsh, fl_bash', 'pwsh');
  const v2 = lintPrompts(missingInRefusal);
  assert.ok(v2.some(v => v.rule === 'single-shell-source' && v.message.includes('pendingRefusal') && v.message.includes('fl_bash')));

  const hardcodedSource = makeValidFixture();
  hardcodedSource.sources = {
    ...hardcodedSource.sources,
    'lib/plan/plan-gate.mjs': 'export const TEXT = "Do not run `pwsh` before confirmation";',
  };
  const v3 = lintPrompts(hardcodedSource);
  assert.ok(v3.some(v => v.rule === 'single-shell-source' && v.message.includes('lib/plan/plan-gate.mjs:1')));

  const mentionsOnlyBash = makeValidFixture();
  mentionsOnlyBash.taskGuidance = 'Unchecked section';
  mentionsOnlyBash.planGate = 'Do not run bash here.';
  const v4 = lintPrompts(mentionsOnlyBash);
  assert.ok(v4.some(v => v.rule === 'single-shell-source' && v.message.includes('planGate') && v.message.includes('pwsh')));
});

test('shell-list-single-source rule flags hand-written four-shell lists in managed sources but not comments, tests or the single source', () => {
  const fixture = makeExtendedFixture();
  fixture.managedSources = {
    'lib/environment/rules.mjs': "const SHELL_TOOLS = new Set(['bash', 'pwsh', 'zsh', 'fl_bash']);",
    'lib/environment/approval-jobs.mjs': [
      'const SHELL_TOOLS = new Set([',
      "  'bash', 'pwsh',",
      "  'zsh', 'fl_bash',",
      ']);',
    ].join('\n'),
    'scripts/check-prompt-lint.mjs': "export const MANAGED_SHELLS = Object.freeze(['pwsh', 'bash', 'zsh', 'fl_bash']);",
    'lib/interaction/shell-names.mjs': "export const SHELL_TOOL_NAMES = Object.freeze(['pwsh', 'bash', 'zsh', 'fl_bash']);",
    'lib/interaction/mutating.mjs': "const MUTATING = new Set(['write', ...SHELL_TOOL_NAMES, 'virtual_dsh']);",
    'lib/interaction/card-execution.mjs': "export const CARD_SHELL_TOOLS = new Set(SHELL_TOOL_NAMES);",
    'bench/fresh-session-eval.mjs': "const SHELL_NAMES = new Set(['pwsh', 'bash', 'zsh', 'fl_bash']);",
    'lib/environment/sleep-shell.mjs': "const re = /^[\"']\\r?\\n/u;\n// ['pwsh', 'bash', 'zsh', 'fl_bash']",
    'lib/interaction/template.mjs': "const names = `${new Set(['pwsh', 'bash', 'zsh', 'fl_bash']).size}`;",
    'lib/plan/phase-rules.mjs': [
      "// ['pwsh', 'bash', 'zsh', 'fl_bash']",
      "/* new Set(['bash', 'pwsh', 'zsh', 'fl_bash']) */",
      'export const X = "no literal list";',
    ].join('\n'),
    'test/recurrence.test.mjs': "const shells = ['pwsh', 'bash', 'zsh', 'fl_bash'];",
  };
  const violations = lintPrompts(fixture).filter(v => v.rule === 'shell-list-single-source');
  assert.equal(violations.length, 5, JSON.stringify(violations));
  assert.deepEqual(
    violations.map(v => v.message.split(' ')[0]).sort(),
    ['bench/fresh-session-eval.mjs:1', 'lib/environment/approval-jobs.mjs:1', 'lib/environment/rules.mjs:1', 'lib/interaction/template.mjs:1', 'scripts/check-prompt-lint.mjs:1'],
  );
  assert.deepEqual(lintPrompts(makeValidFixture()), [], 'fixtures without managedSources keep passing');
});

test('collectPromptInputs scans lib, scripts and bench sources', async () => {
  const { managedSources } = await collectPromptInputs();
  for (const prefix of ['lib/', 'scripts/', 'bench/']) {
    assert.ok(Object.keys(managedSources).some(file => file.startsWith(prefix)), `${prefix} sources are scanned`);
  }
});

test('policy-coverage rule checks top-level tools (excluding run_code) and composite actions', () => {
  const syntheticPolicy = {
    read: READ_ONLY,
    run_code: READ_ONLY,
    ui_card: CARD_ASK,
    pwsh: REFUSED,
    bash: REFUSED,
    zsh: REFUSED,
    fl_bash: REFUSED,
    write: REFUSED,
    task: { default: REFUSED, read: READ_ONLY, propose: CARD_ASK, assign: REFUSED },
    project_cards: { default: REFUSED, read: READ_ONLY, clarify: REFUSED },
    context: { default: REFUSED, list: READ_ONLY },
    deep_ptc_tools: { default: REFUSED, load: READ_ONLY },
    board: { default: REFUSED, list: READ_ONLY, claim: PRE_CARD, reopen: REFUSED },
  };

  // Without run_code in phaseRules, it should still pass.
  const valid = makeValidFixture();
  valid.policy = syntheticPolicy;
  valid.phaseRules = makePolicyText(syntheticPolicy);
  assert.ok(!valid.phaseRules.includes('run_code'));
  assert.deepEqual(lintPrompts(valid), []);

  // Dropping a REFUSED top-level tool must fail.
  const dropTool = makeValidFixture();
  dropTool.policy = syntheticPolicy;
  dropTool.phaseRules = makePolicyText(syntheticPolicy).replace(/\bwrite\b/g, '');
  assert.ok(lintPrompts(dropTool).some(v => v.rule === 'policy-coverage' && v.message.includes('write')));

  // Dropping a composite action must fail.
  const dropAction = makeValidFixture();
  dropAction.policy = syntheticPolicy;
  dropAction.phaseRules = makePolicyText(syntheticPolicy).replace(/\breopen\b/g, '');
  assert.ok(lintPrompts(dropAction).some(v => v.rule === 'policy-coverage' && v.message.includes('reopen')));
});

test('no-conflict-patch rule rejects every banned override phrase in phaseRules and planGate', () => {
  for (const key of ['phaseRules', 'planGate']) {
    for (const phrase of BANNED_PATCH_PHRASES) {
      const fixture = makeValidFixture();
      fixture[key] += `\n${phrase}`;
      const violations = lintPrompts(fixture);
      assert.ok(
        violations.some(v => v.rule === 'no-conflict-patch' && v.message.includes(key) && v.message.includes(phrase)),
        `expected no-conflict-patch for ${key} with "${phrase}"`,
      );
    }
  }
});

test('structured-denial rule enforces required tags and fields on pending and unavailable refusals', () => {
  const pendingFields = ['DENIED[TASK_UNCONFIRMED]', 'next_allowed_calls:', 'do_not:', 'shells_blocked:', 'phase:'];
  for (const field of pendingFields) {
    const fixture = makeValidFixture();
    fixture.pendingRefusal = fixture.pendingRefusal.replace(field, '');
    const violations = lintPrompts(fixture);
    assert.ok(
      violations.some(v => v.rule === 'structured-denial' && v.message.includes('pendingRefusal') && v.message.includes(field)),
      `expected structured-denial for pendingRefusal missing ${field}`,
    );
  }

  const unavailableFields = ['DENIED[TASK_UNCONFIRMED]', 'next_allowed_calls:', 'phase: unavailable'];
  for (const field of unavailableFields) {
    const fixture = makeValidFixture();
    fixture.unavailableRefusal = fixture.unavailableRefusal.replace(field, '');
    const violations = lintPrompts(fixture);
    assert.ok(
      violations.some(v => v.rule === 'structured-denial' && v.message.includes('unavailableRefusal') && v.message.includes(field)),
      `expected structured-denial for unavailableRefusal missing ${field}`,
    );
  }

  const planFields = ['DENIED[PLAN_UNAPPROVED]', 'blocked_tool:', 'phase:', 'next_allowed_calls:'];
  for (const status of ['none', 'pending', 'rejected', 'unknown']) {
    const missingStatus = makeValidFixture();
    delete missingStatus.planRefusals[status];
    assert.ok(
      lintPrompts(missingStatus).some(v => v.rule === 'structured-denial' && v.message.includes(`planRefusals.${status}`)),
      `expected structured-denial for missing planRefusals.${status}`,
    );
    for (const field of planFields) {
      const fixture = makeValidFixture();
      fixture.planRefusals[status] = fixture.planRefusals[status].replace(field, '');
      const violations = lintPrompts(fixture);
      assert.ok(
        violations.some(v => v.rule === 'structured-denial' && v.message.includes(`planRefusals.${status}`) && v.message.includes(field)),
        `expected structured-denial for planRefusals.${status} missing ${field}`,
      );
    }
  }
});

function makeExtendedFixture() {
  const fixture = makeValidFixture();
  fixture.envContextOrder = 10189;
  fixture.envContext = '## 运行环境基准（对话前注入）\n- 系统：linux x64, Node v24.21.0';
  const refusal = (tag, tool) => [tag, `blocked_tool: ${tool}`, 'phase: test', 'next_allowed_calls: read'].join('\n');
  fixture.deepSleepRefusal = refusal('DENIED[DEEP_SLEEP_NO_ASK]', 'ui_card');
  fixture.subagentRefusal = refusal('DENIED[SUBAGENT_REPORT_TO_PARENT]', 'ui_card');
  return fixture;
}

test('gate-policy-alignment accepts the real policy and reports REFUSED tools or actions that CARD_WAITS would let through', () => {
  assert.deepEqual(lintPrompts(makeValidFixture()), [], 'legacy synthetic fixture without the optional fields still passes');
  assert.deepEqual(lintPrompts(makeExtendedFixture()), []);
  assert.deepEqual([...CARD_WAITS_EXEMPT].sort(), ['send_message', 'timeline_tasks']);

  const tool = makeValidFixture();
  tool.policy = { ...tool.policy, sleep_unreviewed: REFUSED };
  assert.ok(lintPrompts(tool).some(v => v.rule === 'gate-policy-alignment' && v.message.includes('sleep_unreviewed')),
    'a REFUSED top-level tool missing from the mutating set is reported');

  const action = makeValidFixture();
  action.policy = { ...action.policy, task: { ...action.policy.task, cancel: REFUSED } };
  assert.ok(lintPrompts(action).some(v => v.rule === 'gate-policy-alignment' && v.message.includes('task.cancel')),
    'a REFUSED composite action missing from the mutating set is reported');

  const exempt = makeValidFixture();
  assert.ok(!lintPrompts(exempt).some(v => v.rule === 'gate-policy-alignment' && /send_message|timeline_tasks/u.test(v.message)),
    'send_message and timeline_tasks are the explicit CARD_WAITS exemptions');
  assert.ok(!lintPrompts(exempt).some(v => v.rule === 'gate-policy-alignment' && v.message.includes('cua')),
    'cua is checked with a mutating method');
});

test('order-invariant checks envContextOrder against execution-environment and phaseRulesOrder, and envContext has a budget', () => {
  assert.deepEqual(lintPrompts(makeExtendedFixture()), []);

  const atExecution = makeExtendedFixture();
  atExecution.envContextOrder = 10190;
  assert.ok(lintPrompts(atExecution).some(v => v.rule === 'order-invariant' && v.message.includes('envContextOrder') && v.message.includes('10190')),
    'envContextOrder must be strictly below the execution-environment section');

  const atPhase = makeExtendedFixture();
  atPhase.envContextOrder = atPhase.phaseRulesOrder;
  assert.ok(lintPrompts(atPhase).some(v => v.rule === 'order-invariant' && v.message.includes('envContextOrder') && v.message.includes('phaseRulesOrder')),
    'envContextOrder must be strictly below phaseRulesOrder');

  for (const value of ['10189', Number.NaN, null]) {
    const fixture = makeExtendedFixture();
    fixture.envContextOrder = value;
    assert.ok(lintPrompts(fixture).some(v => v.rule === 'order-invariant' && v.message.includes('envContextOrder') && v.message.includes('finite')),
      `envContextOrder ${String(value)} is not a finite number`);
  }

  const over = makeExtendedFixture();
  over.envContext = 'x'.repeat(BUDGETS.envContext + 1);
  assert.ok(lintPrompts(over).some(v => v.rule === 'budget' && v.message.includes('envContext') && v.message.includes('exceeds')),
    'the default env-context section has a length budget');
  assert.equal(lintPrompts(makeExtendedFixture()).length, 0, 'a default-sized env-context section fits the budget');
});

test('structured-denial checks deepSleepRefusal and subagentRefusal tags and fields', () => {
  const cases = [
    ['deepSleepRefusal', ['DENIED[DEEP_SLEEP_NO_ASK]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
    ['subagentRefusal', ['DENIED[SUBAGENT_REPORT_TO_PARENT]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
  ];
  for (const [key, fields] of cases) {
    for (const field of fields) {
      const fixture = makeExtendedFixture();
      fixture[key] = fixture[key].replace(field, '');
      assert.ok(lintPrompts(fixture).some(v => v.rule === 'structured-denial' && v.message.includes(key) && v.message.includes(field)),
        `expected structured-denial for ${key} missing ${field}`);
    }
    const missing = makeExtendedFixture();
    delete missing[key];
    assert.ok(!lintPrompts(missing).some(v => v.rule === 'structured-denial' && v.message.includes(key)),
      `${key} stays optional for legacy synthetic fixtures`);
  }
});

test('CLI --report-only exits 0 and prints the budget table', async () => {
  const { stdout } = await execFileAsync(process.execPath, [lintScript, '--report-only'], { cwd: repoRoot });
  assert.match(stdout, /\|\s*Section\s*\|/);
  assert.match(stdout, /\|\s*phaseRules\s*\|/);
  assert.match(stdout, /\|\s*planGate\s*\|/);
  assert.match(stdout, /\|\s*planPending\s*\|/);
  assert.match(stdout, /\|\s*planApproved\s*\|/);
  assert.match(stdout, /\|\s*taskGuidance\s*\|/);
  assert.match(stdout, /\|\s*pendingRefusal\s*\|/);
  assert.match(stdout, /\|\s*envContext\s*\|/);
  assert.match(stdout, /PASS:\s*0 violation\(s\)/);
});

test('no-undefined-interpolation rule catches literal undefined, NaN and Infinity leaks', () => {
  for (const token of ['undefined', 'NaN', 'Infinity']) {
    const bad = makeExtendedFixture();
    bad.reachability = `Polling more than ${token} times is refused.`;
    const violations = lintPrompts(bad);
    assert.ok(violations.some(v => v.rule === 'no-undefined-interpolation' && v.message.includes('reachability') && v.message.includes(token)),
      `should catch ${token}`);
  }
  const over = makeExtendedFixture();
  over.fusionPersonaSuffix = 'x'.repeat(BUDGETS.fusionPersonaSuffix + 1);
  assert.ok(lintPrompts(over).some(v => v.rule === 'budget' && v.message.includes('fusionPersonaSuffix')));
  const overPrompt = makeExtendedFixture();
  overPrompt.totalSystemPrompt = BUDGETS.totalSystemPrompt + 1;
  assert.ok(lintPrompts(overPrompt).some(v => v.rule === 'budget' && v.message.includes('totalSystemPrompt')));
});

test('CLI without --report-only exits 0 with zero violations on refactored repo', async () => {
  const { stdout } = await execFileAsync(process.execPath, [lintScript], { cwd: repoRoot });
  assert.match(stdout, /PASS:\s*0 violation\(s\)/);
});
