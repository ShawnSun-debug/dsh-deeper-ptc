import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const yaml = createRequire(import.meta.url)('js-yaml');
const sleep = ms => new Promise(done => setTimeout(done, ms));

function readStatus(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
}

export async function waitFor(file, timeoutMs, say, accept = () => true) {
  const until = Date.now() + timeoutMs;
  let last = '';
  for (;;) {
    const status = readStatus(file);
    const line = `${status.state ?? 'unknown'}${status.error ? ` (${status.error})` : ''}`;
    if (line !== last) { say(`launcher: ${line.slice(0, 1200)}`); last = line; }
    if (status.state === 'running' && accept(status)) return status;
    if (status.state === 'failed') throw new Error(`the virtual DSH failed: ${String(status.error ?? 'no detail').slice(0, 1500)}`);
    if (status.state === 'stopped') throw new Error('the virtual DSH stopped before it was ready');
    if (Date.now() > until) throw new Error(`timed out waiting for the virtual DSH (last: ${line.slice(0, 1500)})`);
    await sleep(2000);
  }
}

/** Set the plugin's switches in the profile config, leaving every other row untouched. */
export function applySwitches(text, switches) {
  const tree = yaml.load(text);
  if (!Array.isArray(tree)) throw new Error('the profile config is not a list');
  const row = tree.find(entry => entry?.id === 'deeper-ptc-settings');
  if (!row) throw new Error('the profile config has no deeper-ptc-settings row');
  row.config = { ...(row.config ?? {}), ...switches };
  return yaml.dump(tree, { lineWidth: -1 });
}
