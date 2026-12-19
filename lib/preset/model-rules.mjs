// Rules for the Deeper PTC preset: allowed environments, shell rows, identity and row layout.
import { PRESET_SNAPSHOT as snapshot } from './model-snapshot.mjs';

export const ENVIRONMENTS = ['auto', 'fl-bash', 'wsl', 'powershell', 'zsh', 'bash'];

export function supportsFlBash(platform = process.platform, arch = process.arch) {
  return platform === 'win32' && arch === 'x64';
}

export function availableEnvironments(platform, arch = process.arch) {
  if (platform !== 'win32') return ['auto', 'zsh', 'bash'];
  return supportsFlBash(platform, arch) ? ['auto', 'fl-bash', 'wsl', 'powershell', 'bash'] : ['auto', 'wsl', 'powershell', 'bash'];
}

export function resolveEnvironment(environment = 'auto', platform = process.platform, arch = process.arch) {
  if (!availableEnvironments(platform, arch).includes(environment)) {
    throw new Error(`Execution environment ${JSON.stringify(environment)} is unavailable on ${platform}-${arch}`);
  }
  if (environment !== 'auto') return environment;
  return supportsFlBash(platform, arch) ? 'fl-bash' : platform === 'win32' ? 'powershell' : platform === 'darwin' ? 'zsh' : 'bash';
}

export function normalizeDistribution(value = '') {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('WSL distribution must be a name without control characters');
  }
  const distribution = value.trim();
  if (distribution.startsWith('-')) throw new Error('WSL distribution must not start with a dash');
  return distribution;
}

export function shellArgv(environment, spec, distribution = '', platform = process.platform, executable = '') {
  if (environment === 'wsl') {
    if (platform !== 'win32') throw new Error('WSL requires a Windows host');
    const distro = normalizeDistribution(distribution);
    return ['wsl.exe', ...(distro ? ['--distribution', distro] : []),
      '--cd', spec.workdir, '--exec', 'bash', '-lc', spec.command];
  }
  const binary = typeof executable === 'string' ? executable : '';
  if (environment === 'zsh') return [binary || (platform === 'darwin' ? '/bin/zsh' : 'zsh'), '-lc', spec.command];
  if (environment === 'bash' && binary) return [binary, '-c', spec.command];
  throw new Error(`No mapped executor for ${environment}`);
}

export function assertExecutionPolicy(environment, policy, platform = process.platform) {
  if (environment === 'wsl' && policy?.mode !== 'danger-full-access') {
    throw new Error('WSL execution is not supported under a confined Windows sandbox. Select PowerShell for confined work, or use the host\'s existing approval flow for this exact command. No command was executed.');
  }
  if (environment === 'bash' && platform === 'win32' && policy?.mode !== 'danger-full-access') {
    throw new Error('Native Bash is unavailable under a confined Windows sandbox. Select PowerShell for confined work. No command was executed.');
  }
}

const HIDDEN_TOOL_NOTE = 'The built-in shell tool for this environment is disabled by configuration. Use an available replacement for this shell and follow its live tool contract.';

export function environmentText(environment, distribution = '', note = '', platform = process.platform, hidden = false) {
  const descriptions = {
    'fl-bash': 'Execution environment: fl_bash, the bundled Windows x64 Bash-compatible shell. Use the fl_bash tool with Bash/POSIX command source and Windows host paths for the tool workdir. The configured sandbox and approval policy still apply.',
    wsl: `Execution environment: WSL Bash${distribution ? ` (${distribution})` : ' (Windows default distribution)'}. The bash tool runs POSIX source via wsl.exe and bash -lc. File tools and the tool workdir use Windows host paths; Linux paths belong inside command source. WSL is available only in danger-full-access; a confined call fails without execution. Never silently fall back to PowerShell or another distribution. Do the work with Linux tools inside WSL by default; call powershell.exe or cmd.exe through interop only for steps that genuinely need Windows (GUI, registry, Windows-only programs), and say so when you do.`,
    powershell: 'Execution environment: native Windows PowerShell. Use the pwsh tool and PowerShell syntax, native Windows paths and $env:NAME. This selection takes precedence over older workspace guidance that assumed WSL. The configured sandbox and approval policy still apply.',
    zsh: 'Execution environment: native Zsh. Use the zsh tool with Zsh/POSIX command source. On macOS the executor is /bin/zsh -lc; elsewhere zsh must be installed. File tools and workdir use native host paths. The configured sandbox and approval policy still apply.',
    bash: platform === 'win32'
      ? 'Execution environment: native Windows Bash. Use the bash tool with Bash/POSIX command source and Windows host paths for the tool workdir. Confined calls fail without execution. Select PowerShell for confined work.'
      : 'Execution environment: native Bash. Use the bash tool with Bash/POSIX command source and native host paths. The configured sandbox and approval policy still apply.',
  };
  if (!descriptions[environment]) throw new Error(`Unknown environment ${environment}`);
  return [descriptions[environment], typeof note === 'string' ? note : '', hidden ? HIDDEN_TOOL_NOTE : ''].filter(Boolean).join('\n');
}

export const DEFAULT_FOREGROUND_SECONDS = 30;
export const QUESTION_SECONDS = 120;

export function normalizeForegroundSeconds(value = DEFAULT_FOREGROUND_SECONDS) {
  if (!Number.isInteger(value) || value < 5 || value > 600) throw new Error('Foreground wait must be a whole number of seconds from 5 to 600');
  return value;
}

/**
 * Lookup hints for the official rows Deeper PTC replaces with its execution group. Hints only find
 * rows; the modules Deeper PTC loads are always the ones the official rows (or the base declaration)
 * name, so a renamed or replaced official module is followed rather than hard-coded.
 */
export const SHELL_TOOLS = {
  bash: { ids: ['tool-bash'], names: ['@deepseek-ai/dsh-tool-bash'] },
  pwsh: { ids: ['tool-pwsh'], names: ['@deepseek-ai/dsh-tool-pwsh'] },
};
const SHELL_EXECUTOR_NAMES = [
  '@deepseek-ai/dsh-bash-local',
  '@deepseek-ai/dsh-bash-sandbox',
  '@deepseek-ai/dsh-pwsh-local',
  '@deepseek-ai/dsh-pwsh-sandbox',
];
export const SHELL_ROWS = {
  ids: [...SHELL_TOOLS.bash.ids, ...SHELL_TOOLS.pwsh.ids],
  names: [...SHELL_TOOLS.bash.names, ...SHELL_TOOLS.pwsh.names, ...SHELL_EXECUTOR_NAMES],
};

/** Lookup hints for the official rows Deeper PTC keeps but wraps, keyed by row id. */
export const WRAPPED_ROWS = {
  'tool-jobs': '@deepseek-ai/dsh-tool-jobs',
  'tool-ask-user': '@deepseek-ai/dsh-tool-ask-user',
};

export const PERSONA_ROW = { ids: ['persona'], names: ['@deepseek-ai/dsh-persona'] };
export const WRAP_TARGETS = [
  {
    key: 'tool-jobs',
    replacement: 'dsh-deeper-ptc/jobs-tool',
    options: milliseconds => ({ waitTimeoutMs: milliseconds, maxWaitTimeoutMs: milliseconds }),
  },
  {
    key: 'tool-ask-user',
    replacement: 'dsh-deeper-ptc/ask-user',
    options: () => ({ mode: 'timed', timeout: QUESTION_SECONDS }),
  },
];

/**
 * Identity Deeper PTC publishes, independent of the official preset.
 *
 * The host shows a third-party preset's name and description as published, in every language,
 * so both are language-neutral: the brand name and a status line. The client localizes them
 * where it owns the presentation (see `presetStatus` in lib/client.js, which reads this format).
 */
export const PRESET_META = {
  id: 'deeper-ptc',
  name: 'deeper-ptc',
  order: typeof snapshot.order === 'number' ? snapshot.order : 5,
};

/** Separator between the brand and the status in the published description. */
export const STATUS_SEPARATOR = ' · ';
export const ENVIRONMENT_LABELS = { 'fl-bash': 'fl_bash', wsl: 'WSL', powershell: 'PowerShell', zsh: 'Zsh', bash: 'Bash' };
const SAFE_MODE_LABEL = '安全模式 Safe mode';
const OFFICIAL_LABEL = '官方 Shell Official shell';
const REASON_LIMIT = 400;

/**
 * The published description: `deeper-ptc · <status>`.
 * @param status - `{ kind: 'environment', environment, distribution? }`, `{ kind: 'official' }`
 *   or `{ kind: 'safe', reason? }`.
 * @returns the description text.
 */
export function presetDescription(status) {
  let text;
  if (status.kind === 'safe') {
    const reason = typeof status.reason === 'string' ? status.reason.replace(/\s+/gu, ' ').trim() : '';
    text = reason ? `${SAFE_MODE_LABEL}: ${reason.length > REASON_LIMIT ? `${reason.slice(0, REASON_LIMIT - 1)}…` : reason}` : SAFE_MODE_LABEL;
  } else if (status.kind === 'official') {
    text = OFFICIAL_LABEL;
  } else {
    const label = ENVIRONMENT_LABELS[status.environment] ?? status.environment;
    text = status.environment === 'wsl' && status.distribution ? `${label} (${status.distribution})` : label;
  }
  return `${PRESET_META.name}${STATUS_SEPARATOR}${text}`;
}

/**
 * Persona text owned by this plugin: the bundled snapshot, with an external source applied on top.
 * @param template - preset document holding the bundled persona row.
 * @param source - `{ prefix?, suffix? }` from `personaSource`; keys it names win, the rest stay bundled.
 */
export function personaFrom(template = snapshot, source) {
  const rows = Array.isArray(template?.plugins) ? template.plugins : [];
  const row = findRow(rows, PERSONA_ROW);
  const config = row?.config;
  if (!config || typeof config.prefix !== 'string' || typeof config.suffix !== 'string') {
    throw new Error('bundled snapshot carries no Deeper PTC persona');
  }
  if (source === null || typeof source !== 'object') return { prefix: config.prefix, suffix: config.suffix };
  return {
    prefix: typeof source.prefix === 'string' && source.prefix.length > 0 ? source.prefix : config.prefix,
    suffix: typeof source.suffix === 'string' && source.suffix.length > 0 ? source.suffix : config.suffix,
  };
}

/** Visit every row depth-first, including rows nested in group configurations. */
export function walkRows(rows, visit) {
  if (!Array.isArray(rows)) return;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row || typeof row !== 'object') continue;
    visit(row, rows, index);
    if (row.group === true && Array.isArray(row.config)) walkRows(row.config, visit);
  }
}

/** Whether a row is one of the official shell/executor rows Deeper PTC replaces. */
export function isShellRow(row) {
  return row.group !== true && (SHELL_ROWS.names.includes(row.name) || SHELL_ROWS.ids.includes(row.id));
}

// The desktop already mounts this host service. Copying it into the session would start a second one.
export function isHostRunner(row) {
  return row?.id === 'dynamicCordisRunner'
    || (typeof row?.name === 'string' && row.name.includes('cordis-host-runner'));
}

export function chosenExecutable(environment, value) {
  if (environment !== 'powershell' && environment !== 'bash' && environment !== 'zsh') return '';
  return typeof value === 'string' ? value.trim() : '';
}

/** Question cards need conversation cards; both default to on. */
export const questionCardsOn = options => options.conversationCards !== false && options.questionCards !== false;

export function findRow(rows, { ids = [], names = [] }) {
  let found;
  walkRows(rows, row => {
    if (found !== undefined) return;
    if (names.includes(row.name) || ids.includes(row.id)) found = row;
  });
  return found;
}

function rowIds(plugins, into = new Set()) {
  walkRows(plugins, row => {
    if (typeof row.id === 'string') into.add(row.id);
  });
  return into;
}

export function uniqueRowId(plugins, preferred) {
  const taken = rowIds(plugins);
  if (!taken.has(preferred)) return preferred;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${preferred}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function applyToolOverrides(plugins, overrides) {
  if (overrides.length === 0) return;
  const rowIds = new Set(overrides.map(entry => entry.row).filter(Boolean));
  walkRows(plugins, row => {
    if (row.group !== true && rowIds.has(row.id)) row.disabled = true;
  });
  plugins.push({ id: uniqueRowId(plugins, 'tool-overrides'), name: 'dsh-deeper-ptc/tool-overrides', config: { overrides } });
}

const SHELL_TOOL_KINDS = ['bash', 'pwsh', 'zsh'];
/** Shell tool kinds to publish disabled; `powershell` is accepted for `pwsh`, unknown kinds dropped. */
export function normalizeDisabledShellTools(value) {
  if (!Array.isArray(value)) return [];
  const kinds = value.map(item => typeof item === 'string' ? item.trim().toLowerCase() : '')
    .map(item => item === 'powershell' ? 'pwsh' : item);
  return SHELL_TOOL_KINDS.filter(kind => kinds.includes(kind));
}
