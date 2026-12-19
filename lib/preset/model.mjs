// Compose the Deeper PTC agent preset from the official PTC preset that the installed Harness ships.
// This entry keeps the published exports and delegates to the rules, snapshot and composition modules.
export {
  DEFAULT_FOREGROUND_SECONDS, ENVIRONMENTS, PRESET_META, QUESTION_SECONDS, SHELL_ROWS, SHELL_TOOLS,
  STATUS_SEPARATOR, WRAPPED_ROWS, assertExecutionPolicy, availableEnvironments, environmentText,
  isShellRow, normalizeDisabledShellTools, normalizeDistribution, normalizeForegroundSeconds, personaFrom,
  presetDescription, resolveEnvironment, shellArgv, supportsFlBash, walkRows,
} from './model-rules.mjs';
export { BASE_SNAPSHOT } from './model-snapshot.mjs';
export { configuredPreset, deriveDeepPtc } from './model-compose.mjs';
