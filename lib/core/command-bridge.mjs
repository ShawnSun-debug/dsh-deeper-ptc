// One registry for Deeper PTC's own slash commands.
//
// The host command registry has no "registered but hidden" state, so hiding a command from the
// menu means unregistering it. The side panel and the cards dispatch the plugin's own commands, so
// they cannot depend on that registration: this bridge keeps every definition, registers it with the
// host only while the interface setting shows it, and dispatches the same definition directly
// (invocation included) when the host registry does not carry it.
//
// The context service lookup only answers once its providing fiber is active, and the layers that
// register these commands install during that same apply; the preset composition is mounted outside
// the provider's context tree too. The live bridge therefore also sits in a process-wide slot.

import { randomUUID } from 'node:crypto';

// '/name' followed by whatever the caller passes after the separator whitespace.
const LINE = /^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/iu;
const MAX_LINE = 8000;
// The context lookup can be a stand-in host that answers every service name: only an object
// carrying this exact marker is the bridge.
export const COMMAND_BRIDGE_KIND = 'deeper-ptc-command-bridge';
const BRIDGE_SLOT = Symbol.for('dsh-deeper-ptc/command-bridge');

/** The live profile bridge, or undefined outside one. An unmarked lookup result is never the bridge. */
export function commandBridgeOf(ctx) {
  let slot;
  try { slot = globalThis[BRIDGE_SLOT]; } catch { slot = undefined; }
  if (slot?.kind === COMMAND_BRIDGE_KIND) return slot;
  let looked;
  try { looked = typeof ctx?.get === 'function' ? ctx.get('deepPtcCommands') : undefined; } catch { looked = undefined; }
  return looked?.kind === COMMAND_BRIDGE_KIND ? looked : undefined;
}

/**
 * @param ctx - profile context owning the host command registrations.
 * @param options - `{ visible(): boolean, watch(listener), logger }`: the interface switch, its change
 *   subscription (returns an unsubscribe function) and where registration failures are reported.
 * @returns `{ register(definition), dispatch(line, { agent, signal }), visible(), definitions(),
 *   subscribe(listener), dispose() }`.
 */
export function createCommandBridge(ctx, { visible = () => true, watch, logger = ctx.logger } = {}) {
  const definitions = new Map();
  const registered = new Map();
  const listeners = new Set();
  let lastShown;
  const shows = () => { try { return visible() !== false; } catch { return true; } };
  const drop = name => {
    const dispose = registered.get(name);
    if (dispose === undefined) return;
    registered.delete(name);
    try { dispose(); } catch { /* the host layer is already gone */ }
  };
  const sync = () => {
    const shown = shows();
    if (shown) {
      for (const definition of definitions.values()) {
        if (registered.has(definition.name)) continue;
        try { registered.set(definition.name, ctx.commands.register(definition) ?? (() => {})); }
        catch (error) { logger?.warn?.('Deeper PTC: command %s could not be registered (%s)', definition.name, error?.message ?? error); }
      }
    } else {
      for (const name of [...registered.keys()]) drop(name);
    }
    // Subscribers hear about a switch transition only: registering another definition is not one.
    if (lastShown !== undefined && lastShown !== shown) {
      for (const listener of [...listeners]) {
        try { listener(shown); } catch (error) { logger?.warn?.('Deeper PTC: a command visibility listener failed (%s)', error?.message ?? error); }
      }
    }
    lastShown = shown;
  };
  const bridge = {
    kind: COMMAND_BRIDGE_KIND,
    visible: shows,
    definitions: () => [...definitions.keys()],
    /** Hear each interface switch transition; returns the unsubscribe function. */
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Keep one definition: registered with the host while visible, always dispatchable here. */
    register(definition) {
      definitions.set(definition.name, definition);
      sync();
      return () => { definitions.delete(definition.name); drop(definition.name); };
    },
    /** Run one command line against its own handler, with the invocation the host registry would pass. */
    async dispatch(line, { agent, signal } = {}) {
      const text = typeof line === 'string' ? line.trim() : '';
      if (text.length > MAX_LINE) return { kind: 'error', text: 'The command line is too long.' };
      const match = LINE.exec(text);
      if (match === null) return { kind: 'error', text: `Not a command line: ${text}` };
      const definition = definitions.get(match[1]);
      if (definition === undefined) return { kind: 'error', text: `Unknown command: /${match[1]}` };
      const rawInput = match[2] === undefined ? '' : ' ' + match[2];
      try {
        const result = await definition.handler({ commandId: randomUUID(), agent, rawInput, attachments: [],
          signal: signal ?? new AbortController().signal });
        if (result === undefined) return { kind: 'success' };
        return result?.kind === undefined ? { kind: 'success', ...result } : result;
      } catch (error) { return { kind: 'error', text: String(error?.message ?? error) }; }
    },
    /** Release every registration and the process-wide slot; safe to call more than once. */
    dispose() {
      for (const name of [...registered.keys()]) drop(name);
      definitions.clear();
      listeners.clear();
      try { if (globalThis[BRIDGE_SLOT] === bridge) delete globalThis[BRIDGE_SLOT]; } catch { /* nothing to clear */ }
    },
  };
  try { globalThis[BRIDGE_SLOT] = bridge; } catch { /* no process-wide slot */ }
  sync();
  if (typeof watch === 'function') {
    const stop = watch(sync);
    ctx.effect(() => () => stop?.(), 'Deeper PTC: command visibility');
  }
  ctx.effect(() => () => bridge.dispose(), 'Deeper PTC: command bridge');
  return bridge;
}

/**
 * Register one of Deeper PTC's own commands through the profile bridge when it exists.
 *
 * Layers install before the context service lookup can answer (and the tests build a host context
 * without it), so the process-wide slot is read first and an absent bridge keeps the plain host
 * registration.
 */
export function registerPanelCommand(ctx, definition) {
  const bridge = commandBridgeOf(ctx);
  if (bridge !== undefined && typeof bridge.register === 'function') return bridge.register(definition);
  return ctx.commands.register(definition);
}
