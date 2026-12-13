// The host tool registry changed shape between releases: 0.3.0-rc.1 exposes `getAll(scope)` only,
// while older builds exposed `definitions(agent, toolSet)`. Probe the method instead of comparing
// versions, so one code path keeps working across every supported host.
//
// `getAll` takes a Cordis scope and answers for that scope alone: passing a plain agent record falls
// back to the unscoped root, which holds only root-level registrations. The agent, its ctx and the
// session ctx are all plausible scopes across releases, so ask each and keep the richest answer.
const candidates = (agent) => [agent, agent?.ctx, agent?.session?.ctx]
  .filter((scope, index, all) => scope !== undefined && all.indexOf(scope) === index);

export function listTools(service, agent, toolSet) {

  if (typeof service?.getAll === 'function') {
    let best = [];
    for (const scope of [...candidates(agent), undefined]) {
      let rows;
      try { rows = service.getAll(scope); } catch { continue; }
      if (Array.isArray(rows) && rows.length > best.length) best = rows;
    }
    return best;
  }
  if (typeof service?.definitions === 'function') return service.definitions(agent, toolSet) ?? [];
  if (typeof service?.list === 'function') return service.list(agent) ?? [];
  return [];
}

export function getTool(service, name, agent) {
  if (typeof service?.get !== 'function') return undefined;
  for (const scope of candidates(agent)) {
    try {
      const found = service.get(name, scope);
      if (found !== undefined) return found;
    } catch { /* try the next scope */ }
  }
  try { return service.get(name, undefined); } catch { return undefined; }
}
