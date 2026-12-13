import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createMcpCache, mcpCacheMode, publishMcpCacheMode, schemaHash } from '../lib/tools/mcp-cache.mjs';
import { createMcpMask, trimDescription } from '../lib/tools/mcp-mask.mjs';
import { createCompatibilityState } from '../lib/tools/tool-policy.mjs';

// Definitions as the host publishes them, description and schema intact: the cache exists to keep
// exactly these two fields, so a made-up fixture would not test what is stored.
const analyzeFunction = {
  name: 'mcp__rea__analyze_function',
  description: 'Inspect one native function by symbol or provider-returned address. Default summary returns identity, pseudocode size, facet counts and value-flow availability while retaining the complete dossier. Read selected facts with inspect_analysis_view using normalized_result.parent_evidence_id; detail complete returns everything inline.',
  parameters: { type: 'object', additionalProperties: false, required: ['procedure'], properties: {
    procedure: { type: 'string', minLength: 1, description: 'Symbol or provider-returned address.' },
    detail: { type: 'string', enum: ['complete', 'summary'], description: 'summary (default) returns a compact dossier; complete returns the full analysis.' },
  } },
  output: { schema: {} },
};
const desktopSnapshot = {
  name: 'mcp__agent-desktop__desktop_snapshot',
  description: 'agent-desktop snapshot: Capture accessibility tree as structured JSON with @ref IDs',
  parameters: { type: 'object', additionalProperties: false, properties: {
    app: { type: 'string', description: 'Filter to application by name' },
    max_depth: { type: 'integer', default: 10, description: 'Maximum tree depth (default 10)' },
  } },
  output: { schema: {} },
};

const temps = [];
function cacheDir() {
  const directory = mkdtempSync(join(tmpdir(), 'dptc-mcp-'));
  temps.push(directory);
  return directory;
}
after(() => { for (const directory of temps) rmSync(directory, { recursive: true, force: true }); });

const mask = () => createMcpMask({ mode: 'trim' });
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

function toolLayer(definitions) {
  const live = new Map(definitions.map(definition => [definition.name, definition]));
  const tools = {
    get: (name, agent, admitted) => !admitted || admitted.has(name) ? live.get(name) : undefined,
    definitions: (agent, admitted) => [...live.values()].filter(def => !admitted || admitted.has(def.name)),
  };
  return { tools, live, agent: { session: {} }, storage: { read: () => undefined, write: () => {} } };
}

test('the index and full tiers differ only in the payload they persist', () => {
  const directory = cacheDir();
  const trim = mask();
  const index = createMcpCache({ directory, mode: 'index', mask: trim });
  const record = index.remember(analyzeFunction);
  const file = join(directory, 'mcp', 'rea', 'analyze_function.json');
  assert.equal(index.fileOf(analyzeFunction.name), file, 'the path is <state>/mcp/<server>/<tool>.json');
  assert.equal(record.name, analyzeFunction.name);
  assert.equal(record.masked, 'mcp_rea_analyze_function');
  assert.equal(record.server, 'rea');
  assert.equal(record.tool, 'analyze_function');
  assert.equal(record.summary, trimDescription(analyzeFunction.description));
  assert.match(record.schemaHash, /^[0-9a-f]{64}$/u);
  assert.equal(new Date(record.writtenAt).toISOString(), record.writtenAt, 'writtenAt is an ISO timestamp');

  const stored = readJson(file);
  assert.deepEqual(Object.keys(stored).sort(),
    ['masked', 'name', 'schemaHash', 'server', 'summary', 'tool', 'writtenAt']);
  assert.equal(stored.description, undefined, 'the index tier does not persist the description');
  assert.equal(stored.parameters, undefined, 'nor the schema');

  // A full record written over the same file upgrades it in place; the fingerprint is the same because
  // it describes the same live definition, only the payload got larger.
  const full = createMcpCache({ directory, mode: 'full', mask: trim });
  full.remember(analyzeFunction);
  const expanded = readJson(file);
  assert.equal(expanded.description, analyzeFunction.description);
  assert.deepEqual(expanded.parameters, analyzeFunction.parameters);
  assert.equal(expanded.schemaHash, stored.schemaHash);

  // Ordinary server/tool names stay readable, including the host's dash.
  createMcpCache({ directory, mode: 'index' }).remember(desktopSnapshot);
  assert.ok(existsSync(join(directory, 'mcp', 'agent-desktop', 'desktop_snapshot.json')));
  assert.equal(readJson(join(directory, 'mcp', 'agent-desktop', 'desktop_snapshot.json')).server, 'agent-desktop');
});

test('a host tool name can never place a file outside the cache folder', () => {
  const directory = cacheDir();
  const cache = createMcpCache({ directory, mode: 'index' });
  const hostile = { name: 'mcp__evil__../../outside', description: 'x', parameters: { type: 'object' } };
  const file = cache.fileOf(hostile.name);
  const root = resolve(directory);
  assert.ok(resolve(file).startsWith(root + sep), `${file} stays under ${root}`);
  assert.equal(cache.remember(hostile).name, hostile.name, 'the record still names the host tool');
  assert.ok(existsSync(file));
});

test('a changed registry definition is rewritten and never served stale', () => {
  const directory = cacheDir();
  const trim = mask();
  const full = createMcpCache({ directory, mode: 'full', mask: trim });
  const file = full.fileOf(analyzeFunction.name);
  const before = full.remember(analyzeFunction);
  const changed = {
    ...analyzeFunction,
    description: `${analyzeFunction.description} Now with page tokens.`,
    parameters: { ...analyzeFunction.parameters, properties: {
      ...analyzeFunction.parameters.properties,
      page_token: { type: 'string', description: 'Resume token returned by a previous call.' },
    } },
  };
  const served = full.expanded(changed);
  assert.equal(served.description, changed.description, 'the live description is what gets served');
  assert.deepEqual(served.parameters, changed.parameters, 'and the live schema');
  const healed = readJson(file);
  assert.equal(healed.schemaHash, schemaHash(changed));
  assert.notEqual(healed.schemaHash, before.schemaHash);
  assert.equal(healed.description, changed.description, 'the stale file was rewritten');

  // The index tier heals the same way: its summary follows the definition the server publishes now.
  const index = createMcpCache({ directory, mode: 'index', mask: trim });
  assert.equal(index.summary(changed), trimDescription(changed.description));
  assert.equal(readJson(file).summary, trimDescription(changed.description));

  // A record copied from another tool is not trusted just because its hash is well formed.
  full.remember(desktopSnapshot);
  const other = { ...desktopSnapshot, name: 'mcp__rea__desktop_snapshot' };
  writeFileSync(file, readFileSync(full.fileOf(desktopSnapshot.name), 'utf8'));
  assert.equal(full.expanded(other).description, other.description, 'a renamed copy is rebuilt for its own tool');
  assert.equal(readJson(full.fileOf(other.name)).name, other.name);
  writeFileSync(file, readFileSync(full.fileOf(desktopSnapshot.name), 'utf8'));
  assert.equal(full.expanded(analyzeFunction).description, analyzeFunction.description, 'the name in the file must match the live tool');
  assert.equal(readJson(file).name, analyzeFunction.name, 'and the file is repaired');
});

test('a tool that declares no schema is complete, so a second remember leaves its file alone', () => {
  const directory = cacheDir();
  const cache = createMcpCache({ directory, mode: 'full' });
  const bare = { name: 'mcp__rea__no_schema', description: 'Run the recorded tool. It takes no arguments.' };
  const first = cache.remember(bare);
  const file = cache.fileOf(bare.name);
  assert.deepEqual(readJson(file).parameters, null, 'a full record says "no schema" instead of omitting the field');
  assert.equal(first.name, bare.name);
  // The marker survives only when the record already counts as complete: otherwise every catalog
  // search rewrites the file of a tool that simply takes no arguments.
  const record = readJson(file);
  record.summary = 'hand trimmed: no-schema tool';
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  assert.equal(cache.remember(bare).summary, 'hand trimmed: no-schema tool');
  assert.equal(readJson(file).summary, 'hand trimmed: no-schema tool', 'nothing was rewritten');
  const expanded = cache.expanded(bare);
  assert.equal(expanded.description, bare.description);
  assert.equal(expanded.parameters, undefined, 'a null schema keeps the shape a missing one had');
});

test('an unchanged index file is parsed once while a changed one is read again', () => {
  const directory = cacheDir();
  const cache = createMcpCache({ directory, mode: 'index' });
  cache.remember(analyzeFunction);
  const second = cache.remember(analyzeFunction);
  assert.equal(cache.remember(analyzeFunction), second, 'the index row is reused while the file on disk is unchanged');
  // A hand edit changes the file, so a catalog search must see it; only the stamp check may be skipped.
  const file = cache.fileOf(analyzeFunction.name);
  const record = readJson(file);
  record.summary = 'zebra keeper: the hand-trimmed catalog line';
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  assert.equal(cache.summary(analyzeFunction), 'zebra keeper: the hand-trimmed catalog line');
  assert.equal(cache.remember(analyzeFunction), cache.remember(analyzeFunction), 'and the new row is reused in turn');
});

test('a failed write warns once and the caller keeps the live definition', () => {
  const parent = cacheDir();
  const blocker = join(parent, 'blocker');
  writeFileSync(blocker, 'a file where a directory is needed');
  const warnings = [];
  const cache = createMcpCache({ directory: join(blocker, 'cache'), mode: 'full',
    mask: mask(), logger: { warn: (...args) => warnings.push(args) } });
  assert.equal(cache.remember(analyzeFunction), undefined);
  assert.equal(cache.expanded(analyzeFunction), undefined, 'a load falls back to the registry');
  assert.equal(cache.summary(analyzeFunction), undefined, 'and so does a search');
  assert.equal(warnings.length, 1, 'one warning for the folder, not one per attempt');
  assert.match(warnings[0][0], /cannot cache the MCP definition/u);

  // The directory tool still answers with complete definitions: a broken cache folder never disables it.
  const layer = toolLayer([analyzeFunction]);
  const trim = mask();
  trim.markCallable(trim.masked(analyzeFunction.name), true);
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, trim, cache);
  const found = state.search(layer.agent, { query: 'native function' });
  assert.equal(found.results[0].name, 'mcp_rea_analyze_function');
  const loaded = state.load(layer.agent, ['mcp_rea_analyze_function']);
  assert.deepEqual(loaded.unavailable, []);
  assert.equal(loaded.loaded[0].description, analyzeFunction.description);
  assert.deepEqual(loaded.loaded[0].parameters, analyzeFunction.parameters);
});

// Four processes writing the same tool file: the file must end up as a complete record from one of
// them, never as a mix. The atomic temp-file + rename is the only thing being tested here.
const WRITER = `
(async () => {
  const { parentPort, workerData } = await import('node:worker_threads');
  try {
    const { createMcpCache } = await import(workerData.module);
    const cache = createMcpCache({ directory: workerData.directory, mode: 'full' });
    for (let round = 0; round < workerData.rounds; round++) {
      cache.remember({ ...workerData.definition, description: workerData.definition.description + ' ' + workerData.tag + ' ' + round });
    }
    parentPort.postMessage({ tag: workerData.tag });
  } catch (error) {
    parentPort.postMessage({ error: String(error?.stack ?? error) });
  }
})();
`;

test('concurrent writers to one tool file leave one complete record', async () => {
  const directory = cacheDir();
  const module = new URL('../lib/tools/mcp-cache.mjs', import.meta.url).href;
  const results = await Promise.all([0, 1, 2, 3].map(index => new Promise((resolvePromise, reject) => {
    const worker = new Worker(WRITER, { eval: true,
      workerData: { module, directory, rounds: 15, tag: `w${index}`, definition: analyzeFunction } });
    worker.once('message', resolvePromise);
    worker.once('error', reject);
  })));
  assert.deepEqual(results.filter(row => row?.error).map(row => row.error), []);
  const record = readJson(join(directory, 'mcp', 'rea', 'analyze_function.json'));
  assert.equal(record.name, analyzeFunction.name);
  assert.equal(record.masked, 'mcp_rea_analyze_function');
  assert.equal(record.schemaHash, schemaHash({ description: record.description, parameters: record.parameters }),
    'the surviving record is internally consistent, not a torn mix');
  assert.match(record.description, / w\d+ \d+$/u, 'one writer\'s whole payload won');
});

test('search reads the indexed summary, and a hand-trimmed file changes the catalog', () => {
  const directory = cacheDir();
  const trim = mask();
  trim.markCallable(trim.masked(analyzeFunction.name), true);
  const cache = createMcpCache({ directory, mode: 'index', mask: trim });
  const layer = toolLayer([analyzeFunction, desktopSnapshot]);
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, trim, cache);

  const first = state.search(layer.agent, { query: 'native function' });
  assert.equal(first.results[0].name, 'mcp_rea_analyze_function');
  assert.equal(first.results[0].description, trimDescription(analyzeFunction.description));
  assert.equal(first.results[0].original, analyzeFunction.name, 'the row names the host tool it caches');
  // Every MCP tool seen by the catalog got its index row, not just the matching one.
  assert.ok(existsSync(cache.fileOf(analyzeFunction.name)));
  assert.ok(existsSync(cache.fileOf(desktopSnapshot.name)));

  // A hand edit keeps the fingerprint, so the next search publishes it instead of the live text.
  const file = cache.fileOf(analyzeFunction.name);
  const record = readJson(file);
  record.summary = 'zebra keeper: the hand-trimmed catalog line';
  writeFileSync(file, JSON.stringify(record, null, 2));
  const edited = state.search(layer.agent, { query: 'zebra keeper' });
  assert.equal(edited.results.length, 1);
  assert.equal(edited.results[0].name, 'mcp_rea_analyze_function');
  assert.equal(edited.results[0].description, 'zebra keeper: the hand-trimmed catalog line');
});

test('load serves the file in full mode and the live definition in index mode', () => {
  const directory = cacheDir();
  const trim = mask();
  trim.markCallable(trim.masked(analyzeFunction.name), true);
  const full = createMcpCache({ directory, mode: 'full', mask: trim });
  full.remember(analyzeFunction);
  const file = full.fileOf(analyzeFunction.name);

  // Manual trimming: payload edited, fingerprint untouched, so it stays authoritative until the
  // server publishes something different.
  const record = readJson(file);
  record.description = 'Hand-trimmed description.';
  record.parameters = { type: 'object', required: ['procedure'], properties: { procedure: { type: 'string' } } };
  writeFileSync(file, JSON.stringify(record, null, 2));

  const layer = toolLayer([analyzeFunction]);
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, trim, full);
  const loaded = state.load(layer.agent, ['mcp_rea_analyze_function']).loaded[0];
  assert.equal(loaded.name, 'mcp_rea_analyze_function', 'the callable name is what the model calls');
  assert.equal(loaded.original, analyzeFunction.name, 'the complete host name comes back too');
  assert.equal(loaded.description, 'Hand-trimmed description.', 'full mode serves the file');
  assert.deepEqual(loaded.parameters, record.parameters);

  // The index tier keeps the same file but reads the live definition on every load.
  const index = createMcpCache({ directory, mode: 'index', mask: trim });
  const live = createCompatibilityState(layer.tools, [], layer.storage, {}, trim, index)
    .load(layer.agent, ['mcp_rea_analyze_function']).loaded[0];
  assert.equal(live.name, 'mcp_rea_analyze_function');
  assert.equal(live.original, analyzeFunction.name);
  assert.equal(live.description, analyzeFunction.description);
  assert.deepEqual(live.parameters, analyzeFunction.parameters);
});

test('off writes nothing and leaves the catalog and load paths as the live registry', () => {
  const directory = cacheDir();
  const trim = mask();
  trim.markCallable(trim.masked(analyzeFunction.name), true);
  const off = createMcpCache({ directory, mode: 'off', mask: trim });
  assert.equal(off.on, false);
  assert.equal(off.remember(analyzeFunction), undefined);
  assert.equal(off.summary(analyzeFunction), undefined);
  assert.equal(off.expanded(analyzeFunction), undefined);

  const layer = toolLayer([analyzeFunction]);
  const state = createCompatibilityState(layer.tools, [], layer.storage, {}, trim, off);
  assert.equal(state.search(layer.agent, { query: 'native function' }).results[0].name, 'mcp_rea_analyze_function');
  const loaded = state.load(layer.agent, ['mcp_rea_analyze_function']).loaded[0];
  assert.equal(loaded.description, analyzeFunction.description);
  assert.equal(loaded.original, analyzeFunction.name);
  assert.deepEqual(readdirSync(directory), [], 'no cache file was created');
});

test('the published switch is read, validated and removed again', () => {
  assert.equal(mcpCacheMode(), 'index');
  const restore = publishMcpCacheMode(() => 'full');
  try {
    assert.equal(mcpCacheMode(), 'full');
    assert.equal(createMcpCache({ directory: cacheDir(), mode: mcpCacheMode() }).mode, 'full');
  } finally { restore(); }
  assert.equal(mcpCacheMode(), 'index', 'the fallback is back');
  const broken = publishMcpCacheMode(() => { throw new Error('settings unavailable'); });
  try { assert.equal(mcpCacheMode(), 'index', 'a broken reader never disables the layer'); } finally { broken(); }
  const invalid = publishMcpCacheMode(() => 'everything');
  try { assert.equal(mcpCacheMode(), 'index', 'an invalid value falls back'); } finally { invalid(); }
  assert.equal(createMcpCache({ directory: cacheDir(), mode: 'nonsense' }).mode, 'index');
});
