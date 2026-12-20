// Compose the Deeper PTC preset from an official PTC declaration and Deeper PTC's rules.
import { BASE_SNAPSHOT } from './model-snapshot.mjs';
import { creativeAdditions } from '../creative/creative.mjs';
import { normalizePreferences } from '../tools/tool-policy.mjs';
import { normalizeToolOverrides } from '../tools/tool-overrides.mjs';
import {
  ENVIRONMENT_LABELS, PERSONA_ROW, PRESET_META, SHELL_TOOLS, WRAP_TARGETS, WRAPPED_ROWS,
  applyToolOverrides, chosenExecutable, findRow, isHostRunner, isShellRow, normalizeDisabledShellTools,
  normalizeDistribution, normalizeForegroundSeconds, personaFrom, presetDescription, questionCardsOn,
  resolveEnvironment, supportsFlBash, uniqueRowId, walkRows,
} from './model-rules.mjs';

function presetResult(upstream, plugins, report) {
  return {
    preset: {
      ...upstream,
      id: PRESET_META.id,
      name: PRESET_META.name,
      order: PRESET_META.order,
      description: presetDescription(report.presetStatus),
      plugins,
    },
    report,
  };
}

function applyPersona({ plugins, options, report }) {
  // Persona: keep the row and any official fields, replace only the text.
  // An external persona source only changes the text; the row and its other fields are untouched.
  const personaText = personaFrom(undefined, options.persona);
  const persona = findRow(plugins, PERSONA_ROW);
  if (persona === undefined) {
    plugins.unshift({ id: uniqueRowId(plugins, 'persona'), name: '@deepseek-ai/dsh-persona', config: { ...personaText } });
    report.persona = 'inserted';
  } else {
    persona.config = { ...(persona.config ?? {}), ...personaText };
    report.persona = 'replaced';
  }
}

function applyExecution(plan) {
  const { plugins, options, platform, arch, report, disabledShells, overrides, environment, distribution } = plan;
  // Execution environment: replace the official shell rows (wherever the official preset nests them)
  // with the selectable execution group in the same place. The group runs the official shell tool
  // and executor the installed Harness names; when they cannot be mapped, the official rows stay.
  const kind = environment === 'powershell' ? 'pwsh' : 'bash';
  const executors = { ...BASE_SNAPSHOT, ...(options.executors ?? {}) };
  const tool = findRow(plugins, SHELL_TOOLS[kind]);
  const official = executors[kind];
  const shellPath = chosenExecutable(environment, options.shellExecutable);
  const flBash = environment === 'fl-bash';
  const mapped = environment === 'wsl' || environment === 'zsh' || (environment === 'bash' && shellPath !== '');
  const blockedReason = flBash ? supportsFlBash(platform, arch) ? undefined : 'fl_bash needs a Windows x64 host'
    : environment === 'bash' && platform === 'win32' && shellPath === '' ? 'Windows native Bash needs an available bash.exe'
    : tool === undefined ? `the official PTC preset has no ${kind} tool row`
    : typeof official?.name !== 'string' ? `the installed Harness declares no ${kind} executor`
    : mapped && options.mappedExecutor === false ? `the official bash executor cannot be extended for ${environment}`
    : undefined;
  report.environment = blockedReason === undefined ? environment : 'official';
  let anchorSiblings = plugins;
  let anchorIndex;
  const rows = [];
  if (blockedReason !== undefined) {
    report.skipped.push(`execution environment ${environment} (${blockedReason}; official shell rows kept)`);
    // The kept official tool rows honour disabledShellTools too.
    walkRows(plugins, row => {
      if (row.group === true) return;
      for (const shellKind of disabledShells) if (SHELL_TOOLS[shellKind]?.ids.includes(row.id) || SHELL_TOOLS[shellKind]?.names.includes(row.name)) row.disabled = true;
    });
    const topLevelPersona = plugins.findIndex(row => row && row.group !== true
      && (PERSONA_ROW.names.includes(row.name) || PERSONA_ROW.ids.includes(row.id)));
    anchorIndex = topLevelPersona + 1;
  } else {
    const removed = [];
    walkRows(plugins, (row, siblings, index) => {
      if (isShellRow(row)) removed.push({ row, siblings, index });
    });
    report.replacedShellRows = removed.map(({ row }) => `${row.id ?? '?'} (${row.name})`);
    anchorSiblings = removed[0].siblings;
    const bySiblings = new Map();
    for (const { siblings, index } of removed) {
      if (!bySiblings.has(siblings)) bySiblings.set(siblings, []);
      bySiblings.get(siblings).push(index);
    }
    anchorIndex = Math.min(...bySiblings.get(anchorSiblings));
    for (const [siblings, indexes] of bySiblings) {
      for (const index of [...indexes].sort((left, right) => right - left)) siblings.splice(index, 1);
    }
    const instructions = { id: 'execution-instructions', name: 'dsh-deeper-ptc/environment',
      config: { environment, wslDistribution: distribution,
        ...typeof options.shellNote === 'string' && options.shellNote !== '' ? { shellNote: options.shellNote } : {} } };
    if (flBash) {
      rows.push({
        id: uniqueRowId(plugins, 'execution'), name: 'cordis:group', group: true, isolate: { shell: true, deepPtcCardShell: true },
        config: [{ id: uniqueRowId(plugins, 'tool-fl-bash'), name: 'dsh-deeper-ptc/fl-bash', config: { enabled: true } }, instructions],
      });
    } else {
      // With background jobs available, the executor timeout only decides when a foreground command
      // moves to the background; the official tools run such commands with onExpiry: none.
      const executorOptions = { ...(official.config ?? {}), timeoutMs: plan.foregroundMs, maxTimeoutMs: plan.foregroundMs };
      if (environment === 'powershell' && shellPath) executorOptions.pwshPath = shellPath;
      const executor = mapped
        ? { id: 'executor', name: 'dsh-deeper-ptc/executor',
          config: { environment, wslDistribution: distribution, base: official.name, options: executorOptions,
            ...shellPath ? { shellExecutable: shellPath } : {} } }
        : { id: 'executor', name: official.name, config: executorOptions };
      // The tool row stays disabled when the official row was, or when settings hide this shell (#23).
      const toolKind = environment === 'zsh' ? 'zsh' : kind;
      const terminalId = environment === 'zsh' ? 'tool-zsh' : tool.id ?? `tool-${kind}`;
      const hidden = tool.disabled === true || disabledShells.includes(toolKind)
        || overrides.some(entry => entry.row === terminalId);
      if (hidden) report.disabledShellTool = toolKind;
      const terminal = {
        id: terminalId,
        name: 'dsh-deeper-ptc/terminal',
        ...hidden ? { disabled: true } : {},
        config: {
          upstream: tool.name,
          ...tool.config === undefined ? {} : { options: tool.config },
          ...environment === 'zsh' ? { dialect: 'zsh' } : {},
        },
      };
      rows.push({
        id: uniqueRowId(plugins, 'execution'), name: 'cordis:group', group: true, isolate: { shell: true, deepPtcCardShell: true },
        config: [executor, terminal, { ...instructions,
          config: { ...instructions.config, ...hidden ? { shellToolHidden: true } : {} } }],
      });
    }
  }
  plan.flBash = flBash;
  plan.blockedReason = blockedReason;
  plan.execution = { rows, anchorSiblings, anchorIndex };
}

function applyGuard(plan) {
  const { plugins, options, safe, foregroundSeconds, execution } = plan;
  const { rows, anchorSiblings, anchorIndex } = execution;
  if (!safe) rows.push({
    id: uniqueRowId([...plugins, ...rows], 'reachability'),
    name: 'dsh-deeper-ptc/guard', config: { foregroundSeconds, ...questionCardsOn(options) ? { questionCards: true } : {}, ...plan.flBash ? { flBash: true } : {} },
  });
  anchorSiblings.splice(anchorIndex, 0, ...rows);
}

function applyWrappedTools(plan) {
  const { plugins, options, report, upstream, foregroundMs, toolPreferences } = plan;
  // Wrapped tools: the wrapper loads the module the official row names, with the official options
  // plus the Deeper PTC wait behaviour.
  for (const target of WRAP_TARGETS) {
    const row = findRow(plugins, { ids: [target.key], names: [WRAPPED_ROWS[target.key]] });
    if (row === undefined) {
      report.skipped.push(`${target.key} (no official row)`);
      continue;
    }
    const upstreamName = row.name;
    row.name = target.replacement;
    row.config = { upstream: upstreamName, ...row.config === undefined ? {} : { options: row.config }, overrides: target.options(foregroundMs) };
    report.wrapped.push(`${target.key} (${upstreamName})`);
  }

  // Official rows stay exactly as declared. Tool discovery learns their tools from these module names.
  const officialModules = [];
  walkRows(upstream.plugins, row => {
    if (row.group === true || typeof row.name !== 'string' || row.disabled === true) return;
    officialModules.push({ name: row.name, ...typeof row.config?.toolName === 'string' ? { toolName: row.config.toolName } : {} });
  });
  plugins.push({
    id: uniqueRowId(plugins, 'tool-compatibility'), name: 'dsh-deeper-ptc/tool-compatibility',
    config: { enabled: options.toolCompatibility !== false, preferences: toolPreferences,
      compact: options.compactToolCatalog !== false, officialModules,
      sdkProvider: findRow(upstream.plugins, { ids: ['tool-registry-ptc', 'tool-executor-ptc'], names: ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc'] })?.name ?? '@deepseek-ai/dsh-tool-registry-ptc',
      skillProvider: findRow(upstream.plugins, {ids:['tool-skill'],names:['@deepseek-ai/dsh-tool-skill']})?.name ?? '@deepseek-ai/dsh-tool-skill' },
  });
}

function applyConversationTools({ plugins, options, report }) {
  // Question cards are a kind of the one card tool (registered at profile level), so they add no row of
  // their own. The official ask row stays in the preset, disabled, so turning question cards off brings
  // the host's blocking question box straight back.
  if (questionCardsOn(options)) {
    const ask = findRow(plugins, { ids: ['tool-ask-user'], names: ['dsh-deeper-ptc/ask-user', WRAPPED_ROWS['tool-ask-user']] });
    if (ask !== undefined) ask.disabled = true;
    report.questions = ask === undefined ? 'question cards (no official ask row)' : 'question cards replace ask_user_question';
  }

  // Project cards: the model's tool lives in this preset only; the prompt layer in
  // lib/project-context.mjs gates itself to Deeper PTC conversations too.
  if (options.projectCards !== false) {
    plugins.push({ id: uniqueRowId(plugins, 'project-cards'), name: 'dsh-deeper-ptc/project-tool' });
  }
  // Shared board: one tool for workspace tickets, only while both it and project cards are on.
  if (options.projectCards !== false && options.sharedBoard !== false) {
    plugins.push({ id: uniqueRowId(plugins, 'shared-board'), name: 'dsh-deeper-ptc/board-tool' });
  }
  // Deep creative mode needs its conversation-scoped command and projection even when project cards
  // are off. Safe mode still drops it because pluginLab is false there.
  if (options.pluginLab === true) {
    plugins.push({ id: uniqueRowId(plugins, 'creative'), name: 'dsh-deeper-ptc/creative-tool' });
  }
}

function applySkillsAndExtras({ plugins, options, report }) {
  // The task system replaces the official goal: its command and tool rows stay in the preset, disabled,
  // so turning the task system off brings goal straight back. Deep sleep runs through the task tool
  // (action=sleep); its runtime is mounted at profile level.
  if (questionCardsOn(options) && options.taskSystem !== false) {
    const goals = [
      findRow(plugins, { ids: ['command-goal'], names: ['@deepseek-ai/dsh-command-goal'] }),
      findRow(plugins, { ids: ['tool-goal'], names: ['@deepseek-ai/dsh-tool-goal'] }),
    ].filter(row => row !== undefined);
    for (const row of goals) row.disabled = true;
    plugins.push({ id: uniqueRowId(plugins, 'task-system'), name: 'dsh-deeper-ptc/task-tool' });
    report.tasks = goals.length ? 'task system replaces goal' : 'task system (no official goal rows)';
  }

  // The skill manager replaces the official catalog and loader so the user's hidden-skill list is
  // honoured. The official row stays in place, disabled, exactly like the replaced ask row.
  const officialSkill = findRow(plugins, { ids: ['tool-skill'], names: ['@deepseek-ai/dsh-tool-skill'] });
  if (officialSkill !== undefined) officialSkill.disabled = true;
  plugins.push({ id: uniqueRowId(plugins, 'deeper-ptc-skills'), name: 'dsh-deeper-ptc/bundled-skills' });
  plugins.push({ id: uniqueRowId(plugins, 'skill-manager'), name: 'dsh-deeper-ptc/skill-manager' });
  // The model's own context notes: a conversation capability of this preset, so another mode keeps
  // the host's context exactly as it declared it (lib/context/context-tool.mjs).
  plugins.push({ id: uniqueRowId(plugins, 'context-tool'), name: 'dsh-deeper-ptc/context-tool' });
  report.skills = officialSkill === undefined ? 'skill manager (no official skill row)' : 'skill manager replaces the official catalog';

  if (Array.isArray(options.creativePlugins)) {
    const additions = creativeAdditions(options.creativePlugins, plugins, {
      root: typeof options.creativeRoot === 'string' ? options.creativeRoot : '',
    }).filter(row => !isHostRunner(row) && !isShellRow(row));
    plugins.push(...additions);
    plugins.push({ id: uniqueRowId(plugins, 'plugin-lab'), name: 'dsh-deeper-ptc/lab' });
    report.pluginLab = additions.map(row => `${row.id} (${row.name})`);
  }
}

/**
 * Compose the Deeper PTC preset from an official PTC declaration.
 * @param upstream - Official preset configuration (`{ id, order, plugins }`).
 * @param options - `environment`, `wslDistribution`, `foregroundSeconds`.
 * @param platform - Host platform whose environment choices apply.
 * @returns The Deeper PTC preset plus a report of what was replaced, wrapped or skipped.
 */
export function deriveDeepPtc(upstream, options = {}, platform = process.platform) {
  if (!upstream || !Array.isArray(upstream.plugins) || upstream.plugins.length === 0) {
    throw new Error('official PTC preset carries no plugin rows');
  }
  for (const row of upstream.plugins) {
    if (!row || typeof row !== 'object' || typeof row.name !== 'string') {
      throw new Error('official PTC preset has a malformed plugin row');
    }
  }

  const arch = options.hostArch ?? process.arch;
  const environment = resolveEnvironment(options.environment, platform, arch);
  const distribution = normalizeDistribution(options.wslDistribution);
  const foregroundSeconds = normalizeForegroundSeconds(options.foregroundSeconds);
  const foregroundMs = foregroundSeconds * 1000;
  const toolPreferences = normalizePreferences(options.toolPreferences);
  const plugins = structuredClone(upstream.plugins);
  const report = {
    upstreamId: typeof upstream.id === 'string' ? upstream.id : null,
    upstreamRows: plugins.length,
    persona: 'missing',
    replacedShellRows: [],
    wrapped: [],
    skipped: [],
  };

  // Safe mode is the official composition plus the persona, for a host where the rest cannot mount.
  // When the failure lies outside the execution group, safe mode still keeps the selected shell
  // (below), so a broken unrelated row never quietly switches WSL users to the official shell.
  const safe = options.safeMode === true;
  const legacyOverrides = normalizeDisabledShellTools(options.disabledShellTools).map(tool => ({ tool, row: `tool-${tool}` }));
  const overrides = normalizeToolOverrides([...legacyOverrides, ...normalizeToolOverrides(options.toolOverrides)]);
  const disabledShells = normalizeDisabledShellTools(overrides.map(entry => entry.tool));
  const plan = { upstream, options, platform, arch, environment, distribution, foregroundSeconds, foregroundMs,
    toolPreferences, plugins, report, safe, overrides, disabledShells };
  applyPersona(plan);
  if (safe && options.safeKeepsExecution !== true) {
    applyToolOverrides(plugins, overrides);
    report.environment = 'official';
    report.skipped.push('safe mode: official composition with the Deeper PTC persona');
    report.presetStatus = { kind: 'safe', reason: options.safeModeReason };
    return presetResult(upstream, plugins, report);
  }
  applyExecution(plan);
  applyGuard(plan);
  if (safe) {
    applyToolOverrides(plugins, overrides);
    report.skipped.push('safe mode: official composition with the Deeper PTC persona and the selected execution environment');
    report.presetStatus = { kind: 'safe', reason: options.safeModeReason };
    return presetResult(upstream, plugins, report);
  }
  applyWrappedTools(plan);
  applyConversationTools(plan);
  applySkillsAndExtras(plan);
  applyToolOverrides(plugins, overrides);
  report.presetStatus = environment === 'bash' && platform === 'win32' && plan.blockedReason !== undefined
    ? { kind: 'official' }
    : { kind: 'environment', environment, distribution, label: ENVIRONMENT_LABELS[environment] ?? environment };
  return presetResult(upstream, plugins, report);
}

/** Backwards-compatible helper: the derived preset without the report. */
export function configuredPreset(template, options, platform = process.platform) {
  return deriveDeepPtc(template, options, platform).preset;
}
