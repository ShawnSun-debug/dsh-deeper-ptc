// Work this conversation started that is still running: background jobs it owns and its subagents.
// The next round waits for them instead of starting over blindly: a turn that ended to await their
// result is never repeated by the round that follows it.

const safe = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

/** Background jobs owned by this conversation that are still running or stopping. */
function runningJobs(ctx, sessionId) {
  const rows = safe(() => ctx.get?.('jobs')?.list?.(sessionId), undefined);
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => row?.owner === sessionId && (row.status === 'running' || row.status === 'stopping'))
    .map(row => `background job ${row.id}`);
}

/** Continuable subagents below this conversation that are in a running turn. */
async function runningChildren(ctx, sessionId) {
  const host = safe(() => ctx.get?.('subagents'), undefined);
  if (typeof host?.listDescendants !== 'function') return [];
  const agents = safe(() => ctx.get?.('agents'), undefined);
  try {
    const rows = await host.listDescendants(sessionId);
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => row?.kind === 'child' && row.mode === 'continuable' && agents?.get?.(row.id)?.status === 'running')
      .map(row => `subagent ${row.path ?? row.name ?? row.id}`);
  } catch { return []; }
}

/** Names of background work this conversation started that is still running. Unreadable state counts as none. */
export async function runningWork(ctx, sessionId) {
  return [...runningJobs(ctx, sessionId), ...await runningChildren(ctx, sessionId)];
}
