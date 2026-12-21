// Tool compatibility rules: names, prompt text and how a failed call is classified.
export const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 256 && !/[\u0000-\u001f]/u.test(name);
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const compatibilityPolicy = `## Efficient tool cooperation
- Search available external capabilities by function using \`deep_ptc_tools\`; load only matching definitions and follow their real schemas, or use an official PTC fallback. Provider discovery/loaders remain authoritative for provider-specific SDKs.
- Classify failures accurately: fix invalid arguments/inputs; treat non-zero shell exit codes, compiler errors, and test/lint failures as engineering issues to diagnose (never as broken shell tools); retry temporary failures at most twice.
- A capability that is unavailable or keeps failing is quarantined for this conversation. Unless the user asks you to investigate it, do not retry, probe, diagnose, or repair a quarantined tool—promptly switch to a working equivalent or official fallback and focus on finishing the task. Only the user's Reload all tool states button resets quarantine.
- At task completion, report completed work first, then briefly list failed tool names and declared plugins (or unknown source) and note a possible compatibility problem; do not claim an unverified root cause.
- Preserve authorization, cancellation, the selected shell, and managed jobs (empty results and running/background jobs are not failures). Before replacing a partially completed write or command, read only the task/file state needed to avoid duplicate or corrupt side effects; this is task recovery, not plugin diagnosis.
- Search skills via \`deep_ptc_tools(action=skills)\`, load the full skill with the official loader named by \`loadWith\`, and reuse already-loaded instructions; discovery summaries are not skill instructions.
- Never bypass hidden tools, policy denials, cancelled work, or an unavailable whole executor.`;

// Error text is only consulted when a failure carries no code. Plain throws are the common case for
// plugins, so these patterns separate a broken provider from wrong input and passing trouble.

// A number only counts as an HTTP status next to the word that says so; a bare "404" may be a line
// number, a port or a count.
const httpStatus = codes => String.raw`\b(?:status(?: ?code)?|https?(?:/[\d.]+)?)\W{0,3}(?:${codes})\b`;
const pattern = (...alternatives) => new RegExp(alternatives.join('|'), 'iu');

// The provider's own code cannot be loaded: nothing a retry or other arguments would change.
const MISSING_MODULE_TEXT = /cannot find (?:module|package)|err_module_not_found/iu;
const MISSING_MODULE_CODES = new Set(['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND']);
// A programming error inside the tool. One code path may hit it while the rest of the tool works, and
// particular arguments may be what triggers it, so it is a strike rather than proof of a broken provider.
const DEFECT_TEXT = /is not a (?:function|constructor)|not implemented|cannot read propert(?:y|ies) of (?:undefined|null)/iu;
const DENIED_TEXT = pattern('permission denied|eacces|eperm|forbidden|unauthori[sz]ed', httpStatus('40[13]'));
// A command the tool ran is not installed. Not wrong input, and not proof that the tool itself is broken
// (an external shell tool may simply run a missing command), so it counts as a strike.
const MISSING_COMMAND_TEXT = /command not found|not recognized as an internal or external command|is not recognized as the name of a cmdlet/iu;
const INPUT_TEXT = pattern('enoent|no such file|not found|does not exist|invalid|missing required|bad request', httpStatus('40[04]'));
// An optimistic-lock rejection means the caller must reread the document, not replace the editor.
// Match explicit stale-revision signals; a generic dependency/version conflict may be a real defect.
const EDIT_CONFLICT_CODES = new Set(['REVISION_CONFLICT', 'STALE_REVISION', 'ETAG_MISMATCH', 'PRECONDITION_FAILED']);
const EDIT_CONFLICT_TEXT = /\brevision conflict(?=\s*[:：]|$)|\bstale revision\b|\betag mismatch\b|(?:画布|文件|文档)已被其他编辑器修改/iu;
const TEMPORARY_TEXT = pattern(
  'timed? ?out|timeout|etimedout|econnreset|econnrefused|eai_again|enotfound|socket hang up|network|fetch failed',
  'rate.?limit|too many requests|temporar|try again|overloaded',
  httpStatus('429|50[234]'),
);
/** Consecutive unexplained or temporary failures before a capability is quarantined. */
export const QUARANTINE_STRIKES = 3;
export const IMMEDIATE = new Set(['unavailable', 'partial']);

export function classifyToolOutcome(exec, result) {
  if (exec.signal?.aborted) return { kind: 'cancelled', effect: 'unknown' };
  const value = object(result?.value) ? result.value : undefined;
  if (value?.cancelled === true || ['cancelled', 'aborted'].includes(value?.status)) return { kind: 'cancelled', effect: 'unknown' };
  if (value?.sandbox?.denied === true) return { kind: 'denied', effect: 'unknown' };
  // A call that returned is the tool working; its status field describes the tool's own subject (a
  // failed build, an unavailable service). Only an explicit failure object reports on the tool itself.
  const failure = object(value?.failure) ? value.failure : undefined;
  if (!result?.isError && !failure) {
    return value?.kind === 'foreground' && typeof value.exitCode === 'number' && value.exitCode !== 0
      ? { kind: 'command', effect: 'unknown' } : undefined;
  }
  // The host reports a thrown HarnessError's code under error.info.
  const rawCode = result?.error?.info?.code ?? result?.error?.code ?? failure?.code;
  const code = typeof rawCode === 'string' && /^[A-Z0-9_:-]{1,96}$/u.test(rawCode) ? rawCode : '';
  const effect = ['none', 'unknown', 'partial', 'completed'].includes(failure?.effectState)
    ? failure.effectState : 'unknown';
  const status = typeof value?.status === 'string' ? value.status.toLowerCase() : '';
  if (/ABORT|CANCEL/u.test(code) || status === 'cancelled') return { kind: 'cancelled', effect };
  if (/DENIED|FORBIDDEN|POLICY|APPROVAL|PERMISSION|EACCES|EPERM|READ_ONLY/u.test(code))
    return { kind: 'denied', effect };
  const message = String(result?.error?.message ?? failure?.message ?? '');
  if (MISSING_MODULE_CODES.has(code)) return { kind: 'unavailable', effect };
  // The tool could not start its own program: the provider is incompletely installed.
  if ((code === 'ENOENT' || code === '') && /\bspawn(?:sync)?\b[^\n]*\bENOENT\b/iu.test(message)) return { kind: 'unavailable', effect };
  if (MISSING_COMMAND_TEXT.test(message)) return { kind: 'failure', effect };
  if (/ARGUMENT|INVALID_ARGS|VALIDATION|ENOENT|NOT_FOUND/u.test(code) && code !== 'UNKNOWN_TOOL')
    return { kind: 'input', effect };
  if (status === 'partial') return { kind: 'partial', effect };
  if (/UNKNOWN_TOOL|UNAVAILABLE|WORKER_MISSING|RUNTIME_MISSING/u.test(code) || status === 'unavailable')
    return { kind: 'unavailable', effect };
  if (effect !== 'partial' && EDIT_CONFLICT_CODES.has(code)) return { kind: 'input', effect };
  if (code) return { kind: /TIMEOUT|RATE|BUSY|OVERLOAD/u.test(code) ? 'temporary' : 'failure', effect };
  if (MISSING_MODULE_TEXT.test(message)) return { kind: 'unavailable', effect };
  // Before the looser patterns: a TypeError naming a property called "invalid" is not wrong input.
  if (DEFECT_TEXT.test(message)) return { kind: 'failure', effect };
  if (DENIED_TEXT.test(message)) return { kind: 'denied', effect };
  if (TEMPORARY_TEXT.test(message)) return { kind: 'temporary', effect };
  if (INPUT_TEXT.test(message) || (effect !== 'partial' && EDIT_CONFLICT_TEXT.test(message))) return { kind: 'input', effect };
  return { kind: 'failure', effect };
}

export function normalizePreferences(preferences = []) {
  if (!Array.isArray(preferences) || preferences.length > 32) throw new Error('toolPreferences must be an array with at most 32 entries');
  const seen = new Set();
  return preferences.map(row => {
    if (!object(row) || !validName(row.preferred) || row.preferred === 'run_code'
      || !Array.isArray(row.fallback) || row.fallback.length === 0 || row.fallback.length > 12
      || row.fallback.some(name => !validName(name) || name === 'run_code' || name === row.preferred)
      || seen.has(row.preferred)) throw new Error('Each tool preference needs a unique preferred tool and 1–12 distinct fallback names (not run_code)');
    if (new Set(row.fallback).size !== row.fallback.length) throw new Error('Duplicate fallback names in toolPreferences');
    seen.add(row.preferred);
    return { preferred: row.preferred, fallback: [...row.fallback] };
  });
}
