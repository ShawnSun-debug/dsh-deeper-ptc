// Tool compatibility state: per-conversation quarantine, selection and catalog views.
import { DIRECTORY_TOOL, blankState, toolSchema, searchCatalog } from './tool-catalog.mjs';
import { creativeOn, isCreativeTool } from '../creative/creative-state.mjs';
import { staysResident } from './resident.mjs';
import { isOfficialTool, officialToolSource } from './tool-origin.mjs';
import { getTool, listTools } from './tool-service.mjs';
import { IMMEDIATE, QUARANTINE_STRIKES, classifyToolOutcome, normalizePreferences, object, validName } from './tool-rules.mjs';

export function createCompatibilityState(tools, preferences = [], storage = {}, directory = {}, mask, cache) {
  const routes = normalizePreferences(preferences);
  const masked = mask?.on ? mask : undefined;
  // The persisted definitions are addressed through the mask's registry: a masked view is what the
  // model sees, and the untrimmed definition behind it is what the cache stores.
  const cached = cache?.on ? cache : undefined;
  const originalOf = definition => masked?.full(definition?.name) ?? definition;
  let sessions = new WeakMap();
  let calls = new WeakMap();
  const sessionOf = agent => object(agent?.session) ? agent.session : agent;
  function entry(agent) {
    if (storage.read && !object(agent?.session)) return undefined;
    const session = sessionOf(agent);
    if (!object(session)) return undefined;
    const stored = storage.read?.(session);
    let row = sessions.get(session);
    if (!row) {
      row = { state: stored ?? blankState(), selected: new Set(), strikes: new Map() };
      sessions.set(session, row);
    } else if (stored && stored !== row.state) {
      // Another writer (a reset from the interface, a restored session) moved the state on.
      if (stored.epoch !== row.state.epoch) {
        row.selected.clear();
        row.strikes.clear();
      }
      row.state = stored;
    }
    return row;
  }
  function save(agent, row, state) {
    storage.write?.(sessionOf(agent), state); // Persist first: an unsuccessful reset never clears quarantine.
    row.state = state;
  }
  function definitions(agent, toolSet) {
    const on = creativeOn(agent?.session);
    const live = listTools(tools, agent, toolSet).filter(def => validName(def.name) && (on || !isCreativeTool(def.name)));
    return masked === undefined ? live : masked.view(live);
  }
  // A masked name is a cheaper alias, never a different tool: the directory returns the definition
  // the host published, under the masked name when that name is registered and callable.
  const disclosure = definition => {
    const original = masked?.full(definition.name);
    if (masked !== undefined && original === undefined) return toolSchema(definition);
    // In `full` mode the file supplies the payload, but only after the block below has checked its
    // fingerprint against the live definition; the live definition still supplies name and output.
    const live = original ?? definition;
    const expanded = cached?.expanded(live);
    const schema = toolSchema(expanded === undefined ? live : { ...live, ...expanded });
    if (masked === undefined) return schema;
    const alias = masked.masked(schema.name);
    // The directory returns both names: the masked one is what the model calls, and the host name is
    // the identity the cached file is keyed by.
    return masked.isCallable(alias) ? { ...schema, name: alias, original: schema.name } : schema;
  };
  // Unknown ownership is deliberately fail-open. Source scraping can miss dynamic official
  // registrations; only a positively attributed external provider may be quarantined or hidden.
  const foreign = provider => typeof provider === 'string' && !provider.startsWith('@deepseek-ai/');
  // A masked wrapper is the same tool under a shorter name, so provenance is read from the definition
  // the host published when the wrapper itself carries none: without this fallback every masked MCP
  // tool would look unattributed and could never be quarantined.
  const declaredProvider = def => {
    const declared = def?.deepPtc?.provider;
    if (typeof declared === 'string') return declared;
    const original = masked?.full(def?.name)?.deepPtc?.provider;
    return typeof original === 'string' ? original : undefined;
  };
  // Most official tools are known by the name their module declares; the feature wrappers also mark theirs.
  const official = def => !!def && (isOfficialTool(def)
    || (!foreign(declaredProvider(def)) && directory.isOfficial?.(def.name) === true));
  const external = def => !!def && !official(def) && (declaredProvider(def) !== undefined
    || directory.isExternal?.(def.name) === true
    || foreign(directory.providerOf?.(def.name)));
  const resident = def => staysResident(def, directory.providerOf?.(def?.name) ?? '');
  const protectedName = (agent, name) => {
    const def = getTool(tools, name, agent);
    if (def && resident(def)) return true;
    return def ? !external(def) : directory.isOfficial?.(name) === true;
  };
  // The stored state without rows that have since become protected. Returns the stored object itself
  // when nothing was dropped, so callers can tell by identity whether there is anything to persist.
  const usableState = agent => {
    const state = entry(agent)?.state ?? blankState();
    const usable = rows => rows.filter(row => !protectedName(agent, row.name));
    const blockedRows = usable(state.blocked);
    const reported = state.report ? usable(state.report.tools) : [];
    if (blockedRows.length === state.blocked.length && reported.length === (state.report?.tools.length ?? 0)) return state;
    return { ...state, blocked: blockedRows, report: state.report ? { ...state.report, tools: reported } : null };
  };
  const blocked = (agent, name) => !protectedName(agent, name)
    && entry(agent)?.state.blocked.some(row => row.name === name) === true;
  const providerOf = def => officialToolSource(def)
    ?? declaredProvider(def)?.slice(0, 160)
    ?? directory.providerOf?.(def?.name)
    ?? 'unknown plugin';
  const remember = (row, name) => {
    row.selected.delete(name);
    row.selected.add(name);
    if (row.selected.size > 12) row.selected.delete(row.selected.values().next().value);
  };
  const api = {
    dispatched(exec) {
      const row = entry(exec.agent);
      if (!row || calls.has(exec)) return;
      const cleaned = usableState(exec.agent);
      if (cleaned !== row.state) save(exec.agent, row, cleaned);
      const definition = getTool(tools, exec.name, exec.agent);
      calls.set(exec, { epoch: row.state.epoch, definition, official: !external(definition), provider: providerOf(definition) });
    },
    guard(exec) {
      if (!creativeOn(exec.agent?.session) && isCreativeTool(exec.name)) return 'Deep creative mode is off in this conversation. Do not call this tool; the user turns the mode on in the side panel for this conversation.';
      return blocked(exec.agent, exec.name) ? `Deeper PTC: ${JSON.stringify(exec.name)} is quarantined in this conversation. Do not retry or diagnose it. Continue with another admitted equivalent or official tool. Only the user can reload all tool states.` : undefined; },
    observe(exec, result) {
      const call = calls.get(exec);
      // No definition means the name never belonged to a plugin, so there is nothing to quarantine.
      if (!call?.definition || call.official || resident(call.definition) || exec.name === DIRECTORY_TOOL || exec.name === 'run_code') return;
      const row = entry(exec.agent);
      if (!row || call.epoch !== row.state.epoch || blocked(exec.agent, exec.name)) return;
      const outcome = classifyToolOutcome(exec, result);
      if (!outcome) { row.strikes.delete(exec.name); return; }
      // Authorization and cancelled actions must never be converted to provider failover, and wrong
      // input says nothing about the tool.
      if (['denied', 'cancelled', 'command', 'input'].includes(outcome.kind)) return;
      if (!IMMEDIATE.has(outcome.kind)) {
        const strikes = (row.strikes.get(exec.name) ?? 0) + 1;
        row.strikes.set(exec.name, strikes);
        if (strikes < QUARANTINE_STRIKES) return;
      }
      const failure = { name: exec.name, provider: call.provider, kind: outcome.kind };
      save(exec.agent, row, { ...row.state, blocked: [...row.state.blocked, failure] });
      row.strikes.delete(exec.name);
      row.selected.delete(exec.name);
    },
    reset(agent) {
      const row = entry(agent);
      if (!row) throw new Error('No conversation is active');
      const count = row.state.blocked.length;
      save(agent, row, { ...blankState(), epoch: row.state.epoch + 1 });
      row.selected.clear();
      row.strikes.clear();
      return count;
    },
    status(agent) { return usableState(agent); },
    sdkDefinitions(agent, toolSet, compact = true) {
      const row = entry(agent);
      const excluded = new Set(usableState(agent).blocked.map(item => item.name));
      return definitions(agent, toolSet).filter(def => !excluded.has(def.name)
        && (!compact || !external(def) || def.name === DIRECTORY_TOOL || row?.selected.has(def.name) || resident(def))
        && (!masked?.hidden(def.name) || row?.selected.has(def.name)));
    },
    search(agent, args, toolSet) {
      const excluded = new Set(usableState(agent).blocked.map(item => item.name));
      const visible = definitions(agent, toolSet).filter(def => def.name !== DIRECTORY_TOOL && !excluded.has(def.name));
      // The catalog prefers the persisted summary: a tool file can be trimmed by hand, and the same
      // rows come back after a restart. A tool without a usable file keeps the live text.
      const rows = new Map(visible.map(definition => {
        const summary = cached?.summary(originalOf(definition));
        return [definition, summary === undefined ? definition : { name: definition.name, description: summary }];
      }));
      const originals = new Map(visible.map(definition => [definition.name, originalOf(definition)?.name ?? definition.name]));
      const found = result => ({ ...result, results: result.results.map(row => originals.get(row.name) === row.name || originals.get(row.name) === undefined
        ? row : { ...row, original: originals.get(row.name) }) });
      const externalTools = visible.filter(external);
      const result = searchCatalog(externalTools.map(definition => rows.get(definition)), args.query, args.offset, args.limit);
      if (result.total) return { layer: 'external', ...found(result) };
      const baseline = searchCatalog(visible.filter(official).map(definition => rows.get(definition)), args.query, args.offset, args.limit);
      if (baseline.total) return { layer: 'official', ...found(baseline) };
      const unattributed = visible.filter(def => !external(def) && !official(def));
      return { layer: 'unattributed', ...found(searchCatalog(unattributed.map(definition => rows.get(definition)), args.query, args.offset, args.limit)) };
    },
    load(agent, names, toolSet) {
      if (!Array.isArray(names) || names.length < 1 || names.length > 6 || names.some(name => !validName(name))) throw new Error('Load 1–6 exact tool names');
      const live = new Map(definitions(agent, toolSet).map(def => [def.name, def]));
      const row = entry(agent);
      if (!row) throw new Error('No conversation is active');
      let budget = 16000;
      const loaded = [], unavailable = [], deferred = [];
      for (const name of new Set(names)) {
        const def = live.get(name);
        if (!def || blocked(agent, name) || name === DIRECTORY_TOOL) { unavailable.push(name); continue; }
        const schema = disclosure(def);
        const size = Buffer.byteLength(JSON.stringify(schema), 'utf8');
        remember(row, name);
        if (size > budget) { deferred.push(name); continue; }
        budget -= size;
        loaded.push(schema);
      }
      return { loaded, unavailable, deferred, nextStep: true, note: 'Deferred names are selected and will appear in full in the next host SDK. Unavailable names are hidden or quarantined. No tool was executed. Use an equivalent or load fewer definitions.' };
    },
    text({ scope: agent, toolSet } = {}) {
      if (!object(agent)) return '';
      const row = entry(agent);
      if (!row) return '';
      const state = usableState(agent);
      const lines = [];
      if (state.blocked.length) {
        lines.push('Quarantined for this conversation; no retries or diagnosis. Finish the task using working equivalents. At completion briefly report these tool/plugin names and a possible compatibility problem:');
        lines.push(JSON.stringify(state.blocked.slice(0, 8).map(({ name, provider }) => ({ name, provider }))));
        if (state.blocked.length > 8) lines.push(`${state.blocked.length} tools total; the user interface retains the full list.`);
        lines.push('Check only necessary task state before replacing a possibly partial mutation. Reset is a user action.');
      }
      const available = routes.length ? new Set(definitions(agent, toolSet).map(def => def.name)) : new Set();
      for (const route of routes) {
        if (available.has(route.preferred) && !blocked(agent, route.preferred)) lines.push(`Prefer ${JSON.stringify(route.preferred)} when applicable; visible equivalents: ${JSON.stringify(route.fallback.filter(name => available.has(name) && !blocked(agent, name)))}. Read live schemas.`);
      }
      return lines.join('\n');
    },
    dispose() { sessions = new WeakMap(); calls = new WeakMap(); },
  };
  return api;
}
