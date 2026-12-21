// Tool compatibility registration: prompt section, hooks, guards and masked aliases.
import { registerPart } from '../context/context-parts.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { listTools } from './tool-service.mjs';
import { compatibilityPolicy } from './tool-rules.mjs';
import { createCompatibilityState } from './tool-policy-state.mjs';

// A failure in this layer must leave tool calls and prompts as the host would have them.
export function failOpen(ctx, label, fn, fallback) {
  let warned = false;
  return (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      if (!warned) {
        warned = true;
        ctx.logger?.warn?.('Deeper PTC: %s failed (%s); continuing without it', label, error?.message);
      }
      return fallback;
    }
  };
}

// A masked name only saves context while it stays callable: the host resolves a call by the name the
// model saw, from the registry this scope contributes to. So every masked definition needs a wrapper
// registration that forwards to the original. Aliases follow the live tool list and are refreshed
// before each assembly, so an MCP server that re-synced never leaves a wrapper behind.
//
// `active` says whether this request really renders the masked names. Where the host renders its own
// tool table the wrapper is a second entry beside the long name, so an inactive step must not keep one.
function installMaskAliases(ctx, mask, active = () => true) {
  const owned = new Map(); // original name -> { of, alias, dispose }
  let syncing = false;
  const release = name => {
    const row = owned.get(name);
    if (row === undefined) return;
    owned.delete(name);
    mask.markCallable(row.alias, false);
    try { row.dispose?.(); } catch { /* the host reports an unregisterable wrapper itself */ }
  };
  const sync = context => {
    if (syncing || typeof ctx.tools?.getAll !== 'function' || typeof ctx.tools?.register !== 'function') return;
    syncing = true;
    try {
      if (!active(context)) { for (const name of [...owned.keys()]) release(name); return; }
      const live = new Map();
      for (const definition of listTools(ctx.tools)) {
        if (mask.isMcp(definition?.name) && typeof definition.execute === 'function') live.set(definition.name, definition);
      }
      for (const [name, definition] of live) {
        if (owned.get(name)?.of === definition) continue;
        release(name);
        const wrapped = mask.wrap(definition);
        if (wrapped === undefined) continue;
        try {
          owned.set(name, { of: definition, alias: wrapped.name, dispose: ctx.tools.register(wrapped) });
          mask.markCallable(wrapped.name, true);
        } catch (error) {
          mask.markCallable(wrapped.name, false);
          ctx.logger?.warn?.('Deeper PTC: cannot register the masked name of %s (%s); it keeps its full name', name, error?.message);
        }
      }
      for (const name of [...owned.keys()]) if (!live.has(name)) release(name);
    } finally { syncing = false; }
  };
  ctx.effect(() => () => { for (const name of [...owned.keys()]) release(name); });
  const guarded = failOpen(ctx, 'masked tool names', sync);
  guarded();
  return guarded;
}

export function installToolCompatibility(ctx, { enabled = true, preferences = [], storage, directory, mask, cache, aliases = true } = {}) {
  if (!enabled) return;
  const state = createCompatibilityState(ctx.tools, preferences, storage, directory, mask, cache);
  const guard = failOpen(ctx, 'tool quarantine check', exec => state.guard(exec));
  const dispatched = failOpen(ctx, 'tool call tracking', exec => state.dispatched(exec));
  // A wrapper under the masked name is only worth registering where this layer decides which tools the
  // model sees: otherwise the host keeps listing the long name beside it. A predicate keeps that true
  // per request, for a layer that renders the table only while its runtime is available.
  const aliasGate = typeof aliases === 'function' ? aliases : () => aliases === true;
  if (mask?.on && aliases) {
    const sync = installMaskAliases(ctx, mask, aliasGate);
    // Before the host renders the SDK section: aliases registered there are visible to the same step.
    ctx.on('system-prompt/assemble', async (_assembly, context, next) => { sync(context); return next(); });
  }
  ctx.systemPrompt.section({ name: 'deeper-ptc:tool-compatibility', order: promptOrder('deeper-ptc:tool-compatibility'), text: compatibilityPolicy });
  registerPart(ctx, { name: 'deeper-ptc:tool-recovery', title: 'Tool recovery', order: 122, text: failOpen(ctx, 'tool recovery context', context => state.text(context), '') });
  ctx.tools.guard(guard);
  ctx.on('tools/execute', (exec, next) => {
    const reason = guard(exec);
    if (reason) return Promise.resolve({ isError: true, error: { message: reason }, content: [{ type: 'text', text: reason }] });
    dispatched(exec);
    return next();
  });
  ctx.on('tools/result', failOpen(ctx, 'tool result tracking', (exec, result) => state.observe(exec, result)));
  ctx.effect(() => () => state.dispose());
  return state;
}
