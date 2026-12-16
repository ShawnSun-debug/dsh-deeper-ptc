// The shared board's read-only HTTP view for the Deeper PTC panel.

import { sendJson as json } from '../core/http-json.mjs';

export const BOARD_ROUTE_PATH = '/deeper-ptc/board';
const MAX_SESSION_ID = 200;

/** `{ view(sessionId) }` resolves the workspace board for a conversation, or undefined. */
export function installBoardRoutes(ctx, { enabled = () => true, view }, { logger = ctx.logger } = {}) {
  const server = ctx.get?.('webServer');
  if (typeof server?.register !== 'function' || typeof view !== 'function') return () => {};
  return server.register({ kind: 'exact', path: BOARD_ROUTE_PATH, handler(req, res) {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    let sessionId = '';
    try { sessionId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? ''; } catch { /* empty */ }
    if (sessionId === '' || sessionId.length > MAX_SESSION_ID) return json(res, 400, { error: 'invalid sessionId' });
    try {
      if (enabled() === false) return json(res, 404, { error: 'shared board is off' });
      const board = view(sessionId);
      if (board === undefined) return json(res, 404, { error: 'no shared board for this conversation' });
      return json(res, 200, { ok: true, ...board });
    } catch (error) {
      logger?.warn?.('Deeper PTC: shared board route failed (%s)', error?.message ?? error);
      return json(res, 500, { error: 'shared board read failed' });
    }
  } });
}
