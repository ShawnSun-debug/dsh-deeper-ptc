// Single authoritative order registry for Deeper PTC system prompt sections and runtime context parts.
//
// Eliminates the three historical section-order collisions:
//   - 10189: deeper-ptc:env-context (now 10188) vs deeper-ptc:host (10189)
//   - 10195: deeper-ptc:reachability (now 10194.5) vs deeper-ptc:project-cards (10195)
//   - 10199: deeper-ptc:plan-gate (10199) vs deeper-ptc:deep-sleep (now 10200)

/**
 * Frozen mapping from every Deeper PTC `systemPrompt.section` name in `lib/`
 * to its unique, strictly ordered numeric position.
 */
export const PROMPT_ORDERS = Object.freeze({
  // Layer 1 — Host & Environment facts (10180–10191)
  'deeper-ptc:env-context': 10188,
  'deeper-ptc:host': 10189,
  'deeper-ptc:execution-environment': 10190,
  // Layer 2 — Lab, Progress, Asking & Tool policy (10192–10196.5)
  'deeper-ptc:plugin-lab': 10192,
  'deeper-ptc:progress': 10193,
  'deeper-ptc:asking': 10193.5,
  'deeper-ptc:tool-compatibility': 10194,
  'deeper-ptc:reachability': 10194.5,
  // Layer 3 — Collaboration, Cards & Board (10195–10197.5)
  'deeper-ptc:project-cards': 10195,
  'deeper-ptc:shared-board': 10195.5,
  // Layer 2 (preset overrides, kept at its existing 10196 slot)
  'deeper-ptc:tool-overrides': 10196,
  'deeper-ptc:conversation-cards': 10197,
  // Layer 4 — Task, Plan & Sleep protocols (10198–10200)
  'deeper-ptc:task': 10198,
  'deeper-ptc:plan-gate': 10199,
  'deeper-ptc:deep-sleep': 10200,
  // Layer 5 — Final arbiter phase rules
  'deeper-ptc:phase-rules': 10250,
});

/**
 * Frozen mapping for `registerPart` runtime context parts (`lib/context/context-parts.mjs`).
 *
 * Existing values mirror the live registrations across `lib/`. The intentional tie at 126
 * (`deep-sleep`, `phase-state`, `project-cards-state`) is broken deterministically by
 * `liveParts` using lexicographic part name order:
 *   `deeper-ptc:deep-sleep` < `deeper-ptc:phase-state` < `deeper-ptc:project-cards-state`.
 */
export const PART_ORDERS = Object.freeze({
  'deeper-ptc:tool-recovery': 122,
  'deeper-ptc:progress-reminder': 123,
  'deeper-ptc:task-reminder': 124,
  'deeper-ptc:task-state': 125,
  'deeper-ptc:phase-state': 126,
  'deeper-ptc:project-cards-state': 126,
  'deeper-ptc:deep-sleep': 126,
  'deeper-ptc:interventions': 127,
  'deeper-ptc:report-intervention': 128,
  'deeper-ptc:card-interruption': 129,
});

const ENV_CONTEXT = 'deeper-ptc:env-context';
const EXEC_ENV = 'deeper-ptc:execution-environment';
const PHASE_RULES = 'deeper-ptc:phase-rules';

/**
 * Validate a section order registry.
 * Checks finite numeric values, uniqueness, `env-context < execution-environment`,
 * and `phase-rules` strictly greater than every other section.
 * @returns {string[]} List of validation error messages (empty when valid).
 */
export function validatePromptOrders(orders = PROMPT_ORDERS) {
  if (!orders || typeof orders !== 'object' || Array.isArray(orders)) {
    return ['orders must be a plain object mapping section names to finite numbers'];
  }
  const errors = [];
  const seen = new Map();
  const entries = Object.entries(orders);
  for (const [name, value] of entries) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`${name}: order must be a finite number (got ${String(value)})`);
      continue;
    }
    const existing = seen.get(value);
    if (existing !== undefined) {
      errors.push(`duplicate order ${value}: ${existing} and ${name}`);
    } else {
      seen.set(value, name);
    }
  }

  const envOrder = Object.hasOwn(orders, ENV_CONTEXT) ? orders[ENV_CONTEXT] : undefined;
  const execOrder = Object.hasOwn(orders, EXEC_ENV) ? orders[EXEC_ENV] : undefined;
  if (typeof envOrder === 'number' && Number.isFinite(envOrder)
    && typeof execOrder === 'number' && Number.isFinite(execOrder)
    && envOrder >= execOrder) {
    errors.push(`${ENV_CONTEXT} (${envOrder}) must be strictly less than ${EXEC_ENV} (${execOrder})`);
  }

  const phaseOrder = Object.hasOwn(orders, PHASE_RULES) ? orders[PHASE_RULES] : undefined;
  if (typeof phaseOrder === 'number' && Number.isFinite(phaseOrder)) {
    for (const [name, value] of entries) {
      if (name === PHASE_RULES || typeof value !== 'number' || !Number.isFinite(value)) continue;
      if (phaseOrder <= value) {
        errors.push(`${PHASE_RULES} (${phaseOrder}) must be strictly greater than ${name} (${value})`);
      }
    }
  }

  return errors;
}

/** Return the canonical order number for a Deeper PTC prompt section, or throw if unknown. */
export function promptOrder(name) {
  if (typeof name !== 'string' || !Object.hasOwn(PROMPT_ORDERS, name)) {
    throw new RangeError(`Unknown Deeper PTC prompt section: ${String(name)}`);
  }
  return PROMPT_ORDERS[name];
}
