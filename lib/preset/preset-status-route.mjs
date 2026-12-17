// Read-only route exposing the structured status the preset description was built from.

import { sendJson as json } from '../core/http-json.mjs';

export const PRESET_STATUS_PATH = '/deeper-ptc/preset-status';

/** `readStatus()` returns the status object from deriveDeepPtc's report, or undefined. */
export function installPresetStatusRoute(ctx, readStatus) {
  const server = ctx.get?.('webServer');
  if (typeof server?.register !== 'function') return () => {};
  return server.register({ kind: 'exact', path: PRESET_STATUS_PATH, handler(req, res) {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    try { return json(res, 200, { status: readStatus() ?? null }); }
    catch (error) {
      ctx.logger?.warn?.('Deeper PTC: preset status route failed (%s)', error?.message ?? error);
      return json(res, 500, { error: 'preset status failed' });
    }
  } });
}
