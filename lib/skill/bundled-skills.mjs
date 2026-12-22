import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PLUGIN_SKILLS } from './plugin-skills.mjs';
import { commandBridgeOf } from '../core/command-bridge.mjs';

export const name = 'deeper-ptc-bundled-skills';

const directory = new URL('./bundled-skills/', import.meta.url);
const SETTINGS_NAMESPACE = 'deeper-ptc-settings';
// Descriptions are for the model (English). The skill card shows a localized summary from the client
// dictionaries (skillDesc:<name>), so the user reads it in the DSH display language.

/**
 * Whether Deeper PTC's skills belong in the human-facing catalogs (the web and DSH Go skill lists).
 *
 * The interface switch decides; the model catalog reads `modelInvocable` and never follows this. The
 * profile command bridge answers first: it lives in a process-wide slot, so it is reachable from the
 * preset composition and while its own plugin is still applying. A host without it reads the
 * settings namespace directly, and an unreadable setting keeps the skills visible.
 */
export function showsInInterface(ctx) {
  const gate = commandBridgeOf(ctx);
  if (gate !== undefined) return gate.visible() !== false;
  try {
    const rows = typeof ctx.get === 'function' ? ctx.get('settings')?.describe?.() : undefined;
    const row = Array.isArray(rows) ? rows.find(candidate => candidate?.ns === SETTINGS_NAMESPACE) : undefined;
    return row?.value?.showCommandSkills !== false;
  } catch { return true; }
}

export function apply(ctx) {
  ctx.inject(['skills'], child => {
    const rows = PLUGIN_SKILLS.map(([id, description]) => {
      const file = new URL(id + '.md', directory);
      return { name: 'deeper-ptc-' + id, description, content: readFileSync(file, 'utf8'), source: 'runtime',
        path: fileURLToPath(file), resourceBase: { kind: 'directory', path: fileURLToPath(directory) } };
    });
    let disposers = [];
    let lastShown;
    const sync = () => {
      const userInvocable = showsInInterface(child);
      if (userInvocable === lastShown) return;
      lastShown = userInvocable;
      for (const dispose of disposers) { try { dispose?.(); } catch { /* already gone */ } }
      // Registered either way: only the human-facing flag moves, so the model keeps every skill body.
      const invocation = { modelInvocable: true, userInvocable };
      disposers = rows.map(row => child.skills.register({ ...row, invocation }));
    };
    sync();
    // A switch change is heard through the bridge: the host's volatile-update event reaches only the
    // updated plugin's own context, which is not this preset composition. Without a bridge (a plain
    // host or a test stand-in) the local event is the fallback.
    const bridge = commandBridgeOf(child);
    const stopBridge = typeof bridge?.subscribe === 'function' ? bridge.subscribe(sync) : undefined;
    const stopEvent = stopBridge === undefined && typeof child.on === 'function'
      ? child.on('loader/volatile-update', sync) : undefined;
    const cleanup = () => {
      stopBridge?.();
      stopEvent?.();
      for (const dispose of disposers) { try { dispose?.(); } catch { /* already gone */ } }
      disposers = [];
    };
    if (typeof child.effect === 'function') child.effect(() => cleanup, 'Deeper PTC: bundled skills');
  });
}
