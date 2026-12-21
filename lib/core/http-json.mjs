// JSON over the host's web server, for the plugin's own routes (skills, sounds).
//
// A file of its own: after a live update, modules of the previous version may still be in memory
// (scripts/check-live-update.mjs), so new names never join an existing file.

export const MAX_JSON_BODY = 64 * 1024;

export function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

/** The request body as JSON (`{}` when empty); larger than `limit` bytes rejects and closes the request. */
export function readJsonBody(req, limit = MAX_JSON_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let done = false;
    const off = (event, listener) => {
      if (typeof req.off === 'function') req.off(event, listener);
      else if (typeof req.removeListener === 'function') req.removeListener(event, listener);
    };
    const cleanup = () => {
      off('data', onData); off('end', onEnd); off('aborted', onAborted); off('close', onClose);
      // The error listener stays attached: destroying the request below may emit one, and no
      // handler on the stream would turn that into an uncaught exception.
    };
    const settle = (finish, value) => { if (done) return; done = true; cleanup(); finish(value); };
    const aborted = () => settle(reject, Object.assign(new Error('request aborted'), { code: 'REQUEST_ABORTED' }));
    function onData(chunk) {
      if (done) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > limit) { settle(reject, new Error('body too large')); try { req.destroy?.(); } catch { /* already gone */ } return; }
      chunks.push(buffer);
    }
    function onEnd() {
      try { settle(resolve, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (error) { settle(reject, error); }
    }
    function onError(error) { settle(reject, error); }
    function onAborted() { aborted(); }
    function onClose() { if (!done) aborted(); }
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
    req.on('close', onClose);
  });
}
