// The plugin's outward contract and its prompt text, as snapshots a structural change must leave intact.
//
//   scripts/snapshots/contract.json  what hosts, open conversations and cached clients rely on: exported
//                                    data constants, prompt piece names and orders, tools, commands,
//                                    projection keys and versions, hooks, preset rows, client slots,
//                                    localStorage keys, data-dpt-* attributes and dpt-* classes.
//   scripts/snapshots/prompts.md     every prompt piece rendered for a Deeper PTC conversation, a Deeper PTC
//                                    subagent and a plain PTC conversation, the persona, tool
//                                    descriptions and schemas, and skill bodies.
//
// Collection runs in a child process with HOME, USERPROFILE, DSH_HOME and TEMP pointed at an empty
// folder, so nothing reads or writes the user's profile or virtual DSH homes. The plugin
// is driven through a stand-in host that records registrations; host modules are absent, so every
// layer that needs one is reported the same way on every run.
//
//   node scripts/contract.mjs            compare with the snapshots (exit 1 on a difference)
//   node scripts/contract.mjs --record   rewrite the snapshots (only for intended changes)
//
// Exported constants may gain entries (a new file); every recorded one must keep its value. All other
// sections must match exactly. Snapshots are recorded on one platform; on another the rendered
// prompts and registrations are compared per platform: host probe exports live under
// platformExports, machine path placeholders are compared with forward slashes, and prompt pieces
// are compared with only their platform-specific lines normalized. Shell rows follow the platform.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { format } from 'node:util';

const root = new URL('../', import.meta.url);
const snapshots = new URL('scripts/snapshots/', root);
const CONTRACT = new URL('contract.json', snapshots);
const PROMPTS = new URL('prompts.md', snapshots);

// Exports whose values report what this host offers, recorded per platform instead of as one value.
const PLATFORM_EXPORTS = new Set([
  'environment/host-shells.mjs:discoveredShells',
]);
// Platform- or machine-specific prompt lines are normalized line by line, never skipped, so a change
// to the remaining text of the same piece still fails on every platform.
const EXECUTION_ENVIRONMENT_TITLE = /^Section deeper-ptc:execution-environment \(environment\) — /u;
const ENV_CONTEXT_TITLE = /^Section deeper-ptc:env-context \(index\) — /u;
const REACHABILITY_TITLE = /^Section deeper-ptc:reachability \(guard\) — /u;
const REACHABILITY_BACKGROUND_LINES = [
  /^- A foreground command running > \d+ s or on a user message moves to a background job by itself \(early = reply to user\)\.$/gmu,
  /^- fl_bash executes commands directly and has no background mode \(bounded by timeoutMs\); split long work\.$/gmu,
];
function normalizePromptPlatform(title, text, crossPlatform) {
  if (ENV_CONTEXT_TITLE.test(title)) return text
    .replace(/^- 系统：.*$/gmu, '- 系统：<machine>').replace(/^- 硬件：.*$/gmu, '- 硬件：<machine>')
    .replace(/^- GitHub：.*$/gmu, '- GitHub：<auth>').replace(/^- npm：.*$/gmu, '- npm：<auth>');
  if (!crossPlatform) return text;
  if (EXECUTION_ENVIRONMENT_TITLE.test(title)) return text.replace(/^Execution environment: .*$/gmu, 'Execution environment: <platform-selected environment>');
  if (REACHABILITY_TITLE.test(title)) {
    for (const pattern of REACHABILITY_BACKGROUND_LINES) text = text.replace(pattern, '- <platform background mode>');
  }
  return text;
}
const rowNames = rows => (rows ?? []).flatMap(row => [row?.name ?? row?.id ?? '?', ...rowNames(Array.isArray(row?.config) ? row.config : []), ...rowNames(row?.plugins)]);
// Placeholder paths compare with forward slashes, so a Windows-recorded path matches a POSIX one.
function normalizePlaceholderPaths(value) {
  if (typeof value === 'string') return value.replace(/(<(?:repo|home|workspace)>)([^\s"'`]*)/gu, (_match, label, rest) => label + rest.replace(/\\+/gu, '/').replace(/\/{2,}/gu, '/'));
  if (Array.isArray(value)) return value.map(normalizePlaceholderPaths);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizePlaceholderPaths(item)]));
  return value;
}
function normalizePromptPaths(text) {
  return normalizePlaceholderPaths(text).replace(/(<home>\/bin\/dsh)\.(?:cmd|exe)\b/gu, '$1');
}
// A platform without a recorded value still gets its probe exports checked for their shape.
function validPlatformExport(key, value, platform) {
  if (key === 'environment/host-shells.mjs:discoveredShells') return Array.isArray(value) && value.every(shell =>
    shell && typeof shell === 'object' && typeof shell.path === 'string' && shell.path.length > 0
    && shell.id === `path:${shell.path}` && typeof shell.label === 'string' && shell.label.length > 0
    && typeof shell.family === 'string' && (platform === 'win32' ? shell.family === 'powershell' : ['bash', 'zsh'].includes(shell.family)));
  return true;
}
// The published preset carries the shell rows of the platform it was built on.
function publishedForPlatform(recorded, platform) {
  const preset = recorded.presets?.[`${platform}/auto`];
  return preset ? (recorded.published ?? []).map(entry => ({ ...entry, rows: rowNames(preset.plugins) })) : undefined;
}

// ---------------------------------------------------------------------------------------------------
// Collection (child process)
// ---------------------------------------------------------------------------------------------------

const sorted = (rows, key = row => row.name) => [...rows].sort((a, b) => String(key(a)).localeCompare(String(key(b))) || JSON.stringify(a).localeCompare(JSON.stringify(b)));
const plainData = value => {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(plainData);
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return Object.values(value).every(plainData);
  return false;
};

/** A stand-in for every host service: callable, any property is another stand-in, never a thenable. */
function anything() {
  const target = function () {};
  const proxy = new Proxy(target, {
    get: (_target, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : prop === 'length' ? 0 : proxy),
    apply: () => proxy,
    construct: () => proxy,
  });
  return proxy;
}

function standInHost(record, owner) {
  const done = () => {};
  const presets = {
    presetForSession: session => session?.header?.agentPreset,
    register: definition => { record.published.push({ owner, definition }); return done; }, readDocument: async () => { throw new Error('no preset documents in the stand-in host'); },
    list: () => [], compositionInventory: async () => [], defaultId: 'ptc',
  };
  const services = {
    agentPresets: presets,
    systemPrompt: {
      section: row => { record.sections.push({ owner, row }); return done; },
      context: row => { record.contexts.push({ owner, row }); return done; },
    },
    tools: {
      register: definition => { record.tools.push({ owner, definition }); return done; },
      get: () => undefined, definitions: () => [], list: () => [], guard: () => done, restrict: () => done,
    },
    commands: { register: definition => { record.commands.push({ owner, definition }); return done; } },
    sessionProjections: {
      register: async definition => { record.projections.push({ owner, definition }); return { stateOf: () => undefined, dispose: done, snapshot: () => ({ values: {} }) }; },
      snapshot: () => ({ values: {} }),
    },
    skills: { register: registration => { record.skills.push({ owner, registration }); return done; }, list: () => [] },
    settings: { configure: () => done },
  };
  const service = name => services[name] ?? (services[name] = anything());
  const ctx = new Proxy({
    // An error the plugin logs (a preset that could not be built, a layer that crashed) is part of the contract.
    logger: { info: done, warn: done, error: (...args) => record.failures.push(`${owner}: logged error: ${format(...args)}`), debug: done },
    fiber: anything(),
    get: name => service(name),
    effect: (fn) => { try { const dispose = fn(); return typeof dispose === 'function' ? dispose : done; } catch (error) { record.failures.push(`${owner}: effect: ${error.message}`); return done; } },
    on: (name) => { record.hooks.add(name); return done; },
    emit: done,
    inject: (names, callback) => { try { callback(ctx); } catch (error) { record.failures.push(`${owner}: inject ${names}: ${error.message}`); } },
    plugin: (plugin, config) => {
      let result;
      try { result = Promise.resolve(typeof plugin === 'function' ? plugin(ctx, config) : plugin?.apply?.(ctx, config)); }
      catch (error) { result = Promise.reject(error); }
      result = result.catch(error => { record.failures.push(`${owner}: ${plugin?.name ?? 'plugin'}: ${error.message}`); throw error; });
      result.catch(done);
      return { await: () => result, dispose: async () => {} };
    },
  }, { get: (target, prop) => (prop in target ? target[prop] : typeof prop === 'string' ? service(prop) : undefined) });
  return ctx;
}

const settle = async () => { for (let round = 0; round < 20; round++) await new Promise(done => setTimeout(done, 5)); };

const CONFIG = {
  environment: 'auto', wslDistribution: '', shellExecutable: '', pluginLab: false, foregroundSeconds: 30,
  toolCompatibility: true, toolPreferences: [], compactToolCatalog: true, hostPlatform: process.platform,
  presetCompat: true, presetFallback: 'ptc', presetSupport: {}, disabledShellTools: [], toolOverrides: [],
  conversationCards: true, projectCards: true, taskBrief: true, deepSleep: true, mobileCards: true,
  notifySound: true, notifyDone: true, notifyPopup: 'always', notifyVolume: 70, notifyCardSound: 'default',
  notifyDoneSound: 'default', notifyHost: 'client', shellChoices: [],
};
const config = new Proxy({}, { get: (_target, key) => ({ get: () => CONFIG[key] }) });

function session(kind, cwd) {
  const header = { agentPreset: kind === 'ptc' ? 'ptc' : 'deeper-ptc', cwd };
  if (kind === 'subagent') Object.assign(header, { parentSession: 'contract-parent', delegationDepth: 1 });
  return { id: 'contract-' + kind, header, cwd };
}
const AUDIENCES = ['deeper-ptc', 'subagent', 'ptc'];

async function render(text, agent) {
  if (typeof text === 'string') return text;
  if (typeof text !== 'function') return `<${typeof text}>`;
  try { const value = await text({ agent, scope: agent, toolSet: undefined }); return typeof value === 'string' ? value : JSON.stringify(value); }
  catch (error) { return `<error: ${error.message}>`; }
}

// Host modules the layers load while installing. The stand-ins record nothing; they let a layer reach
// its registrations. Official tool modules become empty plugins, so Deeper PTC's wrappers still mount.
const HOST_STUBS = {
  '@deepseek-ai/dsh-session': 'export function appendPluginRecord() {}',
  '@deepseek-ai/dsh-llm': 'export function createUserMessage(message) { return message; }',
  '@deepseek-ai/dsh-scope': 'export function scopeTarget() { return undefined; }',
  '@deepseek-ai/dsh-skill': 'export function isModelInvocable() { return true; }',
  '@deepseek-ai/dsh-tools/pipeline': 'export {};',
};
const OFFICIAL_TOOL = /^@deepseek-ai\/dsh-tool-[\w-]+$/u;

async function installHostStubs() {
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve(specifier, context, next) {
      const source = HOST_STUBS[specifier] ?? (OFFICIAL_TOOL.test(specifier) ? "export const name = 'official-stand-in'; export const inject = []; export function apply() {}" : undefined);
      if (source === undefined) return next(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
}

async function collect() {
  await installHostStubs();
  const home = process.env.DEEPER_PTC_CONTRACT_HOME;
  const libUrl = new URL('lib/', root);
  const libFiles = readdirSync(fileURLToPath(libUrl), { recursive: true }).map(name => String(name).replaceAll('\\', '/')).filter(name => name.endsWith('.mjs')).sort();
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const contract = { platform: process.platform, exports: {}, platformExports: {}, packageExports: manifest.exports, failures: [] };
  const prompts = [];

  // Exported data constants (functions, classes and runtime bridges hold no data and are skipped).
  for (const file of libFiles) {
    let namespace;
    try { namespace = await import(new URL(file, libUrl)); } catch (error) { contract.failures.push(`import ${file}: ${error.message}`); continue; }
    for (const [name, value] of Object.entries(namespace)) if (plainData(value)) {
      const key = `${file}:${name}`;
      if (PLATFORM_EXPORTS.has(key)) (contract.platformExports[key] ??= {})[process.platform] = value;
      else contract.exports[key] = value;
    }
  }

  // Derived presets from the pinned official declaration, for every platform and environment.
  const { availableEnvironments, BASE_SNAPSHOT, deriveDeepPtc, personaFrom } = await import(new URL('preset/model.mjs', libUrl));
  const { parseOfficialPreset } = await import(new URL('preset/upstream.mjs', libUrl));
  const provenance = JSON.parse(readFileSync(new URL('compatibility.json', root), 'utf8'));
  const upstream = parseOfficialPreset(readFileSync(new URL(`test/fixtures/ptc-${provenance.verifiedUpstream}.patch.yml`, root), 'utf8'));
  const settingsFor = (environment, platform, arch = 'x64') => ({ environment, hostArch: arch, wslDistribution: '', shellExecutable: platform === 'win32' && environment === 'bash' ? 'C:/niubash/bash.exe' : '',
    pluginLab: false, foregroundSeconds: 30, toolCompatibility: true, toolPreferences: [], compactToolCatalog: true, disabledShellTools: [], toolOverrides: [],
    projectCards: true, conversationCards: true, taskBrief: true, deepSleep: true, safeMode: false, executors: BASE_SNAPSHOT });
  contract.presets = {};
  const rowConfigs = new Map();
  const persona = personaFrom();
  // The persona is recorded once in prompts.md; the presets name it.
  const withoutPersona = preset => JSON.parse(JSON.stringify(preset)
    .replaceAll(JSON.stringify(persona.prefix), '"<persona prefix>"').replaceAll(JSON.stringify(persona.suffix), '"<persona suffix>"'));
  for (const platform of ['win32', 'darwin', 'linux']) {
    for (const environment of availableEnvironments(platform, 'x64')) {
      const { preset } = deriveDeepPtc(upstream, settingsFor(environment, platform), platform);
      contract.presets[`${platform}/${environment}`] = withoutPersona(preset);
      if (platform === process.platform && environment === 'auto') {
        const walk = rows => { for (const row of rows ?? []) { if (typeof row?.name === 'string' && row.name.startsWith('dsh-deeper-ptc/') && !rowConfigs.has(row.name)) rowConfigs.set(row.name, row.config); if (Array.isArray(row?.config)) walk(row.config); if (Array.isArray(row?.plugins)) walk(row.plugins); } };
        walk(preset.plugins);
      }
    }
  }
  prompts.push(['Persona prefix', persona.prefix], ['Persona suffix', persona.suffix]);

  // Registrations: the profile-level plugin, then every preset row module with its derived config.
  const record = { sections: [], contexts: [], tools: [], commands: [], projections: [], skills: [], published: [], hooks: new Set(), failures: [] };
  const entry = await import(new URL('index.mjs', libUrl));
  try { entry.apply(standInHost(record, 'index'), config); } catch (error) { record.failures.push(`index: ${error.message}`); }
  await settle();
  const rows = Object.keys(manifest.exports).filter(key => key !== '.' && key !== './client'
    && /^\.\/[\w-]+$/u.test(key) && /\.(?:mjs|cjs|js)$/u.test(manifest.exports[key])).sort();
  for (const key of rows) {
    const name = 'dsh-deeper-ptc/' + key.slice(2);
    const module = await import(new URL(manifest.exports[key], root));
    try { await module.apply?.(standInHost(record, key.slice(2)), rowConfigs.get(name) ?? {}); }
    catch (error) { record.failures.push(`${key.slice(2)}: ${error.message}`); }
  }
  await settle();

  const cwd = join(home, 'workspace');
  mkdirSync(cwd, { recursive: true });
  const agents = Object.fromEntries(AUDIENCES.map(kind => [kind, { id: 'contract-' + kind, session: session(kind, cwd) }]));
  const pieces = async (kind, list) => {
    const out = [];
    for (const { owner, row } of sorted(list, item => item.row.name)) {
      out.push({ name: row.name, owner, order: row.order ?? null, interpolate: row.interpolate ?? null, required: row.required ?? null });
      for (const audience of AUDIENCES) prompts.push([`${kind} ${row.name} (${owner}) — ${audience}`, await render(row.text, agents[audience])]);
    }
    return out;
  };
  contract.sections = await pieces('Section', record.sections);
  contract.contexts = await pieces('Context', record.contexts);
  contract.tools = sorted(record.tools.map(({ owner, definition }) => ({ name: definition.name, owner, resident: definition.resident ?? null })));
  for (const { owner, definition } of sorted(record.tools, item => item.definition.name)) {
    prompts.push([`Tool ${definition.name} (${owner})`,`${definition.description ?? ''}\n\n${JSON.stringify(definition.parameters ?? null, null, 2)}`]);
  }
  contract.commands = sorted(record.commands.map(({ owner, definition }) => ({ name: definition.name, owner, description: definition.description ?? null, recordInput: definition.recordInput ?? null })));
  contract.projections = sorted(record.projections.map(({ owner, definition }) => ({ key: definition.key, owner, stateVersion: definition.stateVersion ?? null })), row => row.key);
  contract.skills = sorted(record.skills.map(({ owner, registration }) => ({ name: registration.name, owner, source: registration.source ?? null })));
  for (const { owner, registration } of sorted(record.skills, item => item.registration.name)) {
    prompts.push([`Skill ${registration.name} (${owner})`,`${registration.description ?? ''}\n\n${registration.content ?? ''}`]);
  }
  contract.hooks = [...record.hooks].sort();
  // The preset the plugin publishes on this platform with the default settings: its id and row names.
  contract.published = record.published.map(({ owner, definition }) => ({ owner, id: definition?.id ?? null, rows: rowNames(definition?.plugins) }));
  contract.failures.push(...[...new Set(record.failures)].sort());
  contract.client = collectClient();
  // Machine paths become placeholders in every spelling they appear in: as is, JSON-escaped (prompts
  // quote paths inside JSON) and with forward slashes.
  const places = [[cwd, '<workspace>'], [home, '<home>'], [fileURLToPath(root).replace(/[\\/]$/u, ''), '<repo>']];
  const spellings = path => [path.replaceAll('\\', '\\\\\\\\'), path.replaceAll('\\', '\\\\'), path, path.replaceAll('\\', '/')];
  const scrub = text => {
    let out = String(text);
    for (const [path, label] of places) for (const spelling of spellings(path)) out = out.replaceAll(spelling, label);
    return out;
  };
  const collected = JSON.parse(scrub(JSON.stringify(contract)));
  collected.exports = normalizePlaceholderPaths(collected.exports);
  return { contract: collected, prompts: prompts.map(([title, text]) => [title, scrub(text)]) };
}

/** Client contract: slots it registers (by running the bundle on a stand-in host) and the DOM and storage names it owns. */
function collectClient() {
  const source = readFileSync(new URL('lib/client.js', root), 'utf8');
  const slots = [];
  // The UI text, by language and key (sorted, so moving entries between blocks changes nothing).
  const dictionaries = {};
  const extra = [];
  let plugin;
  const done = () => {};
  const slotApi = {
    inject: (_name, register) => { try { const dispose = register(); return typeof dispose === 'function' ? dispose : done; } catch { return done; } },
    register: (spec) => { slots.push({ name: spec.name, id: spec.id ?? null, key: spec.key ?? null, order: spec.order ?? null }); return done; },
  };
  const ctx = new Proxy({
    slots: slotApi,
    locale: { bind: () => key => key, register: (_ns, value) => { for (const [lang, table] of Object.entries(value ?? {})) dictionaries[lang] = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b))); return done; }, subscribe: () => done, getSnapshot: () => ({ revision: 0 }) },
    configForms: { get: () => ({ getSnapshot: () => ({ status: 'unavailable' }), subscribe: () => done }), whileServed: (_names, run) => run() },
    effect: fn => { try { const dispose = fn(); return typeof dispose === 'function' ? dispose : done; } catch { return done; } },
    inject: (names, callback) => {
      const child = new Proxy({ slots: slotApi, effect: ctx.effect, get: name => child[name],
        uiConversation: { events: { register: spec => { extra.push(`event ${spec.kind}`); return done; } } },
        sidebarRightTabs: { register: spec => { extra.push(`sidebar tab ${spec.id}/${spec.kind}`); return done; } },
      }, { get: (target, prop) => (prop in target ? target[prop] : typeof prop === 'string' ? anything() : undefined) });
      try { callback(child); } catch { /* recorded as missing slots */ }
    },
  }, { get: (target, prop) => (prop in target ? target[prop] : typeof prop === 'string' ? anything() : undefined) });
  const sandbox = { window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(name => {
    if (name === 'react') return { createElement: () => null, Component: class {}, useSyncExternalStore: () => 0, useState: v => [v, done], useEffect: done, useRef: v => ({ current: v }), useMemo: f => f(), useCallback: f => f, Fragment: 'f' };
    throw new Error('no ' + name);
  }); } } }, console: { log: done, warn: done, error: done } };
  sandbox.globalThis = sandbox;
  try {
    vm.runInNewContext(source, sandbox);
    plugin.apply(ctx);
  } catch (error) { extra.push(`client failure: ${error.message}`); }
  const matches = pattern => [...new Set([...source.matchAll(pattern)].map(match => match[1]))].sort();
  return {
    slots: sorted(slots, row => `${row.name}|${row.id}|${row.key}`),
    dictionaries,
    registrations: [...new Set(extra)].sort(),
    storageKeys: matches(/`\$\{PLUGIN\}:([\w-]+)`/gu),
    dataAttributes: matches(/['"`\[ ](data-dpt-[\w-]+)/gu),
    classNames: matches(/(?<![\w-])\.?(dpt-[a-z][\w-]*)/gu),
  };
}

// ---------------------------------------------------------------------------------------------------
// Snapshots and comparison (parent process)
// ---------------------------------------------------------------------------------------------------

// Pieces are delimited by a marker line, since the prompts themselves contain Markdown headings.
const PIECE = /^<!-- piece: (.*) -->$/mu;

export function promptsText(prompts, platform) {
  const lines = [`<!-- Generated by node scripts/contract.mjs --record on ${platform}. Review every change: these are the model's words. -->`, ''];
  const seen = new Map();
  for (const [title, text] of prompts) {
    const count = (seen.get(title) ?? 0) + 1;
    seen.set(title, count);
    lines.push(`<!-- piece: ${count > 1 ? `${title} #${count}` : title} -->`, '````text', text === '' ? '(empty)' : text, '````', '');
  }
  return lines.join('\n');
}

/** Differences between a recorded contract and a fresh one, as readable lines. */
export function contractDifferences(recorded, current) {
  const out = [];
  for (const [key, value] of Object.entries(recorded.exports ?? {})) {
    if (!(key in (current.exports ?? {}))) out.push(`export ${key} is gone`);
    else if (JSON.stringify(current.exports[key]) !== JSON.stringify(normalizePlaceholderPaths(value))) out.push(`export ${key} changed`);
  }
  for (const [key, byPlatform] of Object.entries(recorded.platformExports ?? {})) {
    const value = current.platformExports?.[key]?.[current.platform];
    if (value === undefined) { out.push(`export ${key} is gone`); continue; }
    const expected = byPlatform?.[current.platform];
    if (expected === undefined) { if (!validPlatformExport(key, value, current.platform)) out.push(`export ${key} changed`); continue; }
    if (JSON.stringify(value) !== JSON.stringify(expected)) out.push(`export ${key} changed`);
  }
  const samePlatform = recorded.platform === current.platform;
  for (const section of Object.keys(recorded)) {
    if (section === 'exports' || section === 'platform' || section === 'platformExports') continue;
    if (!samePlatform && ['tools', 'commands', 'projections', 'skills', 'hooks', 'failures'].includes(section)) continue;
    let expected = recorded[section];
    if (section === 'published' && !samePlatform) {
      expected = publishedForPlatform(recorded, current.platform);
      if (expected === undefined) { out.push(`published: no recorded ${current.platform} preset to compare against`); continue; }
    }
    const before = JSON.stringify(expected);
    const after = JSON.stringify(current[section]);
    if (before === after) continue;
    if (Array.isArray(expected)) {
      const a = new Set(expected.map(row => JSON.stringify(row)));
      const b = new Set((current[section] ?? []).map(row => JSON.stringify(row)));
      for (const row of a) if (!b.has(row)) out.push(`${section}: missing ${row}`);
      for (const row of b) if (!a.has(row)) out.push(`${section}: unexpected ${row}`);
    } else if (expected && typeof expected === 'object') {
      for (const key of new Set([...Object.keys(expected), ...Object.keys(current[section] ?? {})])) {
        if (JSON.stringify(expected[key]) !== JSON.stringify(current[section]?.[key])) out.push(`${section}.${key} changed`);
      }
    } else out.push(`${section} changed`);
  }
  return out;
}

export function promptDifferences(recordedText, currentText, { crossPlatform = false } = {}) {
  const split = text => {
    const parts = text.split(new RegExp(PIECE.source, 'gmu'));
    const pieces = new Map();
    for (let index = 1; index < parts.length; index += 2) {
      const title = parts[index];
      const body = normalizePromptPlatform(title, crossPlatform ? normalizePromptPaths(parts[index + 1]) : parts[index + 1], crossPlatform);
      pieces.set(title, body);
    }
    return pieces;
  };
  const a = split(recordedText);
  const b = split(currentText);
  const out = [];
  for (const [title, body] of a) if (!b.has(title)) out.push(`prompt piece missing: ${title}`);
    else if (b.get(title) !== body) out.push(`prompt piece changed: ${title}`);
  for (const title of b.keys()) if (!a.has(title)) out.push(`prompt piece added: ${title}`);
  return out;
}

function runCollector() {
  const home = mkdtempSync(join(tmpdir(), 'deeper-ptc-contract-'));
  try {
    // A stand-in DSH CLI inside the empty home: the prompts name the CLI's path, which must not depend
    // on (or reveal) where this machine installed DSH.
    const cli = join(home, 'bin', process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
    mkdirSync(join(home, 'bin'), { recursive: true });
    writeFileSync(cli, '');
    const env = { ...process.env, HOME: home, USERPROFILE: home, DSH_HOME: join(home, '.dsh'), TEMP: home, TMP: home, TMPDIR: home,
      DEEPER_PTC_NOTICES: 'off', DEEPER_PTC_CONTRACT_HOME: home, DSH_DESKTOP_CLI: cli };
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--collect'], { env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 120_000, windowsHide: true });
    if (result.status !== 0) throw new Error(`contract collection failed (${result.status ?? result.signal}):\n${result.stderr}`);
    return JSON.parse(result.stdout);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.includes('--collect')) {
    const result = await collect();
    await new Promise(resolve => process.stdout.write(JSON.stringify(result), resolve));
    process.exit(0);
  }
  const { contract, prompts } = runCollector();
  const text = promptsText(prompts, contract.platform);
  if (process.argv.includes('--record')) {
    // A recording on one platform keeps the values other platforms recorded before it.
    try {
      const previous = JSON.parse(readFileSync(CONTRACT, 'utf8'));
      for (const [key, byPlatform] of Object.entries(previous.platformExports ?? {})) {
        for (const [platform, value] of Object.entries(byPlatform ?? {})) {
          if (platform !== contract.platform) (contract.platformExports[key] ??= {})[platform] = value;
        }
      }
    } catch { /* first recording */ }
    mkdirSync(snapshots, { recursive: true });
    writeFileSync(CONTRACT, JSON.stringify(contract, null, 2) + '\n');
    writeFileSync(PROMPTS, text);
    console.log(`Recorded ${Object.keys(contract.exports).length} exported constants, ${contract.sections.length} sections, ${contract.contexts.length} contexts, ${contract.tools.length} tools, ${contract.commands.length} commands, ${contract.projections.length} projections, ${contract.skills.length} skills, ${contract.client.slots.length} client slots, ${prompts.length} prompt pieces.`);
  } else {
    const recorded = JSON.parse(readFileSync(CONTRACT, 'utf8'));
    const problems = contractDifferences(recorded, contract);
    const recordedPrompts = readFileSync(PROMPTS, 'utf8').replaceAll('\r\n', '\n');
    const crossPlatform = recorded.platform !== contract.platform;
    problems.push(...promptDifferences(recordedPrompts, text, { crossPlatform }));
    if (crossPlatform) {
      const missing = Object.entries(recorded.platformExports ?? {})
        .filter(([, byPlatform]) => !(contract.platform in (byPlatform ?? {}))).map(([key]) => key);
      if (missing.length > 0) console.log(`Contract: no recorded ${contract.platform} value for ${missing.join(', ')}; checked shape only.`);
      console.log(`Contract: snapshots were recorded on ${recorded.platform}; compared prompts and sections/contexts on ${contract.platform} with platform-specific lines normalized.`);
    }
    for (const added of Object.keys(contract.exports).filter(key => !(key in recorded.exports))) console.log(`Contract note: new export ${added}`);
    if (problems.length > 0) {
      for (const line of problems) console.log('Contract: ' + line);
      console.log('If the change is intended, review it and run node scripts/contract.mjs --record.');
      process.exitCode = 1;
    }
  }
}
