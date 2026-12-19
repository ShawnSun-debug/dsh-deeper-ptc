// The host tool registry changed shape between releases: 0.3.0-rc.4 PTC roots return only `run_code`
// from `getAll(scope)` and `undefined` from `get(name, scope)` for scoped tools, while exposing
// `visible(scope)` and `registered(name, scope)` for the full scoped tool surface; 0.3.0-rc.1 exposes
// `getAll(scope)` only, and older builds exposed `definitions(agent, toolSet)`. Probe each method
// instead of comparing versions, so one code path keeps working across every supported host.
//
// Scope-aware methods take a Cordis scope and answer for that scope alone: passing a plain agent
// record falls back to the unscoped root, which holds only root-level registrations. The agent, its
// ctx and the session ctx are all plausible scopes across releases, so ask each and keep the richest
// answer.
const candidates = (agent) => [agent, agent?.ctx, agent?.session?.ctx]
  .filter((scope, index, all) => scope !== undefined && all.indexOf(scope) === index);

const isDefinition = value => value !== null && typeof value === 'object' && typeof value.name === 'string';

export function listTools(service, agent, toolSet) {
  const scopes = candidates(agent);
  if (typeof service?.visible === 'function') {
    let best = [];
    for (const scope of scopes) {
      let map;
      try { map = service.visible(scope); } catch { continue; }
      const rows = map && typeof map.values === 'function' ? [...map.values()].filter(isDefinition) : [];
      if (rows.length > best.length) best = rows;
    }
    if (best.length > 0) return best;
    try {
      const map = service.visible(undefined);
      const rows = map && typeof map.values === 'function' ? [...map.values()].filter(isDefinition) : [];
      if (rows.length > 0) return rows;
    } catch { /* fall through to getAll */ }
  }
  if (typeof service?.getAll === 'function') {
    let best = [];
    for (const scope of scopes) {
      let rows;
      try { rows = service.getAll(scope); } catch { continue; }
      if (Array.isArray(rows) && rows.length > best.length) best = rows;
    }
    if (best.length > 0) return best;
    try {
      const rows = service.getAll(undefined);
      if (Array.isArray(rows)) return rows;
    } catch { /* fall through */ }
    return [];
  }
  if (typeof service?.definitions === 'function') return service.definitions(agent, toolSet) ?? [];
  if (typeof service?.list === 'function') return service.list(agent) ?? [];
  return [];
}

export function getTool(service, name, agent) {
  for (const scope of candidates(agent)) {
    if (typeof service?.get === 'function') {
      try {
        const found = service.get(name, scope);
        if (found !== undefined) return found;
      } catch { /* try registered */ }
    }
    if (typeof service?.registered === 'function') {
      try {
        const found = service.registered(name, scope);
        if (found !== undefined) return found;
      } catch { /* try the next scope */ }
    }
  }
  for (const lookup of [
    typeof service?.get === 'function' ? () => service.get(name, undefined) : undefined,
    typeof service?.registered === 'function' ? () => service.registered(name, undefined) : undefined,
  ]) {
    if (lookup === undefined) continue;
    try {
      const found = lookup();
      if (found !== undefined) return found;
    } catch { /* try the next lookup */ }
  }
  return undefined;
}
