// What every profile-level layer (cards, task brief, project cards, deep sleep, interventions, skill
// card, tool state, activity, virtual DSH, creative mode) does the same way.
//
//   startLayer        start the layer as its own plugin once its services exist; a failure logs and
//                     turns off only this layer, never the preset or the Host boot (#18).
//   registerProjection  register a session projection (optionally retrying a transient refusal, 2.6.8)
//                     and dispose it with the layer.
//   bindRuntime       point a runtime bridge (`*Runtime`) at this install; on dispose reset it only
//                     while it still holds this install's values, so a reloaded layer keeps its own.
//   sessionRecords    the host's plugin-record writer, located by capability (lib/core/host-records.mjs).
//
// A file of its own: after a live update, modules of the previous version may still be in memory
// (scripts/check-live-update.mjs), so new names never join an existing file.
import { pluginRecordWriter } from './host-records.mjs';
import { noteLayerFailure } from './layer-failures.mjs';

/**
 * @param plugin - `{ name, inject, apply }`, as for ctx.plugin.
 * @param failure - the warning when the layer cannot start, with one `%s` for the reason.
 * @returns a promise that settles once the layer started or was turned off; it never rejects.
 */
const LAYER_ATTEMPTS = 6;
const LAYER_RETRY_DELAYS_MS = [100, 250, 500, 1000, 2000];
const SERVICE_WAIT_MS = 8000;

// A layer that injects a service must not start before it exists: a live update re-mounts the plugin
// while the host is still re-providing them, and one failed start used to disable the layer for good.
// A hosted context without a service registry cannot report a missing one, so nothing is waited for.
function missingServices(ctx, names) {
  if (!Array.isArray(names) || names.length === 0) return [];
  if (typeof ctx?.get !== 'function') return [];
  return names.filter(name => { try { return ctx.get(name) === undefined; } catch { return true; } });
}

const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });

async function servicesReady(ctx, names, deadlineMs = SERVICE_WAIT_MS) {
  const deadline = Date.now() + deadlineMs;
  for (;;) {
    const missing = missingServices(ctx, names);
    if (missing.length === 0) return true;
    if (Date.now() >= deadline) return false;
    await sleep(100);
  }
}

async function startWithRetry(ctx, plugin, failure, { attempts, delays, wait, serviceWaitMs }) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await ctx.plugin(asEffect(plugin)).await();
    } catch (error) {
      if (attempt === attempts) {
        ctx.logger.warn(failure, error.message);
        noteLayerFailure(failure, error);
        return undefined;
      }
      // Wait for services that disappeared during a live update; when they are all present an apply
      // can still fail transiently, so back off instead of retrying in the same millisecond.
      if (missingServices(ctx, plugin?.inject).length > 0) await servicesReady(ctx, plugin?.inject, serviceWaitMs);
      await wait(delays[Math.min(attempt - 1, delays.length - 1)]);
    }
  }
  return undefined;
}

// Mounting stays synchronous when the services are already there: callers read the plugin definition
// the host received right after the call.
//
// The mount itself goes through ctx.inject(...) whenever the parent offers it: that is what makes the
// child context really hold the injected services after a live update re-mounts the plugin. Its handle
// must never leave this function — the host reads startLayer's value as the layer's effect, and anything
// but a dispose function is "Invalid effect", which unloads the layer it was meant to protect.
export function startLayer(ctx, plugin, failure, options = {}) {
  const names = Array.isArray(plugin?.inject) ? plugin.inject : [];
  const retry = {
    attempts: options.attempts ?? LAYER_ATTEMPTS,
    delays: options.delays ?? LAYER_RETRY_DELAYS_MS,
    wait: options.wait ?? sleep,
    serviceWaitMs: options.serviceWaitMs ?? SERVICE_WAIT_MS,
  };
  if (names.length > 0 && typeof ctx.inject === 'function' && typeof ctx.get === 'function') {
    // ctx.inject calls back only once its services are there, which can be well after this returns. The
    // handle is not known yet, so hand back a promise that settles with the layer: a caller chains on it
    // straight away (lib/tools/tool-compatibility.mjs), and returning undefined there threw "Cannot read
    // properties of undefined (reading 'then')", which failed that row and dropped the whole preset to
    // safe mode — no task, project or question rows at all.
    return new Promise(resolve => {
      const settled = () => resolve(undefined);
      try {
        ctx.inject(names, child => { void Promise.resolve(startWithRetry(child, plugin, failure, retry)).then(settled, settled); });
      } catch { settled(); }
    });
  }
  const settle = promise => Promise.resolve(promise).then(() => undefined, () => undefined);
  if (missingServices(ctx, names).length === 0) return settle(startWithRetry(ctx, plugin, failure, retry));
  return settle((async () => {
    await servicesReady(ctx, names, retry.serviceWaitMs);
    return startWithRetry(ctx, plugin, failure, retry);
  })());
}

// The host takes what apply returns (or resolves to) as an effect: nothing, or a dispose function. Any
// other value is an "Invalid effect": the layer is marked failed and unloaded right after it installed,
// which in 2.8.5 cleared Deep Group's manager (no CLI was ever detected). Keep only a dispose function.
const effectOf = value => (typeof value === 'function' ? value : undefined);
function asEffect(plugin) {
  const apply = plugin.apply;
  if (typeof apply !== 'function') return plugin;
  return { ...plugin, apply(...args) {
    const result = apply.apply(this, args);
    return result !== null && typeof result?.then === 'function' ? result.then(effectOf) : effectOf(result);
  } };
}

/**
 * @param options - `attempts` (default 1) and `backoffMs` (the wait grows by this much per attempt),
 *   `onRetry(error, attempt, attempts, waitMs)` before each wait, and `dispose: false` when the caller
 *   disposes the projection itself.
 */
export async function registerProjection(ctx, definition, { attempts = 1, backoffMs = 0, onRetry, dispose = true } = {}) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const projection = await ctx.sessionProjections.register(definition);
      if (dispose) ctx.effect(() => () => projection.dispose());
      return projection;
    } catch (error) {
      last = error;
      if (attempt === attempts) break;
      const wait = backoffMs * attempt;
      onRetry?.(error, attempt, attempts, wait);
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
  throw last;
}

/**
 * Assign `values` to `bridge`; when the layer is disposed, assign `idle` (by default every key back to
 * undefined), but only if the bridge's first key still holds this install's value.
 */
export function bindRuntime(ctx, bridge, values, idle = Object.fromEntries(Object.keys(values).map(key => [key, undefined]))) {
  Object.assign(bridge, values);
  const [key, mine] = Object.entries(values)[0];
  ctx.effect(() => () => { if (bridge[key] === mine) Object.assign(bridge, idle); });
}

/**
 * The host's plugin-record writer; layers take it as a parameter so tests can inject one.
 * The writer moved between host lines (lib/core/host-records.mjs), so this resolves it by capability.
 */
export async function sessionRecords(options) {
  return pluginRecordWriter(options);
}
