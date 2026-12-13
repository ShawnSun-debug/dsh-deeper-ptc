// The definition cache for MCP tools: one small JSON file per tool under the plugin's storage.
//
// Why: masking makes an MCP tool cheap to *list*, but its complete description and schema are still
// only in the host's registry, so a directory load rescans that registry and nothing survives a
// restart. The files here are keyed by the host name the server publishes and live in
// `<dshHome>/storages/deeper-ptc-mcp/mcp/<server>/<tool>.json`, the same storage convention as the
// skill store, never in the plugin folder (a linked plugin may be read-only, and package files are
// not user state).
//
// The cache is a cache, never a source of truth: every read is checked against the definition the
// registry holds right now, and a mismatch is rewritten from that definition before anything is
// served. A failed read or write only warns and hands the caller the live definition.

import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { dshHome } from '../project/project-store.mjs';
import { atomicWrite } from '../core/files.mjs';
import { maskedName, parseMcpName, trimDescription } from './mcp-mask.mjs';

export const MCP_CACHE_DIRNAME = 'deeper-ptc-mcp';
export const CACHE_MODES = ['off', 'index', 'full'];
const MODE_KEY = Symbol.for('dsh-deeper-ptc/mcp-cache');
const HASH = /^[0-9a-f]{64}$/u;
// Windows refuses these as file names, and a tool called `con` is not worth a crash.
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;
// A name long enough to hit MAX_PATH on an ordinary DSH home is truncated; the digest keeps it unique.
const SEGMENT = 72;

/**
 * The switch lives in the profile config, but the row that caches tools is a preset row built from
 * derived settings; the profile-level plugin publishes its reader here, like the mask switch.
 */
export function publishMcpCacheMode(read) {
  const previous = globalThis[MODE_KEY];
  globalThis[MODE_KEY] = read;
  return () => {
    if (globalThis[MODE_KEY] !== read) return;
    if (previous === undefined) delete globalThis[MODE_KEY]; else globalThis[MODE_KEY] = previous;
  };
}

/** The configured cache mode, or the fallback while the profile plugin has not published one. */
export function mcpCacheMode(fallback = 'index') {
  const read = globalThis[MODE_KEY];
  if (typeof read !== 'function') return fallback;
  try {
    const mode = read();
    return CACHE_MODES.includes(mode) ? mode : fallback;
  } catch { return fallback; }
}

// JSON has no key order contract, and a server may re-sync the same schema with its keys reordered.
// Sorting every object key keeps the fingerprint about the definition, not about serialisation order.
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = stable(value[key]);
  return out;
}

/**
 * The fingerprint of one published definition. It covers the description as well as the schema: both
 * are written from the same snapshot, and a cached summary that outlived the words it summarises
 * would be exactly the stale text this cache must never serve.
 */
export function schemaHash(definition) {
  const payload = JSON.stringify([String(definition?.description ?? ''), stable(definition?.parameters ?? null)]);
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * One path segment, safe on every platform and readable when the server/tool names are ordinary.
 * Anything replaced or truncated gets a digest suffix, so two odd names can never fight over one file.
 */
function segment(value) {
  const raw = String(value);
  const flat = raw.replace(/[^A-Za-z0-9._-]+/gu, '_').slice(0, SEGMENT);
  const safe = flat === '' || flat === '.' || flat === '..' || RESERVED.test(flat) ? `_${flat}` : flat;
  return safe === raw ? safe : `${safe}-${createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
}

/** The file a tool's record belongs in, or undefined when the name is not an MCP tool name. */
export function cacheFile(directory, name) {
  const parts = parseMcpName(name);
  if (parts === undefined) return undefined;
  const root = resolve(directory);
  const file = resolve(root, 'mcp', segment(parts.server), `${segment(parts.tool)}.json`);
  // Host tool names are external input; the sanitiser already removes separators, and this guard keeps
  // a future change to it from turning a name into a path outside the storage folder.
  return file === root || !file.startsWith(root + sep) ? undefined : file;
}

function parseRecord(text) {
  let value;
  try { value = JSON.parse(text); } catch { return undefined; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (typeof value.name !== 'string' || parseMcpName(value.name) === undefined) return undefined;
  if (typeof value.masked !== 'string' || value.masked === '') return undefined;
  if (typeof value.summary !== 'string' || typeof value.schemaHash !== 'string' || !HASH.test(value.schemaHash)) return undefined;
  const record = {
    name: value.name, masked: value.masked,
    server: typeof value.server === 'string' ? value.server : '', tool: typeof value.tool === 'string' ? value.tool : '',
    summary: value.summary,
  };
  if (typeof value.description === 'string') record.description = value.description;
  // `parameters: null` is a tool that declares no schema; keeping it distinguishes a full record from
  // an index row, so a full-mode load does not rewrite the same file on every call.
  if ('parameters' in value) {
    if (value.parameters !== null && (typeof value.parameters !== 'object' || Array.isArray(value.parameters))) return undefined;
    record.parameters = value.parameters;
  }
  record.schemaHash = value.schemaHash;
  record.writtenAt = typeof value.writtenAt === 'string' ? value.writtenAt : '';
  return record;
}

/**
 * The store. `directory` is overridable for tests; `mask` supplies the registered alias a record
 * reports, so a record names the name the model will actually call.
 */
export function createMcpCache({ directory = join(dshHome(), 'storages', MCP_CACHE_DIRNAME), mode = mcpCacheMode(), mask, logger } = {}) {
  const setting = CACHE_MODES.includes(mode) ? mode : 'index';
  const warned = new Set(); // one warning per file: a broken folder must not flood the log on every listing
  // A catalog search asks for every visible summary, so a file that has not changed must not be parsed
  // again: one stat per file, and the parsed row while its stamp holds. A hand edit changes the stamp,
  // which is what keeps a manually trimmed summary visible to the next search. Bounded so a long
  // session cannot grow the map without limit.
  const parsed = new Map(); // file -> { stamp, record }
  const PARSED_LIMIT = 512;
  // Host definitions are stable objects until a server re-syncs, which is the same assumption the
  // mask's view cache makes; fingerprinting a large schema on every catalog search would not be.
  const hashes = new WeakMap();
  const hashOf = definition => {
    let hash = hashes.get(definition);
    if (hash === undefined) { hash = schemaHash(definition); hashes.set(definition, hash); }
    return hash;
  };

  function warn(file, error) {
    if (warned.has(file)) return;
    warned.add(file);
    logger?.warn?.('Deeper PTC: cannot cache the MCP definition at %s (%s); serving the live definition', file, error?.message);
  }

  function read(file) {
    let stamp;
    try {
      const stats = statSync(file);
      stamp = `${stats.mtimeMs}:${stats.size}`;
    } catch (error) {
      parsed.delete(file);
      if (error?.code !== 'ENOENT') warn(file, error);
      return undefined;
    }
    const memo = parsed.get(file);
    if (memo !== undefined && memo.stamp === stamp) return memo.record;
    let text;
    try { text = readFileSync(file, 'utf8'); }
    catch (error) {
      parsed.delete(file);
      if (error?.code !== 'ENOENT') warn(file, error);
      return undefined;
    }
    const record = parseRecord(text);
    // Atomic writes mean a torn file should not exist; a hand-broken one is replaced by the next write.
    if (record === undefined) {
      parsed.delete(file);
      warn(file, new Error('the cached file is not an MCP tool definition'));
      return record;
    }
    parsed.delete(file); // re-insert last: the bound below evicts the oldest file first
    parsed.set(file, { stamp, record });
    if (parsed.size > PARSED_LIMIT) parsed.delete(parsed.keys().next().value);
    return record;
  }

  const complete = record => setting !== 'full' || (typeof record.description === 'string' && 'parameters' in record);

  function build(definition, parts, live) {
    const record = {
      name: definition.name,
      masked: typeof mask?.masked === 'function' ? mask.masked(definition.name) : maskedName(definition.name),
      server: parts.server,
      tool: parts.tool,
      summary: trimDescription(definition.description),
    };
    if (setting === 'full') {
      record.description = typeof definition.description === 'string' ? definition.description : '';
      // A tool that declares no schema is a complete record too: writing `null` rather than omitting
      // the key is what lets a later remember recognise the file instead of rewriting it every time.
      record.parameters = definition.parameters ?? null;
    }
    record.schemaHash = live;
    record.writtenAt = new Date().toISOString();
    return record;
  }

  /**
   * Read the record when it still describes the live definition, otherwise rewrite it from that
   * definition and return the new record. Nothing stale is ever returned.
   */
  function remember(definition) {
    if (setting === 'off') return undefined;
    const parts = parseMcpName(definition?.name);
    if (parts === undefined) return undefined;
    const file = cacheFile(directory, definition.name);
    if (file === undefined) return undefined;
    const live = hashOf(definition);
    const known = read(file);
    if (known !== undefined && known.name === definition.name && known.schemaHash === live && complete(known)) return known;
    const record = build(definition, parts, live);
    try { atomicWrite(file, `${JSON.stringify(record, null, 2)}\n`); }
    catch (error) { warn(file, error); return undefined; }
    parsed.delete(file); // the file just changed: the next read stamps it again
    return record;
  }

  return {
    mode: setting,
    on: setting !== 'off',
    directory,
    fileOf: name => cacheFile(directory, name),
    schemaHash,
    remember,
    /** The cheap search row, read from the index; undefined hands the caller the live text. */
    summary(definition) {
      const record = remember(definition);
      return record === undefined ? undefined : record.summary;
    },
    /**
     * The complete payload for a directory load in `full` mode. In `index` mode (and whenever the
     * file cannot be trusted or written) the caller reads the live definition instead.
     */
    expanded(definition) {
      if (setting !== 'full') return undefined;
      const record = remember(definition);
      if (record === undefined || typeof record.description !== 'string' || !('parameters' in record)) return undefined;
      // A hand-edited payload with an unchanged fingerprint is served on purpose (manual trimming)
      // until the server publishes a different definition; the fingerprint tracks the server, not the file.
      // A null schema is still a complete record, but the visible schema keeps the shape it had when
      // the tool declared no `parameters` key at all.
      return { description: record.description, parameters: record.parameters ?? undefined };
    },
  };
}
