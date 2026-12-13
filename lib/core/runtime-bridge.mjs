// A runtime bridge that survives a live update.
//
// After a live update the previous copy of a module can stay in memory beside the new one
// (scripts/check-live-update.mjs). A module-level `{ api: undefined }` then exists twice: the
// layer binds one copy and the tool reads the other, which is why a card tool answered "not ready
// yet" while the gate still knew the card's state. Keyed by name on globalThis, every copy
// resolves the same object.

export function runtimeBridge(name, initial) {
  const key = Symbol.for(`dsh-deeper-ptc/runtime:${name}`);
  const existing = globalThis[key];
  if (existing !== undefined) return existing;
  globalThis[key] = initial;
  return initial;
}
