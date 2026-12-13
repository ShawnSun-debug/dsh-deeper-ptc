// Masked MCP tool definitions: a short stable name, one description sentence and a structure-only
// parameter schema, plus the registry and forwarding wrapper that keep the masked name callable.
//
// Why: every registered MCP tool costs its description (often several hundred words) and its complete
// JSON schema in every request, and the host's `mcp__<server>__<tool>` names are long. Deeper PTC
// already owns the two surfaces that decide what a request carries — the tool directory and, in PTC
// mode, the generated SDK section — so the mask only has to make those cheap. Execution is untouched:
// the wrapper calls the original definition with the same arguments and returns its result unchanged.

const MODE_KEY = Symbol.for('dsh-deeper-ptc/mcp-mask');
const MODES = ['off', 'trim', 'hide'];
const HINT = ' 完整说明用工具目录载入 / Load the full description through the tool directory';
const NO_DESCRIPTION = `未提供说明 / No description declared.${HINT}`;
const LIMIT = 140;
// The host publishes `mcp__<serverName>__<rawName>`; the server namespace is 1-32 characters.
const MCP_NAME = /^mcp__(.{1,32}?)__(.+)$/u;

/** Split a host-published MCP tool name, or nothing when it is not one. */
export function parseMcpName(name) {
  const parts = typeof name === 'string' ? MCP_NAME.exec(name) : null;
  return parts === null ? undefined : { server: parts[1], tool: parts[2] };
}

/**
 * The stable masked name of an MCP tool. Idempotent: a name without the host's `mcp__<server>__`
 * shape comes back unchanged, so masking a list twice cannot rewrite a name twice.
 */
export function maskedName(name) {
  const parts = parseMcpName(name);
  if (parts === undefined) return name;
  // `-`, `.` and any run of `_` would rebuild the host's own `__` separator, so every segment boundary
  // ends up as exactly one underscore and a masked name can never be read back as `mcp__<s>__<tool>`
  // (that includes a server called `_x`, which would otherwise restore the reserved prefix).
  const server = parts.server.replaceAll(/[-.]/gu, '_');
  return `mcp_${server}_${parts.tool}`.replaceAll(/_+/gu, '_');
}

/** One description sentence, capped, pointing at the directory for the rest. */
export function trimDescription(text) {
  const flat = String(text ?? '').replaceAll(/\s+/gu, ' ').trim();
  if (flat === '') return NO_DESCRIPTION;
  // The first sentence is what a reader uses to choose a tool; the rest usually restates parameters
  // that the schema below already carries.
  const sentence = flat.search(/[.!?](?=\s|$)|[。！？]/u);
  let first = sentence < 0 ? flat : flat.slice(0, sentence + 1);
  if (first.length > LIMIT) first = `${first.slice(0, LIMIT - 1).trimEnd()}…`;
  // The pointer only tells the truth when something was left out: a one-line description is already
  // complete, and adding 67 characters of advice to it would cost more than it saved.
  if (first === flat) return first;
  return `${first}${HINT}`;
}

/** Copy a JSON schema without any `description`, keeping every structural keyword. */
export function structureSchema(value) {
  if (Array.isArray(value)) return value.map(structureSchema);
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) if (key !== 'description') out[key] = structureSchema(entry);
  return out;
}

/**
 * The switch lives in the profile config, but the row that masks tools is a preset row built from
 * derived settings; the profile-level plugin publishes its reader here, like the root tool state.
 */
export function publishMcpMaskMode(read) {
  const previous = globalThis[MODE_KEY];
  globalThis[MODE_KEY] = read;
  return () => {
    if (globalThis[MODE_KEY] !== read) return;
    if (previous === undefined) delete globalThis[MODE_KEY]; else globalThis[MODE_KEY] = previous;
  };
}

/** The configured mask mode, or the fallback while the profile plugin has not published one. */
export function mcpMaskMode(fallback = 'trim') {
  const read = globalThis[MODE_KEY];
  if (typeof read !== 'function') return fallback;
  try {
    const mode = read();
    return MODES.includes(mode) ? mode : fallback;
  } catch { return fallback; }
}

/**
 * One mask per mounted tool layer: the name map, the originals the directory hands back, and which
 * masked names the host accepted. `off` returns the live definitions untouched so the layer costs
 * nothing when the switch is off.
 */
export function createMcpMask({ mode } = {}) {
  const setting = MODES.includes(mode) ? mode : 'trim';
  const aliases = new Map();    // original name -> masked name
  const owners = new Map();     // masked name -> original name
  const captured = new Map();   // original name -> the definition the host published
  const originals = new Map();  // masked name -> that same definition
  const callable = new Set();   // masked names a wrapper registration succeeded for
  const views = new WeakMap();  // definition -> { alias, definition } for identity-stable views
  const wrappers = new WeakSet(); // the objects wrap() produced: registrations, not tools of their own

  const isMcp = name => parseMcpName(name) !== undefined;

  function aliasOf(name) {
    const known = aliases.get(name);
    if (known !== undefined) return known;
    const base = maskedName(name);
    let alias = base;
    // Two servers may normalise onto one alias (`a-b` and `a_b`); the registry keeps them apart.
    for (let suffix = 2; owners.has(alias) && owners.get(alias) !== name; suffix++) alias = `${base}_${suffix}`;
    aliases.set(name, alias);
    owners.set(alias, name);
    return alias;
  }

  /**
   * The callable wrapper for one MCP definition: same schema shape, cheaper description, and an
   * execute that forwards. Returns undefined for anything that is not an MCP tool.
   */
  function wrap(definition) {
    if (setting === 'off' || !isMcp(definition?.name)) return undefined;
    const name = aliasOf(definition.name);
    captured.set(definition.name, definition);
    originals.set(name, definition);
    // The masked name is the same tool, so every declaration except the two this module rewrites is
    // carried over: `deepPtc` (and `guidance`) is how the policy layer attributes the tool to the
    // provider that declared it, and a wrapper without it would look like an unowned tool of its own.
    const wrapped = { ...definition, name,
      description: trimDescription(definition.description),
      parameters: structureSchema(definition.parameters),
      // Forwarding is the whole contract of a masked name: the same arguments reach the original tool
      // under the same execution, and its result is returned unmodified.
      execute: (args, exec) => definition.execute(args, exec) };
    wrappers.add(wrapped);
    return wrapped;
  }

  /**
   * The view every catalog and SDK read uses. A masked name appears only once a wrapper for it is
   * registered: an alias the host cannot dispatch would be worse than the long name.
   */
  function view(definitions) {
    if (setting === 'off') return definitions;
    // A host that lists this layer's own registrations beside the MCP definitions publishes the same
    // tool twice: the wrapper exists so the masked name dispatches, not so the table gains a row. It is
    // dropped only when the definition it forwards to is in the same list, so a host that lists
    // registrations alone still shows the tool.
    const listed = new Set(definitions.map(definition => definition?.name));
    const visible = definitions.some(definition => wrappers.has(definition))
      ? definitions.filter(definition => !wrappers.has(definition) || !listed.has(originals.get(definition.name)?.name))
      : definitions;
    return visible.map(definition => {
      if (!isMcp(definition?.name)) return definition;
      const alias = callable.has(aliasOf(definition.name));
      const cached = views.get(definition);
      if (cached !== undefined && cached.alias === alias) return cached.definition;
      const definitionView = alias ? wrap(definition)
        : { ...definition, description: trimDescription(definition.description), parameters: structureSchema(definition.parameters) };
      // The directory still has to be able to hand back the untouched definition after a listing.
      captured.set(definition.name, definition);
      views.set(definition, { alias, definition: definitionView });
      return definitionView;
    });
  }

  return {
    mode: setting,
    on: setting !== 'off',
    isMcp,
    /** The masked name of one MCP tool, or the name itself when it is not one. */
    masked: name => setting === 'off' ? name : aliasOf(name),
    isCallable: name => callable.has(name),
    markCallable(name, value = true) { if (value) callable.add(name); else callable.delete(name); },
    wrap,
    view,
    /**
     * Whether the mode withholds this tool from the tool table until the directory loads it. Only a
     * layer that renders that table can hide anything: in native mode the host lists what it holds.
     */
    hidden(name) {
      if (setting !== 'hide') return false;
      return owners.has(name) || isMcp(name);
    },
    /** The untouched definition behind a listed or masked name, for a full directory load. */
    full(name) {
      if (setting === 'off') return undefined;
      return originals.get(name) ?? captured.get(name);
    },
  };
}
