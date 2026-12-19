import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  BANNED_PATCH_PHRASES,
  BUDGETS,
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

test('CLI --report-only exits 0 and prints the budget table', async () => {
  const { stdout } = await execFileAsync(process.execPath, [lintScript, '--report-only'], { cwd: repoRoot });
  assert.match(stdout, /\|\s*Section\s*\|/);
  assert.match(stdout, /\|\s*phaseRules\s*\|/);
  assert.match(stdout, /\|\s*planGate\s*\|/);
  assert.match(stdout, /\|\s*planPending\s*\|/);
  assert.match(stdout, /\|\s*planApproved\s*\|/);
  assert.match(stdout, /\|\s*taskGuidance\s*\|/);
  assert.match(stdout, /\|\s*pendingRefusal\s*\|/);
  assert.match(stdout, /PASS:\s*0 violation\(s\)/);
});

test('CLI without --report-only exits 0 with zero violations on refactored repo', async () => {
  const { stdout } = await execFileAsync(process.execPath, [lintScript], { cwd: repoRoot });
  assert.match(stdout, /PASS:\s*0 violation\(s\)/);
});
