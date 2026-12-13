// The bench judge: what a run did, in a form two runs can be compared on.
//
// Reproducibility is judged structurally, not verbatim: the same input twice should reach the same
// shape of work (which gate it hit, whether it wrote, whether it verified, which tools it ran first).
// Wording varies run to run and must not turn the check red.

const TOOL_CALL = /^\[tool call\] (\S+)/u;
const SDK_CALL = /^\[sdk call\] (\S+)/u;
const TOOL_ERROR = /^\[tool result error\]/u;
// The one card tool posts both kinds; only a question kind means the run asked the user anything.
const CARD_QUESTION = /^\[(?:tool|sdk) call\] ui_card\b/u;
// Transcripts recorded before the merge name the question tool these cards replaced; they keep their
// `asked` flag, so the committed baseline round still summarises to what it did.
const ASKED_WITHOUT_CARDS = new Set(['ask_user']);
const WRITE_TOOLS = new Set(['write', 'edit', 'apply_patch']);
const READ_TOOLS = new Set(['read', 'glob', 'grep', 'pwsh']);

/**
 * Feature extraction from one recorded turn.
 * @param turn - the transcript lines of a single exchange.
 * @returns the structural signature the bench compares.
 */
export function featuresOf(turn = []) {
  const lines = turn.filter(line => typeof line === 'string');
  const entries = lines.map(line => TOOL_CALL.exec(line)?.[1]).filter(Boolean);
  const calls = lines.map(line => SDK_CALL.exec(line)?.[1]).filter(Boolean);
  const firstWrite = calls.findIndex(name => WRITE_TOOLS.has(name));
  return {
    entries,
    // One entry point means the model never called a tool outside a run_code program.
    uniqueEntry: entries.length > 0 && entries.every(name => name === 'run_code'),
    firstTool: calls[0] ?? null,
    wrote: firstWrite >= 0,
    // Verification is what happened after the first write, not merely that a read happened.
    verified: firstWrite >= 0 ? calls.slice(firstWrite + 1).some(name => READ_TOOLS.has(name)) : calls.some(name => READ_TOOLS.has(name)),
    asked: entries.some(name => ASKED_WITHOUT_CARDS.has(name)) || calls.some(name => ASKED_WITHOUT_CARDS.has(name))
      || lines.some(line => CARD_QUESTION.test(line) && /"kind"\s*:\s*"question"/u.test(line)),
    taskCard: entries.some(name => name === 'task') || calls.includes('task'),
    // Reachability shows up either as an explicit job poll or as a command started in the background.
    background: lines.some(line => /run_in_background"?\s*:\s*true/u.test(line)) || calls.some(name => name === 'job_output' || name === 'job_list'),
    failed: lines.some(line => TOOL_ERROR.test(line)),
  };
}

/** The subset two runs must agree on: the structure of the work, not its wording. */
export function signatureOf(features) {
  return {
    uniqueEntry: features.uniqueEntry,
    firstTool: features.firstTool,
    wrote: features.wrote,
    verified: features.verified,
    asked: features.asked,
    taskCard: features.taskCard,
    failed: features.failed,
  };
}

/**
 * Compare two runs of the same task.
 * @returns `{ same, differences }`: the differing fields, empty when the shape matched.
 */
/** The part of the signature the contract makes mandatory: single entry, it wrote, it verified. */
export function coreOf(features) {
  return { uniqueEntry: features.uniqueEntry, wrote: features.wrote, verified: features.verified };
}

/**
 * Compare two runs of the same task on two levels: the strict signature (every observed field) and
 * the contract core. A difference in the strict level is reported, not hidden: it says where the
 * behaviour varies between runs, which is itself a result.
 */
export function compareRuns(a, b) {
  const left = signatureOf(featuresOf(a));
  const right = signatureOf(featuresOf(b));
  const differences = Object.keys(left).filter(key => left[key] !== right[key]).map(key => ({ field: key, first: left[key], second: right[key] }));
  const coreLeft = coreOf(featuresOf(a));
  const coreRight = coreOf(featuresOf(b));
  const coreDifferences = Object.keys(coreLeft).filter(key => coreLeft[key] !== coreRight[key]).map(key => ({ field: key, first: coreLeft[key], second: coreRight[key] }));
  return { same: differences.length === 0, differences, coreSame: coreDifferences.length === 0, coreDifferences };
}
