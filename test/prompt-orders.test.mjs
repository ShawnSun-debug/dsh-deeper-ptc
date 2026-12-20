import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PART_ORDERS,
  PROMPT_ORDERS,
  promptOrder,
  validatePromptOrders,
} from '../lib/context/prompt-orders.mjs';

const libRoot = new URL('../lib/', import.meta.url);

function scanRegisteredSectionNames() {
  const found = new Set();
  const files = readdirSync(fileURLToPath(libRoot), { recursive: true })
    .map(name => String(name).replaceAll('\\', '/'))
    .filter(name => name.endsWith('.mjs'))
    .sort();

  for (const rel of files) {
    const source = readFileSync(new URL(rel, libRoot), 'utf8');
    if (!/systemPrompt\.section(?:\?\.)?\s*\(/u.test(source)) continue;

    // Collect top-level string constant definitions in the file so identifier names resolve cleanly.
    const constants = new Map();
    for (const match of source.matchAll(/^(?:export\s+)?const\s+([A-Z_][A-Z0-9_]*)\s*=\s*['"]([^'"]+)['"]/gmu)) {
      constants.set(match[1], match[2]);
    }

    for (const match of source.matchAll(/systemPrompt\.section(?:\?\.)?\s*\(\s*\{([^}]*)\}/gsu)) {
      const nameMatch = /\bname\s*:\s*(?:['"]([^'"]+)['"]|([A-Z_][A-Z0-9_]*))/u.exec(match[1]);
      assert.ok(nameMatch, `could not extract section name from ${rel}: ${match[0]}`);
      const resolved = nameMatch[1] ?? constants.get(nameMatch[2]);
      assert.ok(resolved, `could not resolve constant ${nameMatch[2]} in ${rel}`);
      found.add(resolved);
    }
  }
  return found;
}

test('PROMPT_ORDERS is frozen, valid, and has zero collisions', () => {
  assert.equal(Object.isFrozen(PROMPT_ORDERS), true);
  assert.deepEqual(validatePromptOrders(), []);

  const values = Object.values(PROMPT_ORDERS);
  assert.equal(new Set(values).size, values.length);
  for (const value of values) {
    assert.equal(typeof value, 'number');
    assert.equal(Number.isFinite(value), true);
  }
});

test('PROMPT_ORDERS covers every systemPrompt.section name registered across lib/', () => {
  const registered = scanRegisteredSectionNames();
  assert.equal(registered.size >= 16, true, `expected at least 16 sections, found ${registered.size}`);
  for (const name of registered) {
    assert.equal(Object.hasOwn(PROMPT_ORDERS, name), true, `missing section in PROMPT_ORDERS: ${name}`);
  }
  for (const name of Object.keys(PROMPT_ORDERS)) {
    assert.equal(registered.has(name), true, `stale section in PROMPT_ORDERS: ${name}`);
  }
});

test('PROMPT_ORDERS eliminates historical collisions and preserves layering invariants', () => {
  assert.notEqual(PROMPT_ORDERS['deeper-ptc:env-context'], PROMPT_ORDERS['deeper-ptc:host']);
  assert.notEqual(PROMPT_ORDERS['deeper-ptc:reachability'], PROMPT_ORDERS['deeper-ptc:project-cards']);
  assert.notEqual(PROMPT_ORDERS['deeper-ptc:plan-gate'], PROMPT_ORDERS['deeper-ptc:deep-sleep']);

  assert.equal(PROMPT_ORDERS['deeper-ptc:env-context'] < PROMPT_ORDERS['deeper-ptc:execution-environment'], true);
  const phase = PROMPT_ORDERS['deeper-ptc:phase-rules'];
  for (const [name, value] of Object.entries(PROMPT_ORDERS)) {
    if (name === 'deeper-ptc:phase-rules') continue;
    assert.equal(phase > value, true, `expected phase-rules (${phase}) > ${name} (${value})`);
  }
});

test('PART_ORDERS is frozen and places phase-state right after task-state', () => {
  assert.equal(Object.isFrozen(PART_ORDERS), true);
  assert.equal(PART_ORDERS['deeper-ptc:tool-recovery'], 122);
  assert.equal(PART_ORDERS['deeper-ptc:progress-reminder'], 123);
  assert.equal(PART_ORDERS['deeper-ptc:task-reminder'], 124);
  assert.equal(PART_ORDERS['deeper-ptc:task-state'], 125);
  assert.equal(PART_ORDERS['deeper-ptc:phase-state'], 126);
  assert.equal(PART_ORDERS['deeper-ptc:project-cards-state'], 126);
  assert.equal(PART_ORDERS['deeper-ptc:deep-sleep'], 126);
  assert.equal(PART_ORDERS['deeper-ptc:interventions'], 127);
  assert.equal(PART_ORDERS['deeper-ptc:report-intervention'], 128);
  assert.equal(PART_ORDERS['deeper-ptc:card-interruption'], 129);
});

test('validatePromptOrders catches non-finite values, duplicates, and out-of-order overrides', () => {
  assert.ok(validatePromptOrders(null).length > 0);
  assert.ok(validatePromptOrders([]).length > 0);

  const nonFinite = validatePromptOrders({
    ...PROMPT_ORDERS,
    'deeper-ptc:host': Number.NaN,
    'deeper-ptc:task': Number.POSITIVE_INFINITY,
  });
  assert.equal(nonFinite.some(err => err.includes('deeper-ptc:host')), true);
  assert.equal(nonFinite.some(err => err.includes('deeper-ptc:task')), true);

  const dup = validatePromptOrders({
    ...PROMPT_ORDERS,
    'deeper-ptc:env-context': PROMPT_ORDERS['deeper-ptc:host'],
  });
  assert.equal(dup.some(err => err.includes('duplicate order')), true);

  const badEnv = validatePromptOrders({
    ...PROMPT_ORDERS,
    'deeper-ptc:env-context': 10191,
    'deeper-ptc:execution-environment': 10190,
  });
  assert.equal(badEnv.some(err => err.includes('deeper-ptc:env-context') && err.includes('deeper-ptc:execution-environment')), true);

  const badPhase = validatePromptOrders({
    ...PROMPT_ORDERS,
    'deeper-ptc:phase-rules': 10199,
  });
  assert.equal(badPhase.some(err => err.includes('deeper-ptc:phase-rules') && err.includes('deeper-ptc:deep-sleep')), true);
});

test('promptOrder returns registered values and throws on unknown names', () => {
  assert.equal(promptOrder('deeper-ptc:phase-rules'), 10250);
  assert.equal(promptOrder('deeper-ptc:env-context'), 10188);
  assert.throws(() => promptOrder('deeper-ptc:does-not-exist'), RangeError);
  assert.throws(() => promptOrder('toString'), RangeError);
  assert.throws(() => promptOrder(undefined), RangeError);
});
