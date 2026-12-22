// Shared host-command plumbing: the session command call and the shape of its answer.
//
// Deeper PTC's interface switch can take its own commands out of the host registry. The panel and the
// cards still dispatch them, so a hidden command goes to the plugin's own route
// (lib/core/panel-command-routes.mjs) instead: the same handler runs, and its result keeps the shape
// the callers already read.
const PANEL_COMMAND_ROUTE = '/deeper-ptc/panel-command';
const VISIBILITY_TTL_MS = 5000;

export function createCommandHelpers({ commandText }) {
  const state = { visible: true, at: 0 };

  async function interfaceVisible(refresh = false) {
    if (!refresh && Date.now() - state.at < VISIBILITY_TTL_MS) return state.visible;
    try {
      const response = await fetch(PANEL_COMMAND_ROUTE);
      if (!response.ok) return state.visible;
      const body = await response.json();
      state.visible = body?.visible !== false;
      state.at = Date.now();
      return state.visible;
    } catch { return state.visible; }
  }

  async function routedCommand(sessionId, line) {
    try {
      const response = await fetch(PANEL_COMMAND_ROUTE, { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId, line }) });
      const body = await response.json().catch(() => undefined);
      if (!response.ok || body?.ok !== true) return { ok: false, error: { message: body?.error ?? 'failed' } };
      return { ok: true, value: { result: body.result } };
    } catch (error) { return { ok: false, error: { message: String(error?.message ?? error) } }; }
  }

  async function runCommand(child, sessionId, line) {
    if (!await interfaceVisible()) return routedCommand(sessionId, line);
    const execute = child.remote?.commands?.execute;
    const result = typeof execute === 'function'
      ? await execute(sessionId, line, []).catch(error => ({ ok: false, error: { message: String(error?.message ?? error) } }))
      : { ok: false, error: { message: 'unavailable' } };
    if (result?.ok !== false) return result;
    // This tab may have cached the old value: read once more before a command that failed to resolve
    // is reported, so a switch flipped in another view still reaches its own buttons.
    return await interfaceVisible(true) ? result : routedCommand(sessionId, line);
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

  return { runCommand, commandResult, commandFailure, commandError };
}
