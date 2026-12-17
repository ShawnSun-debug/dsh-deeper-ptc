// Host service, agent and session-label lookups shared by the interaction modules.

/** A host service, or undefined without one or when it throws. */
export function service(ctx, name) {
  try { return ctx?.get?.(name); } catch { return undefined; }
}

export function agentOf(ctx, id) {
  try { return service(ctx, 'agents')?.get?.(id); } catch { return undefined; }
}

/** A session's display label, bounded the same way everywhere. */
export function labelOf(session, max = 80) {
  const value = session?.header?.label ?? session?.header?.agentName ?? session?.header?.title ?? '';
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
