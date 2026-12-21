// Pre-conversation environment baseline probe and system-prompt injector.
//
// Collects non-secret runtime facts (OS/Node, CPU/RAM tier, GitHub/npm login
// presence and public account name) and renders a configurable markdown section
// right before deeper-ptc:execution-environment. Raw tokens are never read,
// stored, logged, or injected.

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import nodeOs from 'node:os';
import { join } from 'node:path';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';

export const ENV_CONTEXT_SECTION = 'deeper-ptc:env-context';
export const ENV_CONTEXT_ORDER = promptOrder(ENV_CONTEXT_SECTION);
export const ENV_CONTEXT_PREFIX = '/deeper-ptc/env-context';

export const DEFAULT_ENV_CONTEXT_CONFIG = Object.freeze({
  enabled: true,
  system: true,
  systemCustom: '',
  hardware: true,
  hardwareCustom: '',
  github: true,
  githubCustom: '',
  npm: true,
  npmCustom: '',
  custom: '',
});

const MAX_CUSTOM_CHARS = 2000;
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_CACHE_TTL_MS = 60_000;

const NPMRC_AUTH_RE = /^[^#;\r\n]*:_auth(?:Token)?\s*=\s*\S+/mu;
const GH_STATUS_ACCOUNT_RE = /Logged in to github\.com account\s+([A-Za-z0-9._-]+)/iu;
const GH_STATUS_AS_RE = /Logged in to github\.com as\s+([A-Za-z0-9._-]+)/iu;
const GH_ACCOUNT_RE = /^[A-Za-z0-9._-]{1,64}$/u;
const NPM_ACCOUNT_RE = /^[a-z0-9._~-]{1,214}$/iu;
const TOKEN_PREFIX_RE = /^(?:gh[pousr]_|github_pat_|npm_)/iu;

const OS_LABELS = Object.freeze({
  win32: 'windows',
  darwin: 'macos',
  linux: 'linux',
});

const defaultReadFile = (filePath) => readFileSync(filePath, 'utf8');

function execFileResult(exec, file, args, options) {
  return new Promise((resolve, reject) => {
    exec(file, args, options, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

export function defaultExec(file, args, options = {}, { platform = process.platform, exec = execFile } = {}) {
  const merged = { windowsHide: true, ...options };
  const name = String(file ?? '');
  const lower = name.toLowerCase();
  const batch = lower === 'npm' || lower.endsWith('.cmd') || lower.endsWith('.bat');
  if (platform === 'win32' && batch) {
    const rest = Array.isArray(args) ? args : [];
    return execFileResult(exec, process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', name, ...rest], merged);
  }
  return execFileResult(exec, file, args, merged);
}

function safeCall(fn, fallback) {
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

function nonEmpty(value) {
  return typeof value === 'string' ? value.trim().length > 0 : Boolean(value && String(value).trim());
}

function unwrapValue(raw) {
  if (raw !== null && typeof raw === 'object' && typeof raw.get === 'function') {
    return raw.get();
  }
  if (typeof raw === 'function') return raw();
  return raw;
}

function readBoolField(config, volatileKey, plainKey, fallback) {
  if (!config || typeof config !== 'object') return fallback;
  try {
    const raw = Object.hasOwn(config, volatileKey) && config[volatileKey] !== undefined
      ? config[volatileKey]
      : (Object.hasOwn(config, plainKey) ? config[plainKey] : undefined);
    if (raw === undefined) return fallback;
    const value = unwrapValue(raw);
    return typeof value === 'boolean' ? value : fallback;
  } catch {
    return fallback;
  }
}

function readStringField(config, volatileKey, plainKey, fallback) {
  if (!config || typeof config !== 'object') return fallback;
  try {
    const raw = Object.hasOwn(config, volatileKey) && config[volatileKey] !== undefined
      ? config[volatileKey]
      : (Object.hasOwn(config, plainKey) ? config[plainKey] : undefined);
    if (raw === undefined) return fallback;
    const value = unwrapValue(raw);
    return typeof value === 'string' ? value.trim().slice(0, MAX_CUSTOM_CHARS) : fallback;
  } catch {
    return fallback;
  }
}

export function readEnvContextConfig(config) {
  const d = DEFAULT_ENV_CONTEXT_CONFIG;
  return {
    enabled: readBoolField(config, 'envContextEnabled', 'enabled', d.enabled),
    system: readBoolField(config, 'envContextSystem', 'system', d.system),
    systemCustom: readStringField(config, 'envContextSystemCustom', 'systemCustom', d.systemCustom),
    hardware: readBoolField(config, 'envContextHardware', 'hardware', d.hardware),
    hardwareCustom: readStringField(config, 'envContextHardwareCustom', 'hardwareCustom', d.hardwareCustom),
    github: readBoolField(config, 'envContextGithub', 'github', d.github),
    githubCustom: readStringField(config, 'envContextGithubCustom', 'githubCustom', d.githubCustom),
    npm: readBoolField(config, 'envContextNpm', 'npm', d.npm),
    npmCustom: readStringField(config, 'envContextNpmCustom', 'npmCustom', d.npmCustom),
    custom: readStringField(config, 'envContextCustom', 'custom', d.custom),
  };
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function formatAuthSummary(hasToken, account) {
  const tokenLabel = hasToken ? 'yes' : 'no';
  const accountLabel = account || (hasToken ? '(unknown)' : '(not logged in)');
  return `token: ${tokenLabel}, account: ${accountLabel}`;
}

function hasGithubEnvToken(env) {
  return nonEmpty(env?.GH_TOKEN) || nonEmpty(env?.GITHUB_TOKEN);
}

function sanitizeAccount(raw, pattern) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || !pattern.test(trimmed)) return '';
  if (TOKEN_PREFIX_RE.test(trimmed)) return '';
  return trimmed;
}

export function detectSystemInfo({ os = nodeOs, versions = process.versions } = {}) {
  const platform = String(safeCall(() => os.platform(), '') ?? '');
  const arch = String(safeCall(() => os.arch(), '') ?? '');
  const release = String(safeCall(() => os.release(), '') ?? '');
  const hostname = String(safeCall(() => os.hostname(), '') ?? '');
  const rawNode = versions?.node ? String(versions.node).trim() : '';
  const node = rawNode ? (rawNode.startsWith('v') ? rawNode : `v${rawNode}`) : '';
  const friendlyOs = OS_LABELS[platform] ?? platform;
  const osLabel = [friendlyOs, arch].filter(Boolean).join(' ') || 'unknown';
  const withRelease = release ? `${osLabel} (${release})` : osLabel;
  const summary = node ? `${withRelease}, Node ${node}` : withRelease;
  return { platform, arch, release, hostname, node, summary };
}

export function detectHardwareInfo({ os = nodeOs } = {}) {
  const cpus = safeCall(() => os.cpus(), []);
  const list = Array.isArray(cpus) ? cpus : [];
  const cores = list.length;
  const cpuModel = typeof list[0]?.model === 'string' ? list[0].model.trim() : '';
  const rawSpeed = Number(list[0]?.speed);
  const speedMhz = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.round(rawSpeed) : 0;

  const totalBytes = Number(safeCall(() => os.totalmem(), 0));
  const freeBytes = Number(safeCall(() => os.freemem(), 0));
  const GiB = 1024 ** 3;
  const totalMemGb = Number.isFinite(totalBytes) && totalBytes > 0 ? round1(totalBytes / GiB) : 0;
  const freeMemGb = totalMemGb > 0 && Number.isFinite(freeBytes) && freeBytes >= 0 ? round1(freeBytes / GiB) : 0;

  let tier = 'unknown';
  if (cores > 0 || totalMemGb > 0) {
    if (cores >= 16 && totalMemGb >= 32) tier = 'high';
    else if (cores >= 8 && totalMemGb >= 16) tier = 'medium';
    else tier = 'standard';
  }

  const parts = [];
  if (cpuModel) parts.push(cpuModel);
  if (cores > 0) {
    const unit = cores === 1 ? 'core' : 'cores';
    parts.push(speedMhz > 0 ? `${cores} ${unit} @ ${speedMhz} MHz` : `${cores} ${unit}`);
  }
  if (totalMemGb > 0) {
    parts.push(`${totalMemGb.toFixed(1)} GB RAM`);
  }
  const summary = [...parts, `tier: ${tier}`].join(', ');
  const displayParts = [...parts];
  if (totalMemGb > 0) displayParts[displayParts.length - 1] = `${totalMemGb.toFixed(1)} GB RAM (${freeMemGb.toFixed(1)} GB free)`;
  const displaySummary = [...displayParts, `tier: ${tier}`].join(', ');

  return {
    cpuModel,
    cores,
    speedMhz,
    totalMemGb,
    freeMemGb,
    tier,
    summary,
    displaySummary,
  };
}

/** Check whether npm auth credentials appear configured without reading or returning their value. */
export function hasNpmToken({ env = process.env, readFile = defaultReadFile, homedir = safeCall(() => nodeOs.homedir(), '') } = {}) {
  if (nonEmpty(env?.NPM_TOKEN) || nonEmpty(env?.NPM_AUTH_TOKEN)) return true;
  const customRc = typeof env?.NPM_CONFIG_USERCONFIG === 'string' ? env.NPM_CONFIG_USERCONFIG.trim() : '';
  const rcPath = customRc || (homedir ? join(homedir, '.npmrc') : '');
  if (!rcPath) return false;
  try {
    const content = readFile(rcPath, 'utf8');
    return typeof content === 'string' && NPMRC_AUTH_RE.test(content);
  } catch {
    return false;
  }
}

function combinedOutput(value) {
  if (typeof value === 'string') return value;
  const stdout = value?.stdout ? String(value.stdout) : '';
  const stderr = value?.stderr ? String(value.stderr) : '';
  return `${stdout}\n${stderr}`;
}

export async function detectGithubAuth({ env = process.env, exec = defaultExec, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const hasEnvToken = hasGithubEnvToken(env);
  let account = '';
  let loggedIn = false;

  try {
    const result = await exec('gh', ['api', 'user', '--jq', '.login'], { timeout: timeoutMs });
    const text = typeof result === 'string' ? result : String(result?.stdout ?? '');
    const candidate = sanitizeAccount(text, GH_ACCOUNT_RE);
    if (candidate) {
      account = candidate;
      loggedIn = true;
    }
  } catch {
    // Fall back to `gh auth status`.
  }

  if (!loggedIn) {
    let text = '';
    try {
      const result = await exec('gh', ['auth', 'status'], { timeout: timeoutMs });
      text = combinedOutput(result);
    } catch (error) {
      text = combinedOutput(error);
    }
    const match = GH_STATUS_ACCOUNT_RE.exec(text) ?? GH_STATUS_AS_RE.exec(text);
    const candidate = match ? sanitizeAccount(match[1], GH_ACCOUNT_RE) : '';
    if (candidate) {
      account = candidate;
      loggedIn = true;
    }
  }

  const hasToken = hasEnvToken || loggedIn;
  const source = hasEnvToken ? 'env' : (loggedIn ? 'gh' : 'none');
  return {
    hasToken,
    loggedIn,
    account,
    source,
    summary: formatAuthSummary(hasToken, account),
  };
}

export async function detectNpmAuth({
  env = process.env,
  exec = defaultExec,
  readFile = defaultReadFile,
  homedir = safeCall(() => nodeOs.homedir(), ''),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  probeUnauthenticated = false,
} = {}) {
  const hasToken = hasNpmToken({ env, readFile, homedir });
  let account = '';
  let loggedIn = false;

  if (hasToken || probeUnauthenticated) {
    try {
      const result = await exec('npm', ['whoami'], { timeout: timeoutMs });
      const text = typeof result === 'string' ? result : String(result?.stdout ?? '');
      const candidate = sanitizeAccount(text, NPM_ACCOUNT_RE);
      if (candidate) {
        account = candidate;
        loggedIn = true;
      }
    } catch {
      // Unauthenticated or npm unavailable; never leak raw error output.
    }
  }

  return {
    hasToken,
    loggedIn,
    account,
    summary: formatAuthSummary(hasToken, account),
  };
}

export function createEnvContextProbe({
  os = nodeOs,
  versions = process.versions,
  env = process.env,
  exec = defaultExec,
  readFile = defaultReadFile,
  homedir,
  now = Date.now,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  settleMs = timeoutMs * 2 + 1000,
} = {}) {
  const resolveHomedir = () => (homedir !== undefined ? homedir : safeCall(() => os.homedir(), ''));
  const hasGhEnv = hasGithubEnvToken(env);
  const hasNpm = hasNpmToken({ env, readFile, homedir: resolveHomedir() });

  let snapshot = {
    system: detectSystemInfo({ os, versions }),
    hardware: detectHardwareInfo({ os }),
    github: {
      hasToken: hasGhEnv,
      loggedIn: false,
      account: '',
      source: hasGhEnv ? 'env' : 'none',
      summary: formatAuthSummary(hasGhEnv, ''),
    },
    npm: {
      hasToken: hasNpm,
      loggedIn: false,
      account: '',
      summary: formatAuthSummary(hasNpm, ''),
    },
    checkedAt: 0,
    probing: false,
  };

  let inFlight = null;
  let generation = 0;

  function get() {
    return snapshot;
  }

  function refresh({ force = false } = {}) {
    if (inFlight !== null) return inFlight;
    if (!force && snapshot.checkedAt > 0 && now() - snapshot.checkedAt < cacheTtlMs) {
      return Promise.resolve(snapshot);
    }
    const mine = ++generation;
    snapshot = { ...snapshot, probing: true };
    const work = (async () => {
      let next;
      try {
        const [github, npm] = await Promise.all([
          detectGithubAuth({ env, exec, timeoutMs }),
          detectNpmAuth({ env, exec, readFile, homedir: resolveHomedir(), timeoutMs }),
        ]);
        next = {
          system: detectSystemInfo({ os, versions }),
          hardware: detectHardwareInfo({ os }),
          github,
          npm,
          checkedAt: now(),
          probing: false,
        };
      } catch {
        next = { ...snapshot, probing: false };
      }
      // A probe that finished after its deadline was superseded: keep the current snapshot.
      if (mine !== generation) return snapshot;
      snapshot = next;
      return snapshot;
    })();
    // A child process that outlives its timeout (a batch wrapper's grandchild can keep the pipes
    // open) must not hold the probe forever: settle on the last snapshot and free the slot so a
    // later refresh can try again.
    let timer;
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => {
        if (mine === generation) snapshot = { ...snapshot, probing: false };
        resolve(snapshot);
      }, Math.max(1, settleMs));
    });
    const raced = Promise.race([work, deadline]).finally(() => {
      clearTimeout(timer);
      if (inFlight === raced) inFlight = null;
    });
    inFlight = raced;
    return raced;
  }

  return { get, refresh };
}

export function formatEnvContext(snapshot, rawConfig = DEFAULT_ENV_CONTEXT_CONFIG) {
  const cfg = readEnvContextConfig(rawConfig);
  if (!cfg.enabled) return '';

  const lines = [];
  if (cfg.system) {
    const value = cfg.systemCustom || snapshot?.system?.summary || '';
    if (value) lines.push(`- 系统：${value}`);
  }
  if (cfg.hardware) {
    const value = cfg.hardwareCustom || snapshot?.hardware?.summary || '';
    if (value) lines.push(`- 硬件：${value}`);
  }
  if (cfg.github) {
    const value = cfg.githubCustom || snapshot?.github?.summary || '';
    if (value) lines.push(`- GitHub：${value}`);
  }
  if (cfg.npm) {
    const value = cfg.npmCustom || snapshot?.npm?.summary || '';
    if (value) lines.push(`- npm：${value}`);
  }
  if (cfg.custom) {
    if (cfg.custom.includes('\n')) {
      const indented = cfg.custom.split(/\r?\n/u).map(line => `  ${line}`).join('\n');
      lines.push(`- 自定义：\n${indented}`);
    } else {
      lines.push(`- 自定义：${cfg.custom}`);
    }
  }

  if (lines.length === 0) return '';
  return ['## 运行环境基准（对话前注入）', ...lines].join('\n');
}

function sessionIdOf(session) {
  const id = session?.id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

export function installEnvContext(ctx, { config, probe = createEnvContextProbe(), applies, maxFrozenSessions = 512 } = {}) {
  try {
    void Promise.resolve(probe.refresh()).catch(() => {});
  } catch {
    // Non-blocking initial probe; baseline snapshot remains available.
  }

  if (typeof ctx?.systemPrompt?.section !== 'function') return () => {};
  const matches = typeof applies === 'function' ? applies : session => isDeepPtcSession(ctx, session);
  const frozen = new Map();
  const limit = Number.isFinite(maxFrozenSessions) ? Math.max(0, Math.floor(maxFrozenSessions)) : 512;
  const stopEvents = typeof ctx.on === 'function'
    ? ctx.on('session/event', (session, event) => {
        if (event?.type !== 'compaction/end' || event.data?.error !== undefined) return;
        const id = sessionIdOf(session);
        if (id !== undefined) frozen.delete(id);
      })
    : undefined;

  const stopSection = ctx.systemPrompt.section({
    name: ENV_CONTEXT_SECTION,
    order: ENV_CONTEXT_ORDER,
    interpolate: false,
    text: ({ agent } = {}) => {
      try {
        const session = agent?.session;
        if (!matches(session)) return '';
        const id = sessionIdOf(session);
        if (id === undefined || limit === 0) return formatEnvContext(probe.get(), config);
        if (frozen.has(id)) return frozen.get(id);
        const text = formatEnvContext(probe.get(), config);
        frozen.set(id, text);
        while (frozen.size > limit) frozen.delete(frozen.keys().next().value);
        return text;
      } catch {
        return '';
      }
    },
  });

  return () => {
    if (typeof stopSection === 'function') stopSection();
    if (typeof stopEvents === 'function') stopEvents();
    frozen.clear();
  };
}
