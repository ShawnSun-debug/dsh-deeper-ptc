// Static consistency lint for Deeper PTC prompt sections and refusal texts.
//
// Usage:
//   node scripts/check-prompt-lint.mjs               print report; exit 1 on any violation
//   node scripts/check-prompt-lint.mjs --report-only print report; always exit 0
//
// Module exports:
//   lintPrompts(input)          pure checker returning [{ rule, message }]
//   collectPromptInputs(root)   loads prompt texts, orders, policy and sources from a repo root

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CARD_ASK, READ_ONLY, REFUSED } from '../lib/interaction/unconfirmed-policy.mjs';
import { isMutating } from '../lib/interaction/mutating.mjs';
import { SHELL_TOOL_NAMES } from '../lib/interaction/shell-names.mjs';

export const BUDGETS = Object.freeze({
  phaseRules: 2200,
  planGate: 850,
  planPending: 140,
  planApproved: 220,
  taskGuidance: 4200,
  pendingRefusal: 600,
  envContext: 1200,
  reachability: 800,
  host: 700,
  progress: 450,
  askingWithCards: 500,
  askingWithoutCards: 450,
  toolCompatibility: 2000,
  projectCards: 1900,
  fusionPersonaSuffix: 40000,
  totalSections: 18000,
  totalSystemPrompt: 60000,
});

export const EXECUTION_ENVIRONMENT_ORDER = 10190;

// Refused before the task card is confirmed, yet intentionally open while a card waits: a subagent
// still reports to its parent by send_message, and timeline_tasks is planning, not authorization.
// Both are refused only while execution is held (lib/tasks/execution-control.mjs).
export const CARD_WAITS_EXEMPT = new Set(['send_message', 'timeline_tasks']);

const GATE_POLICY_COMPOSITES = Object.freeze(['task', 'project_cards', 'board']);

export const MANAGED_SHELLS = SHELL_TOOL_NAMES;

const SHELL_NAME_SOURCE = 'lib/interaction/shell-names.mjs';
const SHELL_LIST_SCAN_DIRS = Object.freeze(['lib', 'scripts', 'bench']);
const SHELL_LIST_RULE = 'shell-list-single-source';

export const SHELL_SCAN_FILES = Object.freeze([
  'lib/plan/phase-rules.mjs',
  'lib/plan/plan-gate.mjs',
  'lib/plan/plan-text.mjs',
  'lib/plan/plan-runtime.mjs',
  'lib/tasks/task-text.mjs',
  'lib/tasks/task-gate.mjs',
]);

export const COMPOSITE_POLICY_TOOLS = Object.freeze([
  'task',
  'project_cards',
  'context',
  'deep_ptc_tools',
  'board',
]);

export const BANNED_PATCH_PHRASES = Object.freeze([
  '其它段落里与它相反的说法',
  '最高裁决口径',
  '一律以本段为准',
  '绝对红线',
]);

const DENIAL_TAG = 'DENIED[TASK_UNCONFIRMED]';
const PENDING_REQUIRED_FIELDS = Object.freeze([
  DENIAL_TAG,
  'next_allowed_calls:',
  'do_not:',
  'shells_blocked:',
  'phase:',
]);
const UNAVAILABLE_REQUIRED_FIELDS = Object.freeze([
  DENIAL_TAG,
  'next_allowed_calls:',
  'phase: unavailable',
]);
const PLAN_DENIAL_TAG = 'DENIED[PLAN_UNAPPROVED]';
const PLAN_REFUSAL_STATUSES = Object.freeze(['none', 'pending', 'rejected', 'unknown']);
const PLAN_REFUSAL_REQUIRED_FIELDS = Object.freeze([
  PLAN_DENIAL_TAG,
  'blocked_tool:',
  'phase:',
  'next_allowed_calls:',
]);

const PEER_ORDER_KEYS = Object.freeze([
  'projectCardsOrder',
  'sharedBoardOrder',
  'taskOrder',
  'planGateOrder',
]);

const hasToken = (text, token) => new RegExp(`\\b${escapeRegExp(token)}\\b`).test(text);
const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asText = value => (typeof value === 'string' ? value : '');

function checkBudget(input, violations) {
  const sections = [
    ['phaseRules', BUDGETS.phaseRules],
    ['planGate', BUDGETS.planGate],
    ['planPending', BUDGETS.planPending],
    ['planApproved', BUDGETS.planApproved],
    ['taskGuidance', BUDGETS.taskGuidance],
    ['pendingRefusal', BUDGETS.pendingRefusal],
  ];
  for (const [key, limit] of sections) {
    const text = input[key];
    if (typeof text !== 'string') {
      violations.push({ rule: 'budget', message: `${key} is missing or not a string` });
      continue;
    }
    if (text.length > limit) {
      violations.push({
        rule: 'budget',
        message: `${key} length ${text.length} exceeds budget ${limit} (+${text.length - limit})`,
      });
    }
  }
  if (input.envContext !== undefined) {
    if (typeof input.envContext !== 'string') {
      violations.push({ rule: 'budget', message: `envContext is missing or not a string` });
    } else if (input.envContext.length > BUDGETS.envContext) {
      violations.push({
        rule: 'budget',
        message: `envContext length ${input.envContext.length} exceeds budget ${BUDGETS.envContext} (+${input.envContext.length - BUDGETS.envContext})`,
      });
    }
  }
  if (input.totalSections !== undefined) {
    if (typeof input.totalSections !== 'number' || !Number.isFinite(input.totalSections)) {
      violations.push({ rule: 'budget', message: `totalSections is not a finite number` });
    } else if (input.totalSections > BUDGETS.totalSections) {
      violations.push({
        rule: 'budget',
        message: `totalSections length ${input.totalSections} exceeds budget ${BUDGETS.totalSections} (+${input.totalSections - BUDGETS.totalSections})`,
      });
    }
  }
  if (input.totalSystemPrompt !== undefined) {
    if (typeof input.totalSystemPrompt !== 'number' || !Number.isFinite(input.totalSystemPrompt)) {
      violations.push({ rule: 'budget', message: `totalSystemPrompt is not a finite number` });
    } else if (input.totalSystemPrompt > BUDGETS.totalSystemPrompt) {
      violations.push({
        rule: 'budget',
        message: `totalSystemPrompt length ${input.totalSystemPrompt} exceeds budget ${BUDGETS.totalSystemPrompt} (+${input.totalSystemPrompt - BUDGETS.totalSystemPrompt})`,
      });
    }
  }
  if (input.phaseStateTexts && typeof input.phaseStateTexts === 'object') {
    const budget = typeof input.phaseStateBudget === 'number' && Number.isFinite(input.phaseStateBudget)
      ? input.phaseStateBudget
      : 220;
    for (const [state, text] of Object.entries(input.phaseStateTexts)) {
      const value = asText(text);
      if (value.length > budget) {
        violations.push({
          rule: 'budget',
          message: `phaseState.${state} length ${value.length} exceeds budget ${budget} (+${value.length - budget})`,
        });
      }
    }
  }
}

function checkEnvContextOrder(input, violations, phaseOrder) {
  if (input.envContextOrder === undefined) return;
  const envOrder = input.envContextOrder;
  if (typeof envOrder !== 'number' || !Number.isFinite(envOrder)) {
    violations.push({ rule: 'order-invariant', message: `envContextOrder is missing or not a finite number` });
    return;
  }
  if (!(envOrder < EXECUTION_ENVIRONMENT_ORDER)) {
    violations.push({
      rule: 'order-invariant',
      message: `envContextOrder (${envOrder}) must be strictly less than execution-environment order (${EXECUTION_ENVIRONMENT_ORDER})`,
    });
  }
  if (phaseOrder !== undefined && !(envOrder < phaseOrder)) {
    violations.push({
      rule: 'order-invariant',
      message: `envContextOrder (${envOrder}) must be strictly less than phaseRulesOrder (${phaseOrder})`,
    });
  }
}

function checkOrderInvariant(input, violations) {
  const phaseOrder = input.phaseRulesOrder;
  const phaseValid = typeof phaseOrder === 'number' && Number.isFinite(phaseOrder);
  if (!phaseValid) {
    violations.push({ rule: 'order-invariant', message: `phaseRulesOrder is missing or not a finite number` });
  } else {
    for (const key of PEER_ORDER_KEYS) {
      const peerOrder = input[key];
      if (typeof peerOrder !== 'number' || !Number.isFinite(peerOrder)) {
        violations.push({ rule: 'order-invariant', message: `${key} is missing or not a finite number` });
        continue;
      }
      if (!(phaseOrder > peerOrder)) {
        violations.push({
          rule: 'order-invariant',
          message: `phaseRulesOrder (${phaseOrder}) must be strictly greater than ${key} (${peerOrder})`,
        });
      }
    }
  }
  if (input.promptOrders && typeof input.promptOrders === 'object') {
    if (typeof input.validatePromptOrders === 'function') {
      for (const message of input.validatePromptOrders(input.promptOrders)) {
        violations.push({ rule: 'order-invariant', message });
      }
    }
    const expectedBoard = input.promptOrders['deeper-ptc:shared-board'];
    if (expectedBoard !== undefined && input.sharedBoardOrder !== undefined && input.sharedBoardOrder !== expectedBoard) {
      violations.push({
        rule: 'order-invariant',
        message: `sharedBoardOrder (${input.sharedBoardOrder}) does not match PROMPT_ORDERS['deeper-ptc:shared-board'] (${expectedBoard})`,
      });
    }
  }
  checkEnvContextOrder(input, violations, phaseValid ? phaseOrder : undefined);
}

function isCommentLine(line) {
  const trimmed = line.trimStart();
  return trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*');
}

function checkSingleShellSource(input, violations) {
  for (const key of ['phaseRules', 'planGate', 'pendingRefusal']) {
    const text = asText(input[key]);
    const mentioned = MANAGED_SHELLS.filter(shell => hasToken(text, shell));
    if (mentioned.length > 0 && mentioned.length < MANAGED_SHELLS.length) {
      const missing = MANAGED_SHELLS.filter(shell => !mentioned.includes(shell));
      violations.push({
        rule: 'single-shell-source',
        message: `${key} mentions [${mentioned.join(', ')}] but is missing managed shell(s): [${missing.join(', ')}]`,
      });
    }
  }

  const sources = input.sources;
  if (sources && typeof sources === 'object') {
    for (const [file, content] of Object.entries(sources)) {
      if (typeof content !== 'string') continue;
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (isCommentLine(line)) continue;
        if (!line.includes('`pwsh`')) continue;
        const missing = MANAGED_SHELLS.filter(shell => !hasToken(line, shell));
        if (missing.length > 0) {
          violations.push({
            rule: 'single-shell-source',
            message: `${file}:${i + 1} hardcodes \`pwsh\` without covering all managed shells (missing: [${missing.join(', ')}])`,
          });
        }
      }
    }
  }
}

const blankKeepingLines = text => text.replace(/[^\n]/gu, ' ');
const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '>', '+', '-', '*', '%', '~', '^']);
const REGEX_AFTER_WORDS = new Set(['return', 'case', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'do', 'else', 'yield', 'await', 'throw']);

function skipRegexLiteral(source, start) {
  let i = start + 1;
  let inClass = false;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') { i += 2; continue; }
    if (ch === '\n') return -1;
    if (ch === '[') inClass = true;
    else if (ch === ']') inClass = false;
    else if (ch === '/' && !inClass) {
      i++;
      while (i < source.length && /[a-z]/iu.test(source[i])) i++;
      return i;
    }
    i++;
  }
  return -1;
}

// Blank comments, regex literals and template text (keeping newlines) so bracket scanning sees
// only code, string literals and template interpolations.
function stripCommentsAndTemplates(source) {
  const scan = (start, stopAtBrace) => {
    let out = '';
    let i = start;
    let prev = '';
    let depth = 0;
    while (i < source.length) {
      const ch = source[i];
      const next = source[i + 1];
      if (stopAtBrace) {
        if (ch === '}' && depth === 0) return { out, end: i + 1 };
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (ch === '/' && next === '/') {
        let end = i;
        while (end < source.length && source[end] !== '\n') end++;
        out += blankKeepingLines(source.slice(i, end));
        i = end;
        continue;
      }
      if (ch === '/' && next === '*') {
        const close = source.indexOf('*/', i + 2);
        const end = close < 0 ? source.length : close + 2;
        out += blankKeepingLines(source.slice(i, end));
        i = end;
        continue;
      }
      if (ch === '/' && (REGEX_AFTER.has(prev) || REGEX_AFTER_WORDS.has(prev))) {
        const end = skipRegexLiteral(source, i);
        if (end !== -1) {
          out += blankKeepingLines(source.slice(i, end));
          i = end;
          prev = 'operand';
          continue;
        }
      }
      if (ch === '`') {
        let j = i + 1;
        let template = ' ';
        while (j < source.length) {
          const c = source[j];
          if (c === '\\') { template += source[j + 1] === '\n' ? ' \n' : '  '; j += 2; continue; }
          if (c === '`') { template += ' '; j++; break; }
          if (c === '$' && source[j + 1] === '{') {
            template += '  ';
            const inner = scan(j + 2, true);
            template += inner.out;
            j = inner.end;
            continue;
          }
          template += c === '\n' ? '\n' : ' ';
          j++;
        }
        out += template;
        i = j;
        prev = 'operand';
        continue;
      }
      if (ch === '\'' || ch === '"') {
        const start = i;
        i++;
        while (i < source.length && source[i] !== ch) i += source[i] === '\\' ? 2 : 1;
        i = Math.min(source.length, i + 1);
        out += source.slice(start, i);
        prev = 'operand';
        continue;
      }
      out += ch;
      if (!/\s/u.test(ch)) {
        if (/[\w$]/u.test(ch)) prev = i > 0 && /[\w$]/u.test(source[i - 1]) && /[\w$]/u.test(prev) ? prev + ch : ch;
        else prev = ch;
      }
      i++;
    }
    return { out, end: i };
  };
  return scan(0, false).out;
}

function quotedLiterals(segment) {
  const literals = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/gu;
  for (const match of segment.matchAll(re)) literals.push(match[1] ?? match[2]);
  return literals;
}

// A literal array/Set naming every managed shell in one place is a second hand-written shell list.
function shellListViolations(file, content) {
  if (file === SHELL_NAME_SOURCE || file.split('/').includes('test') || /\.test\.[cm]?js$/u.test(file)) return [];
  const code = stripCommentsAndTemplates(content);
  const stack = [];
  const starts = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '[') stack.push(i);
    else if (code[i] === ']' && stack.length > 0) {
      const start = stack.pop();
      const segment = code.slice(start + 1, i);
      if (segment.includes('[') || segment.includes(']')) continue;
      const literals = quotedLiterals(segment);
      if (SHELL_TOOL_NAMES.every(name => literals.includes(name))) starts.push(start);
    }
  }
  return starts.map(start => ({
    rule: SHELL_LIST_RULE,
    message: `${file}:${code.slice(0, start).split('\n').length} hand-writes a shell name list; derive it from SHELL_TOOL_NAMES in ${SHELL_NAME_SOURCE}`,
  }));
}

function checkShellListSources(input, violations) {
  const sources = input.managedSources;
  if (!sources || typeof sources !== 'object') return;
  for (const [file, content] of Object.entries(sources)) {
    if (typeof content !== 'string') continue;
    violations.push(...shellListViolations(file, content));
  }
}

function checkPolicyCoverage(input, violations) {
  const policy = input.policy;
  if (!policy || typeof policy !== 'object') {
    violations.push({ rule: 'policy-coverage', message: 'policy (UNCONFIRMED_TOOL_POLICY) is missing' });
    return;
  }
  const phaseRules = asText(input.phaseRules);
  const coveredClasses = new Set([READ_ONLY, CARD_ASK, REFUSED]);

  for (const [name, entry] of Object.entries(policy)) {
    if (typeof entry === 'string') {
      if (!coveredClasses.has(entry)) continue;
      if (entry === READ_ONLY && name === 'run_code') continue;
      if (!hasToken(phaseRules, name)) {
        violations.push({
          rule: 'policy-coverage',
          message: `phaseRules is missing top-level ${entry} tool \`${name}\``,
        });
      }
    }
  }

  for (const tool of COMPOSITE_POLICY_TOOLS) {
    const entry = policy[tool];
    if (!entry || typeof entry !== 'object') continue;
    if (!hasToken(phaseRules, tool)) {
      violations.push({
        rule: 'policy-coverage',
        message: `phaseRules is missing composite tool \`${tool}\``,
      });
    }
    for (const action of Object.keys(entry)) {
      if (action === 'default') continue;
      if (!hasToken(phaseRules, action)) {
        violations.push({
          rule: 'policy-coverage',
          message: `phaseRules is missing action \`${action}\` of composite tool \`${tool}\``,
        });
      }
    }
  }
}

function checkGatePolicyAlignment(input, violations) {
  const policy = input.policy;
  if (!policy || typeof policy !== 'object') return;
  const report = message => violations.push({ rule: 'gate-policy-alignment', message });
  const hint = 'is refused before confirmation but isMutating() is false, so CARD_WAITS would let it run while a card waits';
  for (const [name, entry] of Object.entries(policy)) {
    if (entry !== REFUSED || CARD_WAITS_EXEMPT.has(name)) continue;
    if (isMutating(name, name === 'cua' ? { method: 'click' } : {}) !== true) report(`tool \`${name}\` ${hint}`);
  }
  for (const tool of GATE_POLICY_COMPOSITES) {
    const entry = policy[tool];
    if (!entry || typeof entry !== 'object') continue;
    for (const [action, cls] of Object.entries(entry)) {
      if (action === 'default' || cls !== REFUSED) continue;
      if (isMutating(tool, { action }) !== true) report(`action \`${tool}.${action}\` ${hint}`);
    }
  }
  if (isMutating('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }) !== true) {
    report(`task action \`task.complete\` with verdicts ${hint}`);
  }
}

function checkNoConflictPatch(input, violations) {
  for (const key of ['phaseRules', 'planGate']) {
    const text = asText(input[key]);
    for (const phrase of BANNED_PATCH_PHRASES) {
      if (text.includes(phrase)) {
        violations.push({
          rule: 'no-conflict-patch',
          message: `${key} contains banned patch override phrase: "${phrase}"`,
        });
      }
    }
  }
}

function checkStructuredDenial(input, violations) {
  const pending = asText(input.pendingRefusal);
  for (const token of PENDING_REQUIRED_FIELDS) {
    if (!pending.includes(token)) {
      violations.push({
        rule: 'structured-denial',
        message: `pendingRefusal is missing required field/tag "${token}"`,
      });
    }
  }

  const unavailable = asText(input.unavailableRefusal);
  for (const token of UNAVAILABLE_REQUIRED_FIELDS) {
    if (!unavailable.includes(token)) {
      violations.push({
        rule: 'structured-denial',
        message: `unavailableRefusal is missing required field/tag "${token}"`,
      });
    }
  }

  const planRefusals = input.planRefusals;
  for (const status of PLAN_REFUSAL_STATUSES) {
    const text = planRefusals && typeof planRefusals === 'object' ? planRefusals[status] : undefined;
    if (typeof text !== 'string') {
      violations.push({
        rule: 'structured-denial',
        message: `planRefusals.${status} is missing or not a string`,
      });
      continue;
    }
    for (const token of PLAN_REFUSAL_REQUIRED_FIELDS) {
      if (!text.includes(token)) {
        violations.push({
          rule: 'structured-denial',
          message: `planRefusals.${status} is missing required field/tag "${token}"`,
        });
      }
    }
  }

  const extra = [
    ['cardWaitsRefusal', input.cardWaitsRefusal, ['DENIED[CARD_WAITS]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
    ['heldRefusal', input.heldRefusal, ['DENIED[EXECUTION_HELD]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
    ['deepSleepRefusal', input.deepSleepRefusal, ['DENIED[DEEP_SLEEP_NO_ASK]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
    ['subagentRefusal', input.subagentRefusal, ['DENIED[SUBAGENT_REPORT_TO_PARENT]', 'blocked_tool:', 'phase:', 'next_allowed_calls:']],
  ];
  for (const [key, value, fields] of extra) {
    if (value === undefined) continue;
    const text = asText(value);
    for (const token of fields) {
      if (!text.includes(token)) {
        violations.push({
          rule: 'structured-denial',
          message: `${key} is missing required field/tag "${token}"`,
        });
      }
    }
  }
}

const UNDEFINED_INTERPOLATION_RE = /\b(?:undefined|NaN|Infinity)\b/u;
const SLIM_BUDGET_KEYS = Object.freeze([
  'reachability',
  'host',
  'progress',
  'askingWithCards',
  'askingWithoutCards',
  'toolCompatibility',
  'projectCards',
  'fusionPersonaSuffix',
]);

function checkNoUndefinedInterpolation(input, violations) {
  const fields = [
    'phaseRules', 'planGate', 'planPending', 'planApproved', 'taskGuidance', 'envContext',
    ...SLIM_BUDGET_KEYS,
  ];
  for (const key of fields) {
    if (input[key] === undefined) continue;
    const text = asText(input[key]);
    const match = UNDEFINED_INTERPOLATION_RE.exec(text);
    if (match) {
      violations.push({
        rule: 'no-undefined-interpolation',
        message: `${key} contains literal "${match[0]}" (check default config/interpolation)`,
      });
    }
  }
}

function checkSlimBudgets(input, violations) {
  for (const key of SLIM_BUDGET_KEYS) {
    if (input[key] === undefined) continue;
    const len = asText(input[key]).length;
    if (len > BUDGETS[key]) {
      violations.push({
        rule: 'budget',
        message: `${key} length ${len} exceeds budget ${BUDGETS[key]} (+${len - BUDGETS[key]})`,
      });
    }
  }
}

/**
 * Pure static lint for Deeper PTC prompt sections, ordering, shell references,
 * policy coverage, banned override phrases, structured denial contracts,
 * and undefined/NaN/Infinity interpolation leaks.
 * @returns {Array<{ rule: string, message: string }>}
 */
export function lintPrompts(input = {}) {
  const violations = [];
  checkBudget(input, violations);
  checkSlimBudgets(input, violations);
  checkOrderInvariant(input, violations);
  checkSingleShellSource(input, violations);
  checkShellListSources(input, violations);
  checkPolicyCoverage(input, violations);
  checkGatePolicyAlignment(input, violations);
  checkNoConflictPatch(input, violations);
  checkStructuredDenial(input, violations);
  checkNoUndefinedInterpolation(input, violations);
  return violations;
}

function extractNumericConst(source, name) {
  const match = source.match(new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`));
  return match ? Number(match[1]) : undefined;
}

function defaultRepoRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
}

/**
 * Collect prompt inputs directly from a repository root without loading host-only modules.
 */
export async function collectPromptInputs(rootDir = defaultRepoRoot()) {
  const root = resolve(rootDir);
  const load = rel => import(pathToFileURL(join(root, rel)).href);
  const read = rel => readFileSync(join(root, rel), 'utf8');

  const [phaseMod, planMod, planTextMod, planRuntimeMod, taskTextMod, taskGateMod, policyMod, gateMod, controlMod, envMod, denialsMod, ordersMod, phaseStateMod, rulesMod, progressMod, toolRulesMod, projectCardsMod, boardMod, sleepMod, modelRulesMod] = await Promise.all([
    load('lib/plan/phase-rules.mjs'),
    load('lib/plan/plan-gate.mjs'),
    load('lib/plan/plan-text.mjs'),
    load('lib/plan/plan-runtime.mjs'),
    load('lib/tasks/task-text.mjs'),
    load('lib/tasks/task-gate.mjs'),
    load('lib/interaction/unconfirmed-policy.mjs'),
    load('lib/interaction/gate.mjs'),
    load('lib/tasks/execution-control.mjs'),
    load('lib/environment/env-context.mjs'),
    load('lib/tasks/task-denials.mjs'),
    load('lib/context/prompt-orders.mjs'),
    load('lib/plan/phase-state-part.mjs'),
    load('lib/environment/rules.mjs'),
    load('lib/context/progress.mjs'),
    load('lib/tools/tool-rules.mjs'),
    load('lib/project/project-cards.mjs'),
    load('lib/board/board-context.mjs'),
    load('lib/sleep/sleep-context.mjs'),
    load('lib/preset/model-rules.mjs'),
  ]);

  const boardContextSrc = read('lib/board/board-context.mjs');
  const interactionSrc = read('lib/interaction/interaction.mjs');
  const progressSrc = read('lib/context/progress.mjs');
  const fusionPersona = JSON.parse(read('lib/preset/persona-fusion.json'));

  const sources = Object.fromEntries(SHELL_SCAN_FILES.map(rel => [rel, read(rel)]));
  const managedSources = {};
  for (const dir of SHELL_LIST_SCAN_DIRS) {
    for (const entry of readdirSync(join(root, dir), { recursive: true })) {
      const rel = `${dir}/${String(entry).replaceAll('\\', '/')}`;
      if (rel.endsWith('.mjs')) managedSources[rel] = read(rel);
    }
  }

  const phaseRules = phaseMod.PHASE_RULES;
  const planGate = planMod.PLAN_TEXT;
  const planPending = planTextMod.PLAN_PENDING_TEXT;
  const planApproved = planTextMod.PLAN_APPROVED_TEXT;
  const planRefusals = Object.fromEntries(
    PLAN_REFUSAL_STATUSES.map(status => [status, planRuntimeMod.planRefusal({ status })]),
  );
  const taskGuidance = taskTextMod.TASK_GUIDANCE;
  const pendingRefusal = taskGateMod.PENDING;
  const unavailableRefusal = taskGateMod.UNAVAILABLE;
  const cardWaitsRefusal = gateMod.CARD_WAITS;
  const heldRefusal = controlMod.HELD;
  const envProbe = envMod.createEnvContextProbe({ env: {}, readFile: () => '', homedir: '' });
  const envContext = envMod.formatEnvContext(envProbe.get(), envMod.DEFAULT_ENV_CONTEXT_CONFIG);
  const deepSleepRefusal = denialsMod.deepSleepNoAskDenial({ name: 'ui_card' });
  const subagentRefusal = denialsMod.subagentReportDenial({ name: 'ui_card' }, 'report to the parent');
  const reachability = rulesMod.reachabilityText({ questionCards: true });
  const host = progressMod.HOST_GUIDANCE;
  const progress = progressMod.PROGRESS_GUIDANCE;
  const askingWithCards = progressMod.ASKING_WITH_CARDS;
  const askingWithoutCards = progressMod.ASKING_WITHOUT_CARDS;
  const askingDelegation = progressSrc.match(/'\\n(Delegation:[^']+)'/u)?.[1] ?? '';
  const toolCompatibility = toolRulesMod.compatibilityPolicy;
  const projectCards = projectCardsMod.promptRules(projectCardsMod.blankDoc(), { deep: true, sharedBoard: true });
  const sharedBoard = asText(boardMod.BOARD_RULES);
  const deepSleep = asText(sleepMod.SLEEP_RULES);
  const conversationCards = interactionSrc.match(/const GUIDANCE = '([^']+)';/u)?.[1] ?? '';
  const executionEnvironment = asText(modelRulesMod.environmentText('wsl'));
  const fusionPersonaSuffix = String(fusionPersona?.suffix ?? '');

  return {
    phaseRules,
    planGate,
    planPending,
    planApproved,
    planRefusals,
    taskGuidance,
    pendingRefusal,
    unavailableRefusal,
    cardWaitsRefusal,
    heldRefusal,
    deepSleepRefusal,
    subagentRefusal,
    envContext,
    reachability,
    host,
    progress,
    askingWithCards,
    askingWithoutCards,
    toolCompatibility,
    projectCards,
    fusionPersonaSuffix,
    envContextOrder: envMod.ENV_CONTEXT_ORDER,
    totalSections: phaseRules.length + planGate.length + taskGuidance.length + pendingRefusal.length + envContext.length,
    totalSystemPrompt: String(fusionPersona?.prefix ?? '').length
      + fusionPersonaSuffix.length
      + phaseRules.length
      + planGate.length
      + taskGuidance.length
      + envContext.length
      + executionEnvironment.length
      + reachability.length
      + host.length
      + progress.length
      + askingWithCards.length
      + (askingDelegation ? askingDelegation.length + 1 : 0)
      + toolCompatibility.length
      + projectCards.length
      + sharedBoard.length
      + conversationCards.length
      + deepSleep.length,
    phaseRulesOrder: phaseMod.PHASE_SECTION_ORDER,
    planGateOrder: planMod.SECTION_ORDER,
    projectCardsOrder: ordersMod.promptOrder('deeper-ptc:project-cards'),
    sharedBoardOrder: extractNumericConst(boardContextSrc, 'BOARD_SECTION_ORDER'),
    taskOrder: ordersMod.promptOrder('deeper-ptc:task'),
    promptOrders: ordersMod.PROMPT_ORDERS,
    validatePromptOrders: ordersMod.validatePromptOrders,
    phaseStateTexts: phaseStateMod.PHASE_STATE_TEXTS,
    phaseStateBudget: phaseStateMod.PHASE_STATE_BUDGET,
    policy: policyMod.UNCONFIRMED_TOOL_POLICY,
    sources,
    managedSources,
  };
}

function formatTable(input) {
  const rows = [
    ['Section', 'Chars', 'Budget', 'Order', 'Status'],
    ['---', '---', '---', '---', '---'],
    [
      'phaseRules',
      String(asText(input.phaseRules).length),
      `<= ${BUDGETS.phaseRules}`,
      String(input.phaseRulesOrder ?? '-'),
      asText(input.phaseRules).length <= BUDGETS.phaseRules ? 'OK' : 'OVER',
    ],
    [
      'planGate',
      String(asText(input.planGate).length),
      `<= ${BUDGETS.planGate}`,
      String(input.planGateOrder ?? '-'),
      asText(input.planGate).length <= BUDGETS.planGate ? 'OK' : 'OVER',
    ],
    [
      'planPending',
      String(asText(input.planPending).length),
      `<= ${BUDGETS.planPending}`,
      String(input.planGateOrder ?? '-'),
      asText(input.planPending).length <= BUDGETS.planPending ? 'OK' : 'OVER',
    ],
    [
      'planApproved',
      String(asText(input.planApproved).length),
      `<= ${BUDGETS.planApproved}`,
      String(input.planGateOrder ?? '-'),
      asText(input.planApproved).length <= BUDGETS.planApproved ? 'OK' : 'OVER',
    ],
    [
      'taskGuidance',
      String(asText(input.taskGuidance).length),
      `<= ${BUDGETS.taskGuidance}`,
      String(input.taskOrder ?? '-'),
      asText(input.taskGuidance).length <= BUDGETS.taskGuidance ? 'OK' : 'OVER',
    ],
    [
      'pendingRefusal',
      String(asText(input.pendingRefusal).length),
      `<= ${BUDGETS.pendingRefusal}`,
      '-',
      asText(input.pendingRefusal).length <= BUDGETS.pendingRefusal ? 'OK' : 'OVER',
    ],
    [
      'unavailableRefusal',
      String(asText(input.unavailableRefusal).length),
      '-',
      '-',
      '-',
    ],
    [
      'envContext',
      String(asText(input.envContext).length),
      `<= ${BUDGETS.envContext}`,
      String(input.envContextOrder ?? '-'),
      input.envContext === undefined ? '-' : (asText(input.envContext).length <= BUDGETS.envContext ? 'OK' : 'OVER'),
    ],
    [
      'fusionPersonaSuffix',
      String(asText(input.fusionPersonaSuffix).length),
      `<= ${BUDGETS.fusionPersonaSuffix}`,
      '-',
      asText(input.fusionPersonaSuffix).length <= BUDGETS.fusionPersonaSuffix ? 'OK' : 'OVER',
    ],
    [
      'totalSections',
      String(input.totalSections ?? '-'),
      `<= ${BUDGETS.totalSections}`,
      '-',
      typeof input.totalSections === 'number' && input.totalSections <= BUDGETS.totalSections ? 'OK' : 'OVER',
    ],
    [
      'totalSystemPrompt',
      String(input.totalSystemPrompt ?? '-'),
      `<= ${BUDGETS.totalSystemPrompt}`,
      '-',
      typeof input.totalSystemPrompt === 'number' && input.totalSystemPrompt <= BUDGETS.totalSystemPrompt ? 'OK' : 'OVER',
    ],
    [
      'projectCards (order)',
      '-',
      '-',
      String(input.projectCardsOrder ?? '-'),
      '-',
    ],
    [
      'sharedBoard (order)',
      '-',
      '-',
      String(input.sharedBoardOrder ?? '-'),
      '-',
    ],
  ];

  if (input.phaseStateTexts && typeof input.phaseStateTexts === 'object') {
    const budget = typeof input.phaseStateBudget === 'number' ? input.phaseStateBudget : 220;
    const maxLen = Math.max(0, ...Object.values(input.phaseStateTexts).map(v => asText(v).length));
    rows.push(['phaseState (max)', String(maxLen), `<= ${budget}`, '126 (part)', maxLen <= budget ? 'OK' : 'OVER']);
  }

  if (input.promptOrders && typeof input.promptOrders === 'object') {
    const shown = new Set([
      'deeper-ptc:phase-rules',
      'deeper-ptc:plan-gate',
      'deeper-ptc:task',
      'deeper-ptc:env-context',
      'deeper-ptc:project-cards',
      'deeper-ptc:shared-board',
    ]);
    const extra = Object.entries(input.promptOrders)
      .filter(([name]) => !shown.has(name))
      .sort((a, b) => a[1] - b[1]);
    for (const [name, order] of extra) {
      rows.push([`${name.replace(/^deeper-ptc:/u, '')} (order)`, '-', '-', String(order), '-']);
    }
  }

  const widths = rows[0].map((_, col) => Math.max(...rows.map(row => row[col].length)));
  return rows.map((row, idx) => {
    const padded = row.map((cell, col) => (idx === 1 ? '-'.repeat(widths[col]) : cell.padEnd(widths[col])));
    return `| ${padded.join(' | ')} |`;
  }).join('\n');
}

async function main() {
  const reportOnly = process.argv.includes('--report-only');
  const input = await collectPromptInputs();
  const violations = lintPrompts(input);

  console.log('Prompt Static Consistency Report');
  console.log('');
  console.log(formatTable(input));
  console.log('');

  if (violations.length === 0) {
    console.log('PASS: 0 violation(s)');
    process.exitCode = 0;
    return;
  }

  console.log(`Violations (${violations.length}):`);
  for (const v of violations) {
    console.log(`  [${v.rule}] ${v.message}`);
  }
  console.log('');
  if (reportOnly) {
    console.log(`REPORT-ONLY: ${violations.length} violation(s) found (exiting 0)`);
    process.exitCode = 0;
  } else {
    console.log(`FAIL: ${violations.length} violation(s) found`);
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await main();
}
