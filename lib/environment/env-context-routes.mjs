// HTTP route for previewing and refreshing the pre-conversation environment baseline:
//   GET  /deeper-ptc/env-context          current sanitized snapshot, rendered preview, defaults
//   POST /deeper-ptc/env-context/refresh  force a fresh probe and return updated snapshot + preview

import { sendJson as json } from '../core/http-json.mjs';
import {
  DEFAULT_ENV_CONTEXT_CONFIG,
  ENV_CONTEXT_PREFIX,
  createEnvContextProbe,
  formatEnvContext,
} from './env-context.mjs';

export const ENV_CONTEXT_API = ENV_CONTEXT_PREFIX;

async function serve({ probe, config }, req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const suffix = url.pathname.startsWith(ENV_CONTEXT_API)
    ? url.pathname.slice(ENV_CONTEXT_API.length) || '/'
    : url.pathname;
  const method = req.method ?? 'GET';

  if (suffix === '/') {
    if (method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' });
      return res.end();
    }
    const snapshot = probe.get();
    return json(res, 200, {
      snapshot,
      preview: formatEnvContext(snapshot, config),
      defaults: DEFAULT_ENV_CONTEXT_CONFIG,
    });
  }

  if (suffix === '/refresh') {
    if (method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      return res.end();
    }
    const snapshot = await probe.refresh({ force: true });
    return json(res, 200, {
      snapshot,
      preview: formatEnvContext(snapshot, config),
    });
  }

  return json(res, 404, { error: 'not found' });
}

/** Register the env-context route when the host web server exists. */
export function installEnvContextRoutes(ctx, { probe = createEnvContextProbe(), config, logger = ctx?.logger } = {}) {
  const server = ctx?.get?.('webServer');
  if (typeof server?.register !== 'function') return () => {};
  const handler = (req, res) => {
    serve({ probe, config }, req, res).catch((error) => {
      logger?.warn?.('Deeper PTC: env-context route failed (%s)', error?.message);
      if (!res.headersSent) json(res, 500, { error: 'env-context route failed' });
      else res.destroy();
    });
  };
  return server.register({ kind: 'prefix', path: ENV_CONTEXT_API, handler });
}
