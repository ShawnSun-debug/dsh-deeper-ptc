// The plugin's own route for the commands its panel and cards dispatch.
//
// A command line the UI sends when the interface switch hides Deeper PTC's commands: the host
// registry no longer carries them, so the same handler runs through the profile command bridge.
// GET answers whether those commands are shown, which is what the browser keeps for the panel and
// for the card buttons it draws.
import { readJsonBody as readJson, sendJson as json } from './http-json.mjs';

export const PANEL_COMMAND_PATH = '/deeper-ptc/panel-command';
const MAX_ID = 200;
const MAX_LINE = 8000;
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;

const methodNotAllowed = (res) => { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); };

/**
 * @param service - `{ bridge, agentOf(sessionId), logger }`: the profile command bridge and the live
 *   agent of one conversation (undefined when it is not loaded).
 * @returns Disposer.
 */
export function installPanelCommandRoutes(ctx, { bridge, agentOf, logger = ctx.logger } = {}) {
  const server = ctx.get?.('webServer');
  if (typeof server?.register !== 'function' || bridge === undefined) return () => {};
  const dispose = server.register({ kind: 'exact', path: PANEL_COMMAND_PATH, handler: (req, res) => {
    if (req.method === 'GET') return json(res, 200, { ok: true, visible: bridge.visible() });
    if (req.method !== 'POST') return methodNotAllowed(res);
    readJson(req).then(async body => {
      const { sessionId, line } = body ?? {};
      if (!validId(sessionId)) return json(res, 400, { error: 'invalid sessionId' });
      if (typeof line !== 'string' || line.trim() === '' || line.length > MAX_LINE) return json(res, 400, { error: 'invalid command line' });
      const agent = agentOf?.(sessionId);
      if (agent === undefined) return json(res, 404, { error: 'unknown session' });
      const result = await bridge.dispatch(line, { agent });
      return json(res, 200, { ok: true, result });
    }).catch(error => {
      logger?.warn?.('Deeper PTC: a panel command failed (%s)', error?.message ?? error);
      try { json(res, 500, { error: 'failed' }); } catch { /* already closed */ }
    });
  } });
  return () => { try { dispose?.(); } catch { /* already gone */ } };
}
