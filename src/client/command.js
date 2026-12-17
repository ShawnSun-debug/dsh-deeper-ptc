// Shared host-command plumbing: the session command call and the shape of its answer.
export function createCommandHelpers({ commandText }) {
  function runCommand(child, sessionId, line) {
    const execute = child.remote?.commands?.execute;
    if (typeof execute !== 'function') return Promise.resolve({ ok: false, error: { message: 'unavailable' } });
    return execute(sessionId, line, []);
  }

  function commandResult(result) {
    if (result?.ok === false) return undefined;
    const reply = result?.ok === true ? result.value : result;
    return reply?.result ?? reply;
  }

  function commandFailure(result) {
    return result?.ok === false ? result.error?.message ?? 'failed' : undefined;
  }

  function commandError(result, t) {
    const failure = commandFailure(result);
    if (failure !== undefined) return failure;
    const outcome = commandResult(result);
    return outcome?.kind === 'error' ? commandText(outcome.text, t) : undefined;
  }

  async function guardedRun(version, action, extra, { run, t, pendingKey, setPending }) {
    setPending(pendingKey, true);
    let result;
    try { result = await run(version.id, action, { rev: version.rev, ...extra }); } catch (error) { result = { ok: false, error }; }
    // A successful command stays locked until the ledger projection removes this revision.
    // A rejected command unlocks the inputs so the draft can be corrected and retried.
    if (commandError(result, t) !== undefined) setPending(pendingKey, false);
    return result;
  }

  return { runCommand, commandResult, commandFailure, commandError, guardedRun };
}
