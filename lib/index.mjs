import z from '@deepseek-ai/schemastery';
import { installSubagentInteraction, isSubagentSession } from './interaction/subagent-interaction.mjs';
import { isDeepPtcSession } from './core/session-preset.mjs';
import { installAttention } from './notify/attention.mjs';
import { applyInteraction } from './interaction/interaction.mjs';
import { createPresence } from './interaction/presence.mjs';
import { installCardRoutes } from './cards/card-routes.mjs';
import { configFeatures } from './core/features.mjs';
import { apply as applyInterventions } from './interaction/intervention.mjs';
import { installMobileMirror } from './notify/mobile-mirror.mjs';
import { installMobileView } from './notify/mobile-view.mjs';
import { installDshGoPanel } from './dsh-go/panel.mjs';
import { installNotices, nativeNotices } from './notify/notify.mjs';
import { createNoticeOpener } from './notify/notice-open.mjs';
import { installNoticeRoutes } from './notify/notice-routes.mjs';
import { createSoundStore } from './notify/sound-store.mjs';
import { installSoundRoutes } from './notify/sound-routes.mjs';
import { installSkillRoutes } from './skill/skill-routes.mjs';
import { overrideRows } from './tools/tool-overrides.mjs';
import { publishMcpMaskMode } from './tools/mcp-mask.mjs';
import { publishMcpCacheMode } from './tools/mcp-cache.mjs';
import { availableEnvironments, DEFAULT_FOREGROUND_SECONDS } from './preset/model.mjs';
import { applyActivity } from './environment/session-activity.mjs';
import { apply as applyDeepSleep, sleepRuntime } from './sleep/sleep-context.mjs';
import { runCap } from './sleep/sleep-state.mjs';
import { runWaitCapMs } from './sleep/sleep-limits.mjs';
import { apply as applyTasks } from './tasks/task-context.mjs';
import { taskRuntime } from './tasks/task-tool.mjs';
import { taskView } from './tasks/task-state.mjs';
import { apply as applyVirtualDsh } from './creative/virtual-dsh.mjs';
import { apply as applyProject } from './project/project-context.mjs';
import { apply as applyBoard } from './board/board-context.mjs';
import { installProgressReminder } from './context/progress.mjs';
import { installPlanGate } from './plan/plan-gate.mjs';
import { installPlanRuntimeGate } from './plan/plan-runtime.mjs';
import { installPhaseRules } from './plan/phase-rules.mjs';
import { installPhaseStatePart } from './plan/phase-state-part.mjs';
import { defaultDenialTracker } from './tasks/denial-tracker.mjs';
import { installContextModules } from './context/context-modules.mjs';
import { apply as applySkillContext } from './skill/skill-context.mjs';
import { createCommandBridge } from './core/command-bridge.mjs';
import { installPanelCommandRoutes } from './core/panel-command-routes.mjs';
import { applyRoot as applyToolStateRoot } from './tools/tool-state.mjs';
import { discoveredShells } from './environment/host-shells.mjs';
import { createEnvContextProbe, installEnvContext } from './environment/env-context.mjs';
import { installEnvContextRoutes } from './environment/env-context-routes.mjs';
import { publishPreset } from './preset/preset-watch.mjs';
import { installPresetStatusRoute } from './preset/preset-status-route.mjs';

export const name = 'deeper-ptc-settings';
export const inject = ['agentPresets'];
export const Config = z.object({
  environment: z.union(availableEnvironments(process.platform)).default('auto').volatile(),
  wslDistribution: z.string().pattern(/^(?!\s*-)[^\u0000-\u001f\u007f]*$/u).default('').volatile(),
  shellExecutable: z.string().default('').volatile(),
  // Changes publish a new preset generation; active conversations keep their lease.
  pluginLab: z.boolean().default(false).volatile(),
  shellChoices: z.array(z.object({
    id: z.string(), label: z.string(), path: z.string(), family: z.string(),
  })).default(discoveredShells).volatile(),
  foregroundSeconds: z.number().step(1).min(5).max(600).default(DEFAULT_FOREGROUND_SECONDS).volatile(),
  toolCompatibility: z.boolean().default(true).volatile(),
  toolPreferences: z.any().default([]).volatile(),
  compactToolCatalog: z.boolean().default(true).volatile(),
  // MCP tool masking: `off` keeps every host definition verbatim, `trim` shows a short name, one
  // description sentence and a structure-only schema, `hide` also keeps them out of the tool table
  // until the tool directory loads them. Changes take effect with the next preset generation.
  mcpMask: z.union(['off', 'trim', 'hide']).default('trim').volatile(),
  // MCP definition cache, written under the plugin's storage: `off` always reads the host registry,
  // `index` persists one summary row per tool, `full` also persists the complete description and
  // schema so a directory load survives a restart and the file can be hand-trimmed.
  mcpCache: z.union(['off', 'index', 'full']).default('index').volatile(),
  hostPlatform: z.const(process.platform).default(process.platform).volatile(),
  hostArch: z.const(process.arch).default(process.arch).volatile(),
  // Session-scoped preset identity compatibility (native id first, base fallback).
  presetCompat: z.boolean().default(true).volatile(),
  presetFallback: z.string().default('ptc').volatile(),
  presetSupport: z.any().default({}).volatile(),
  // Shell tool kinds (bash, pwsh, zsh) whose Deeper PTC tool row is published disabled, so another
  // plugin's tool can be the only entry for that shell (#23). Empty keeps every shell tool.
  disabledShellTools: z.array(z.string()).default([]).volatile(),
  toolOverrides: overrideRows.volatile(),
  // Persona text from a file outside the plugin: a JSON document `{ prefix?, suffix? }` replacing the
  // bundled persona for new conversations. Empty keeps the bundled text verbatim; a file that cannot
  // be read or parsed falls back to it with one warning, so a broken experiment never unmounts the preset.
  personaSource: z.string().default('').volatile(),
  // Persona fusion: the shipped Chinese persona (`lib/preset/persona-fusion.json`) instead of the
  // bundled English one, for new conversations only. On by default; off restores the bundled text.
  // `personaSource` still wins when it names a file.
  personaFusion: z.boolean().default(true).volatile(),
  // Plan gate: a task that changes files or runs commands stops for a plan the user approves (Context
  // and Verification), before the task card and before any work. Off (the default) makes every task proceed directly.
  planGate: z.boolean().default(false).volatile(),
  // Pre-conversation environment baseline injected before execution instructions (lib/environment/env-context.mjs).
  envContextEnabled: z.boolean().default(true).volatile(),
  envContextSystem: z.boolean().default(true).volatile(),
  envContextSystemCustom: z.string().default('').volatile(),
  envContextHardware: z.boolean().default(true).volatile(),
  envContextHardwareCustom: z.string().default('').volatile(),
  envContextGithub: z.boolean().default(true).volatile(),
  envContextGithubCustom: z.string().default('').volatile(),
  envContextNpm: z.boolean().default(true).volatile(),
  envContextNpmCustom: z.string().default('').volatile(),
  envContextCustom: z.string().default('').volatile(),
  // The feature tree (lib/core/features.mjs): a feature takes effect only while every feature above it
  // is on. Each switch keeps its own value. All on by default.
  conversationCards: z.boolean().default(true).volatile(),
  questionCards: z.boolean().default(true).volatile(),
  // No default: a profile that turned the old task brief off keeps the task system off until the user
  // turns it on (features.mjs reads `taskBrief` while this is unset).
  taskSystem: z.boolean().volatile(),
  taskBrief: z.boolean().hidden().volatile(),
  deepSleep: z.boolean().default(true).volatile(),
  projectProposals: z.boolean().default(true).volatile(),
  // Cards in DSH Go: native questions for decisions, native tool cards for what is shown.
  mobileCards: z.boolean().default(true).volatile(),
  // Answering a card from the desktop notice.
  noticeAnswers: z.boolean().default(true).volatile(),
  projectCards: z.boolean().default(true).volatile(),
  sharedBoard: z.boolean().default(true).volatile(),
  creativeMode: z.boolean().default(true).volatile(),
  virtualDsh: z.boolean().default(true).volatile(),
  // Notices: sounds (a sound when a card waits, one when a task ends), and the card at the bottom right of the screen.
  sounds: z.boolean().default(true).volatile(),
  notifySound: z.boolean().default(true).volatile(),
  notifyDone: z.boolean().default(true).volatile(),
  notifyPopup: z.union(['always', 'away', 'off']).default('always').volatile(),
  // Alert sounds: one volume for both notices, and the source each notice plays ('default' or a saved id).
  notifyVolume: z.number().min(0).max(100).default(70).volatile(),
  notifyCardSound: z.string().default('default').volatile(),
  notifyDoneSound: z.string().default('default').volatile(),
  // Read-only: whether this host draws the notices (Windows desktop app) or leaves the sounds to the web client.
  notifyHost: z.string().default(nativeNotices() ? 'native' : 'client').volatile(),
  // Which surface this composition draws. 'tui' skips desktop/web-only layers: notices, sounds, the
  // DSH Go mirror, the web routes and the virtual DSH. The TUI adapter reports card receipts itself.
  surface: z.union(['desktop', 'tui']).default('desktop').volatile(),
  // The interface switch: Deeper PTC's own slash commands and its bundled skills are listed in the web
  // and DSH Go UIs while this is on. Off hides them from those lists only: the model keeps the skills
  // catalog, and the side panel and cards still reach the commands through the command bridge.
  showCommandSkills: z.boolean().default(true).volatile(),
});

// Nothing in apply() waits for another service, so this plugin never holds the Host boot (#18). Each
// part starts when its own services are ready, and only what needs it waits for it.
export function apply(ctx, config) {
  const tuiSurface = () => config.surface?.get?.() === 'tui';
  installSubagentInteraction(ctx);
  const features = configFeatures(config);
  const on = name => () => features.effective(name);
  ctx.inject(['systemPrompt'], child => installProgressReminder(child, { questionCards: on('questionCards') }));
  // Safe mode holds until our settings or the upstream declarations change, or DSH restarts.
  const health = { safeMode: false, reason: '', keepsExecution: false };
  // These layers start as soon as the host provides commands and session projections. A projection
  // registered after histories load still folds the whole log on first read, so starting late loses
  // nothing; a layer whose services fail logs and turns off only its own card.
  // The tool state and its reset command follow the same rule, so the side card works in idle sessions too.
  // Settings switches take effect at once: listeners re-check them on every settings change.
  const settingListeners = new Set();
  const watch = listener => { settingListeners.add(listener); return () => settingListeners.delete(listener); };
  ctx.on('loader/volatile-update', () => { for (const listener of settingListeners) listener(); });
  // Every one of the plugin's own commands goes through this bridge: the host registry carries them
  // only while the interface switch shows them, and the panel and cards dispatch the same handlers
  // here. Layers find it by name on the context; the browser reaches it through its own route.
  const commandBridge = createCommandBridge(ctx, {
    visible: () => config.showCommandSkills?.get?.() !== false, watch, logger: ctx.logger });
  if (typeof ctx.provide === 'function') ctx.provide('deepPtcCommands', commandBridge);
  if (!tuiSurface()) ctx.inject(['webServer'], child => child.effect(() => installPanelCommandRoutes(child, {
    bridge: commandBridge,
    agentOf: sessionId => { try { return ctx.get?.('agents')?.get?.(sessionId); } catch { return undefined; } },
  })));
  void applyToolStateRoot(ctx);
  // The preset row that masks and caches MCP tools is derived from settings, so it reads both switches
  // through shared readers instead of row options; each effect removes its reader when the profile unloads.
  ctx.effect(() => publishMcpMaskMode(() => config.mcpMask?.get?.()));
  ctx.effect(() => publishMcpCacheMode(() => config.mcpCache?.get?.()));
  // Conversation cards: a profile-level projection, command and tool, like the skill card, so a
  // card works in any session and survives turns.
  // Bind repeated-denial escalation lifecycle so counts reset per turn and clear on dispose.
  ctx.effect(() => defaultDenialTracker.bindLifecycle(ctx), 'Deeper PTC: denial tracker');
  // The task card's phase rules: not under the plan gate switch, only under the task system they govern.
  ctx.inject(['systemPrompt'], child => installPhaseRules(child, { enabled: on('taskSystem'), watch }));
  // Dynamic per-turn phase state lives in registerPart so systemPrompt sections stay cache-stable.
  ctx.inject(['systemPrompt'], child => installPhaseStatePart(child, {
    enabled: on('taskSystem'),
    planGate: () => config.planGate?.get?.() !== false,
  }));
  const envContext = createEnvContextProbe();
  ctx.inject(['systemPrompt'], child => installEnvContext(child, {
    config,
    probe: envContext,
    applies: session => !!session && isDeepPtcSession(ctx, session),
  }));
  // The plan gate: separate from the task card, and off by the same switch that turns it on.
  ctx.inject(['systemPrompt'], child => installPlanGate(child, { enabled: () => config.planGate?.get?.() !== false, watch }));
  installPlanRuntimeGate(ctx, {
    enabled: () => config.planGate?.get?.() !== false,
    applies: session => !!session && isDeepPtcSession(ctx, session) && !isSubagentSession(session),
    tracker: defaultDenialTracker,
  });
  const mobileCards = on('mobileCards');
  // The web/desktop surfaces below are skipped by the TUI composition (the terminal has its own).
  if (!tuiSurface()) installMobileView(ctx, { enabled: mobileCards });
  if (!tuiSurface()) ctx.inject(['dshGo'], child => installDshGoPanel(child, { config, features, logger: ctx.logger }));
  const noticeOpener = createNoticeOpener();
  // Every card kind in one ledger, the gate before every model step, and Deeper PTC's notice queue.
  applyInteraction(ctx, { features, watch });
  // Which conversations a view is showing: read only by the skill card asked at compaction.
  const presence = createPresence();
  // Every prompt module of a Deeper PTC conversation: changes are appended, compaction rearranges.
  const modules = installContextModules(ctx);
  const deepSleepOn = on('deepSleep');
  // The skill card is a profile-level session projection, not an agent-preset row: that keeps it
  // available in existing Deeper PTC sessions after an upgrade. It asks which skills stay at compaction.
  void applySkillContext(ctx, { modules, presence, unattended: session => { try { return deepSleepOn() && sleepRuntime.read?.(session)?.phase === 'running'; } catch { return false; } } });
  void applyProject(ctx, { enabled: on('projectCards'), proposals: on('projectProposals'), sharedBoard: on('sharedBoard'), watch });
  // The shared board is workspace-level project data; its tool row is added in the preset.
  void applyBoard(ctx, { enabled: on('sharedBoard'), watch, routes: !tuiSurface() });
  // The Deep task card: asked, filed and confirmed by the user, then continued by itself wherever the
  // conversation is unattended: deep sleep lends the run its round budget and tells the model to decide
  // instead of asking, and a subagent continues the card it was given.
  const reportSleepWait = (session, names) => {
    try {
      const pending = sleepRuntime.setWait?.(session, names);
      if (pending && typeof pending.catch === 'function') pending.catch(error => ctx.logger?.warn?.('Deeper PTC: the deep sleep wait state was not saved (%s)', error?.message ?? error));
    } catch (error) { ctx.logger?.warn?.('Deeper PTC: the deep sleep wait state was not saved (%s)', error?.message ?? error); }
  };
  void applyTasks(ctx, { enabled: on('taskSystem'), watch, modules,
    capOf: session => deepSleepOn() ? runCap(sleepRuntime.read(session)) : undefined,
    waitCapMs: session => { try { return deepSleepOn() ? runWaitCapMs(sleepRuntime.read(session)) : undefined; } catch { return undefined; } },
    onWait: reportSleepWait,
    sleeping: session => deepSleepOn() && sleepRuntime.read(session).phase === 'running' });
  // Deep sleep mode: the side-panel switch, its state and the unattended run it starts. Profile level,
  // like the cards: the switch works in a conversation that predates this release. Always installed:
  // the setting is volatile, so turning it on later must find the layer already there.
  void applyDeepSleep(ctx, { enabled: deepSleepOn });
  // What the user tells a subagent directly reaches the parent as an internal card.
  void applyInterventions(ctx);
  // What waits for the user, for the desktop notice and for DSH Go. Optional: cards work without either.
  const attention = tuiSurface() ? undefined : installAttention(ctx, { watch });
  if (!tuiSurface()) {
    ctx.inject(['webServer'], child => child.effect(() => installNoticeRoutes(child, noticeOpener)));
    ctx.effect(() => () => noticeOpener.stop(), 'Deeper PTC: notice opener');
  }
  const sounds = tuiSurface() ? undefined : createSoundStore({ logger: ctx.logger });
  sounds?.cleanup();
  // The settings pages read the alert sounds and the skill list through the plugin's own routes. The
  // browser carrier mounts after this plugin, so both wait for the web server instead of registering
  // during apply: read at once, the sound route found no server on the web host and answered 404.
  if (!tuiSurface()) {
    ctx.inject(['webServer'], child => child.effect(() => installSoundRoutes(child, sounds)));
    ctx.inject(['webServer'], child => child.effect(() => installSkillRoutes(child)));
    ctx.inject(['webServer'], child => child.effect(() => installPresetStatusRoute(child, () => health.presetStatus ?? null)));
    ctx.inject(['webServer'], child => child.effect(() => installEnvContextRoutes(child, { probe: envContext, config })));
  }
  // The conversation view reports that it is open and which cards it drew, and a view whose projection
  // stopped advancing reads the current task card here instead of waiting for a frame that may never come.
  if (!tuiSurface()) ctx.inject(['webServer'], child => child.effect(() => installCardRoutes(child, {
    received: presence.received,
    viewing: presence.viewing,
    viewTask: sessionId => {
      const session = ctx.get?.('agents')?.get?.(sessionId)?.session;
      const api = taskRuntime.api;
      return session === undefined || api === undefined ? undefined : taskView(api.read(session));
    },
  })));
  const soundId = name => String((name === 'ask' ? config.notifyCardSound : config.notifyDoneSound)?.get() ?? 'default');
  if (!tuiSurface()) installNotices(ctx, attention, {
    popup: () => config.notifyPopup?.get(),
    sound: on('notifySound'),
    done: on('notifyDone'),
    answers: on('noticeAnswers'),
    volume: () => config.notifyVolume?.get(),
    clip: name => {
      const id = soundId(name);
      if (id === '' || id === 'default') return undefined;
      const row = sounds.fileOf(id);
      return row === undefined ? undefined : { path: row.path, start: row.start, end: row.end };
    },
    openSession: sessionId => { noticeOpener.publish(sessionId); },
  });
  if (!tuiSurface()) installMobileMirror(ctx, attention, { enabled: mobileCards, watch });
  // Output files per conversation, for the web side panel.
  if (!tuiSurface()) void applyActivity(ctx);
  // Deep creative mode's Virtual DSH button: a copy of this DSH's environment, run on request.
  if (!tuiSurface()) void applyVirtualDsh(ctx, { enabled: () => !health.safeMode && features.effective('virtualDsh'), watch });
  // The preset itself: published in the background, checked for safe mode, refreshed on change.
  publishPreset(ctx, config, health);
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber));
  });
}
