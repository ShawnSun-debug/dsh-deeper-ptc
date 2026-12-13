// A readable line per layer that could not start.
//
// startLayer keeps one broken layer from taking the boot down (#18) and reports it through the
// host logger, which drops these warnings: a layer that failed then looks exactly like "cards are
// not ready yet" with nothing to read. The file is a diagnosis, so it never throws.
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function layerFailureLog() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(home, 'logs', 'deeper-ptc-layers.log');
}

export function noteLayerFailure(message, error) {
  try {
    const path = layerFailureLog();
    mkdirSync(dirname(path), { recursive: true });
    const where = String(error?.stack ?? '').split('\n').slice(1, 3).map(line => line.trim()).join(' | ');
    appendFileSync(path, `${new Date().toISOString()}\t${String(message).replace('%s', '')}\t${error?.message ?? error}\t${where}\n`, 'utf8');
  } catch { /* a diagnosis must never fail the boot */ }
}

// What the preset registry said about our rows. The host logger drops these lines, and a preset that
// quietly fell back to safe mode otherwise looks exactly like "the card tools are missing".
export function notePresetDiagnosis(message) {
  try {
    const path = layerFailureLog();
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${new Date().toISOString()}\t${String(message).replace(/\s+/g, ' ').slice(0, 2000)}\n`, 'utf8');
  } catch { /* a diagnosis must never fail the boot */ }
}
