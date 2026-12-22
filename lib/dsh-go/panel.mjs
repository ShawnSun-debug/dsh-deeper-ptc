// DSH Go native panel for Deeper PTC.
//
// It gathers the same sections as the web side panel (lib/dsh-go/panel-model.mjs
// builds the view data) and registers one panel with ctx.dshGo. Every section is
// read defensively: a missing service or an unreadable projection drops only that
// section, never the whole panel.
//
// Updates are event-driven: session events, job/subagent events and settings
// changes schedule an immediate push, throttled to the bridge's 4 Hz data limit.
// A slow fallback timer covers file-backed state (shared board) and elapsed
// counters, and runs every second while something is waiting or running.
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { taskRuntime } from '../tasks/task-tool.mjs'
import { taskView } from '../tasks/task-state.mjs'
import { sleepRuntime } from '../sleep/sleep-context.mjs'
import { SLEEP_COMMAND } from '../sleep/sleep-state.mjs'
import { projectRuntime } from '../project/project-context.mjs'
import { PROJECT_COMMAND } from '../project/project-state.mjs'
import { boardRuntime } from '../board/board-context.mjs'
import { virtualRuntime } from '../creative/virtual-dsh.mjs'
import { VIRTUAL_COMMAND } from '../creative/virtual-names.mjs'
import { creativeOn, creativeSubagent, CREATIVE_COMMAND } from '../creative/creative-state.mjs'
import { rootToolState } from '../tools/tool-state.mjs'
import { RESET_COMMAND } from '../tools/tool-catalog.mjs'
import { isDeepPtcSession } from '../core/session-preset.mjs'
import { availableEnvironments, resolveEnvironment } from '../preset/model.mjs'
import { BOARD_FILTERS, PANEL_ID, buildModel, buildNativeData, buildView, panelLocale, panelTexts, clip } from './panel-model.mjs'
import { commandBridgeOf } from '../core/command-bridge.mjs'

export { PANEL_ID, buildModel, buildNativeData, buildView }

const MIN_EMIT_MS = 250
const FAST_MS = 1000
const FALLBACK_MS = 2000
const COMMAND_TIMEOUT_MS = 2000
const SETTINGS_NAMESPACE = 'deeper-ptc-settings'
const PROJECTION_KEYS = [
  'agentPreset', 'deepPtcTask', 'deepPtcSleep', 'deepPtcCreative', 'deepPtcVirtual',
  'deepPtcProject', 'deepPtcTools', 'deepPtcActivity', 'subagentCatalog',
]
const FEATURE_KEYS = ['deepSleep', 'creativeMode', 'virtualDsh', 'projectCards', 'sharedBoard', 'taskSystem']
const RICH_COMPONENTS = ['stack', 'row', 'text', 'badge', 'grid', 'collapsible', 'callout', 'progress', 'emptyState', 'list', 'keyValue', 'actions', 'options', 'metric', 'avatar', 'accordion']
const RELEVANT_EVENTS = new Set([
  'user/message', 'turn/start', 'turn/end', 'step/end', 'tool/result', 'tool/ptc-dispatch',
  'deliverables/presented', 'job/registered', 'job/settled', 'subagent/catalog',
])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const listOf = value => (Array.isArray(value) ? value : [])
const safe = (run, fallback) => { try { return run() } catch { return fallback } }

function readConfig(config, key, fallback) {
  try {
    const entry = config?.[key]
    const value = entry && typeof entry.get === 'function' ? entry.get() : entry
    return value === undefined ? fallback : value
  } catch { return fallback }
}

function featureOn(features, name) {
  try {
    if (typeof features?.effective === 'function') return features.effective(name) !== false
    if (isRecord(features) && Object.prototype.hasOwnProperty.call(features, name)) return features[name] !== false
  } catch { /* fall through: features default on */ }
  return true
}

function supportsRich(caps) {
  const components = Array.isArray(caps?.components) ? caps.components : []
  return RICH_COMPONENTS.every(name => components.includes(name))
}

function sessionOf(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return { agent: undefined, session: undefined }
  const agents = safe(() => ctx.get?.('agents'))
  const agent = safe(() => agents?.get?.(sessionId))
  const session = agent?.session ?? safe(() => ctx.get?.('sessions')?.get?.(sessionId))
  return { agent, session }
}

function recentSession(ctx) {
  const candidates = new Map()
  const agents = safe(() => ctx.get?.('agents')?.list?.(), [])
  for (const agent of listOf(agents)) {
    const session = agent?.session
    if (session && typeof session.id === 'string' && !candidates.has(session.id)) candidates.set(session.id, { agent, session })
  }
  const sessions = safe(() => ctx.get?.('sessions')?.list?.(), [])
  for (const session of listOf(sessions)) {
    if (session && typeof session.id === 'string' && !candidates.has(session.id)) {
      candidates.set(session.id, { agent: safe(() => ctx.get?.('agents')?.get?.(session.id)), session })
    }
  }
  let best, bestScore = -Infinity
  for (const row of candidates.values()) {
    if (!safe(() => isDeepPtcSession(ctx, row.session), false)) continue
    const log = Array.isArray(row.session.log) ? row.session.log : []
    const last = log.at(-1)
    const time = Number(last?.time ?? last?.at ?? last?.createdAt ?? 0)
    const score = time * 1e6 + Number(row.session.seq ?? 0)
    if (score > bestScore) { bestScore = score; best = row }
  }
  return best
}

function projectionsOf(ctx, session, keys) {
  if (!session) return {}
  const values = safe(() => ctx.get?.('sessionProjections')?.getProjections?.(session, keys)?.values, undefined)
  return isRecord(values) ? values : {}
}

function environmentOf(ctx, config) {
  const platform = String(readConfig(config, 'hostPlatform', process.platform))
  const arch = String(readConfig(config, 'hostArch', process.arch))
  const configured = String(readConfig(config, 'environment', 'auto') ?? 'auto')
  let effective = configured
  try { effective = resolveEnvironment(configured, platform, arch) } catch { effective = configured }
  const settings = safe(() => ctx.get?.('settings'))
  return {
    platform,
    arch,
    configured,
    effective,
    distribution: String(readConfig(config, 'wslDistribution', '') ?? ''),
    shell: String(readConfig(config, 'shellExecutable', '') ?? ''),
    choices: availableEnvironments(platform, arch),
    switchable: typeof settings?.mutate === 'function' && typeof settings?.describe === 'function',
  }
}

function collectBoard(session) {
  const api = boardRuntime.api
  if (!api || typeof api.view !== 'function') return { available: false }
  try {
    const view = api.view(session)
    if (!isRecord(view) || !Array.isArray(view.tickets)) return { available: false }
    return { available: true, counts: view.counts, tickets: view.tickets }
  } catch { return { available: false } }
}

function collectAgents(ctx, catalog, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const cache = options.timingCache
  const rows = []
  for (const entry of listOf(catalog).slice(0, 20)) {
    if (!isRecord(entry) || typeof entry.id !== 'string') continue
    const external = entry.mode === 'external'
    const { session } = external ? { session: undefined } : sessionOf(ctx, entry.id)
    let timing = session ? projectionsOf(ctx, session, ['subagentTiming']).subagentTiming : undefined
    const cached = cache?.has?.(entry.id) === true ? cache.get(entry.id) : undefined
    if (!isRecord(timing) && isRecord(cached)) timing = cached
    const active = isRecord(timing?.active)
    const state = external ? 'external' : active ? 'running'
      : timing?.lastTurnCompleted === true ? 'completed' : 'idle'
    let durationMs
    if (isRecord(timing)) {
      const settled = Number.isFinite(timing.settledMs) ? timing.settledMs : 0
      durationMs = settled + (active && Number.isFinite(timing.active.since) ? Math.max(0, now - timing.active.since) : 0)
    }
    rows.push({
      id: entry.id,
      label: typeof entry.label === 'string' && entry.label !== '' ? entry.label : entry.name || entry.id,
      mode: typeof entry.mode === 'string' ? entry.mode : 'unknown',
      state,
      durationMs,
      timingMissing: !external && !isRecord(timing) && !(cache?.has?.(entry.id) === true),
    })
  }
  return rows
}

function collectJobs(ctx, session) {
  const jobs = safe(() => ctx.get?.('jobs'))
  if (typeof jobs?.list !== 'function' || !session) return []
  const owner = session.id
  const rows = safe(() => jobs.list(owner), [])
  // Only jobs owned by this conversation appear in its sidebar (job/registered events).
  return listOf(rows).filter(row => isRecord(row) && row.owner === owner).slice(0, 30)
}

/** One plain snapshot of the host state around a conversation, for lib/dsh-go/panel-model.mjs. */
export function collectHostSnapshot(ctx, scope = {}, options = {}) {
  let sessionId = typeof scope?.sessionId === 'string' ? scope.sessionId : ''
  let { session } = sessionOf(ctx, sessionId)
  let inferred = false
  if (session === undefined && sessionId === '') {
    const fallback = recentSession(ctx)
    if (fallback !== undefined) { session = fallback.session; sessionId = String(session.id ?? ''); inferred = true }
  }
  const features = {}
  for (const name of FEATURE_KEYS) features[name] = featureOn(options.features, name)
  const base = {
    sessionId,
    found: session !== undefined,
    inferred,
    preset: '',
    features,
    environment: environmentOf(ctx, options.config),
    interface: interfaceOf(ctx),
  }
  if (!session) return base
  const values = projectionsOf(ctx, session, PROJECTION_KEYS)
  let preset = typeof values.agentPreset === 'string' ? values.agentPreset : ''
  if (preset === '') preset = safe(() => (isDeepPtcSession(ctx, session) ? 'deeper-ptc' : ''), '')
  let task = values.deepPtcTask
  if (!isRecord(task)) {
    const raw = safe(() => taskRuntime.api?.read?.(session))
    if (isRecord(raw)) task = safe(() => taskView(raw), undefined)
  }
  const project = isRecord(values.deepPtcProject) ? values.deepPtcProject : safe(() => projectRuntime.api?.stateOf?.(session))
  const creative = isRecord(values.deepPtcCreative)
    ? values.deepPtcCreative
    : { on: safe(() => creativeOn(session), false), subagent: safe(() => creativeSubagent(session), false) }
  const virtual = safe(() => virtualRuntime.api?.status?.(), undefined)
    ?? (isRecord(values.deepPtcVirtual) ? values.deepPtcVirtual.status : undefined)
  const tools = isRecord(values.deepPtcTools)
    ? values.deepPtcTools
    : safe(() => rootToolState()?.projection?.stateOf?.(session))
  const activity = isRecord(values.deepPtcActivity) ? values.deepPtcActivity : {}
  return {
    ...base,
    preset,
    task,
    sleep: isRecord(values.deepPtcSleep) ? values.deepPtcSleep : safe(() => sleepRuntime.read?.(session), undefined),
    creative,
    virtual,
    project,
    board: collectBoard(session),
    agents: collectAgents(ctx, values.subagentCatalog, { now: options.now, timingCache: options.timingCache }),
    jobs: collectJobs(ctx, session),
    outputs: Array.isArray(activity.outputs) ? activity.outputs : [],
    tools,
  }
}

function resolveActionSessionId(ctx, scope) {
  if (typeof scope?.sessionId === 'string' && scope.sessionId !== '') return scope.sessionId
  return safe(() => recentSession(ctx)?.session?.id ?? '', '')
}

function scopeKey(scope) {
  return typeof scope?.sessionId === 'string' ? scope.sessionId : ''
}

/** The profile command bridge when it exists: it carries the plugin's own commands either way. */
function bridgeOf(ctx) {
  return safe(() => commandBridgeOf(ctx), undefined)
}

function interfaceOf(ctx) {
  const bridge = bridgeOf(ctx)
  const shown = typeof bridge?.visible === 'function' ? safe(() => bridge.visible(), true) : true
  return { shown: shown !== false }
}

async function dispatchLine(ctx, sessionId, line) {
  const bridge = bridgeOf(ctx)
  if (typeof bridge?.dispatch !== 'function') return executeLine(ctx, sessionId, line)
  const { agent } = sessionOf(ctx, sessionId)
  if (!agent) return { kind: 'error', code: 'no-agent' }
  const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(COMMAND_TIMEOUT_MS) : new AbortController().signal
  try { return await bridge.dispatch(line, { agent, signal }) }
  catch (error) { return { kind: 'error', text: String(error?.message ?? error) } }
}

async function executeLine(ctx, sessionId, line) {
  const { agent } = sessionOf(ctx, sessionId)
  if (!agent) return { kind: 'error', code: 'no-agent' }
  const commands = safe(() => ctx.get?.('commands'))
  if (typeof commands?.execute !== 'function') return { kind: 'error', code: 'no-commands' }
  const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(COMMAND_TIMEOUT_MS) : new AbortController().signal
  try {
    const settled = await commands.execute(agent, line, [], signal)
    return isRecord(settled?.result) ? settled.result : { kind: 'error', code: 'no-result' }
  } catch (error) {
    return { kind: 'error', text: String(error?.message ?? error) }
  }
}

function settingsRows(settings) {
  const described = settings.describe()
  if (Array.isArray(described)) return described
  return Array.isArray(described?.namespaces) ? described.namespaces : []
}

function isConflictError(error) {
  return /conflict|changed/iu.test(`${error?.code ?? ''} ${error?.message ?? ''}`)
}

async function mutateSettings(settings, namespace, ops) {
  const attempt = async () => {
    const rows = settingsRows(settings)
    const row = rows.find(entry => isRecord(entry) && entry.ns === namespace)
      ?? rows.find(entry => isRecord(entry) && isRecord(entry.value) && Object.hasOwn(entry.value, 'environment') && Object.hasOwn(entry.value, 'planGate'))
    if (row === undefined) throw new Error('Deeper PTC settings entry was not found')
    return settings.mutate(row.ns, ops, row.revision)
  }
  try { return await attempt() } catch (error) {
    if (!isConflictError(error)) throw error
    return attempt()
  }
}

function openTargetForOutput(ctx, sessionId, path) {
  const { session } = sessionOf(ctx, sessionId)
  const cwd = typeof session?.header?.cwd === 'string' ? session.header.cwd : ''
  if (cwd !== '') {
    try {
      const rel = relative(resolve(cwd), resolve(path))
      if (rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)) {
        const segments = rel.split(sep)
        if (segments.length > 0 && segments.every(segment => segment !== '' && segment !== '.' && segment !== '..' && !segment.startsWith('.') && !segment.includes('\\'))) {
          return { page: 'files', params: { sessionId, path: segments.join('/') } }
        }
      }
    } catch { /* fall back to the files tab */ }
  }
  return { page: 'session-detail', params: { sessionId, tab: 'files' } }
}

function createActions(ctx, options, capsState, refreshFeeds, filters) {
  const failureText = (result, t) => result?.code === 'no-agent' ? t.noAgent
    : typeof result?.text === 'string' && result.text.trim() !== '' ? result.text : t.actionFailed
  const run = async (scope, event, line, doneKey) => {
    const t = panelTexts(event?.locale)
    const sessionId = resolveActionSessionId(ctx, scope)
    if (sessionId === '') return { toast: clip(t.needsSession, 40) }
    const result = await dispatchLine(ctx, sessionId, line)
    if (result?.kind !== 'success') {
      return { toast: clip(failureText(result, t), 40) }
    }
    refreshFeeds(true)
    return { toast: clip(t[doneKey] ?? t.actionFailed, 40), refresh: PANEL_ID }
  }
  const projectAction = async (scope, event, kind) => {
    const sessionId = resolveActionSessionId(ctx, scope)
    if (sessionId === '') return { toast: clip(panelTexts(event?.locale).needsSession, 40) }
    let op
    if (kind === 'refresh') op = { op: 'refresh' }
    else {
      const { session } = sessionOf(ctx, sessionId)
      const project = projectionsOf(ctx, session, ['deepPtcProject']).deepPtcProject
        ?? safe(() => projectRuntime.api?.stateOf?.(session))
      op = { op: 'ask', kind: listOf(project?.cards).length === 0 ? 'guide-first' : 'guide-more' }
    }
    return run(scope, event, `/${PROJECT_COMMAND} ${JSON.stringify(op)}`, kind === 'refresh' ? 'projectRefreshed' : 'projectGuideDone')
  }
  return {
    refresh: () => { refreshFeeds(true); return { refresh: PANEL_ID } },
    sleepOn: (scope, event) => run(scope, event, `/${SLEEP_COMMAND} ${JSON.stringify({ action: 'on' })}`, 'sleepOnDone'),
    sleepOff: (scope, event) => run(scope, event, `/${SLEEP_COMMAND} ${JSON.stringify({ action: 'off' })}`, 'sleepOffDone'),
    creativeOn: (scope, event) => run(scope, event, `/${CREATIVE_COMMAND} ${JSON.stringify({ action: 'on' })}`, 'creativeOnDone'),
    creativeOff: (scope, event) => run(scope, event, `/${CREATIVE_COMMAND} ${JSON.stringify({ action: 'off' })}`, 'creativeOffDone'),
    toolsReset: (scope, event) => run(scope, event, `/${RESET_COMMAND}`, 'toolsResetDone'),
    virtualStart: (scope, event) => run(scope, event, `/${VIRTUAL_COMMAND} ${JSON.stringify({ op: 'start' })}`, 'virtualStarted'),
    virtualStop: (scope, event) => run(scope, event, `/${VIRTUAL_COMMAND} ${JSON.stringify({ op: 'stop' })}`, 'virtualStoppedDone'),
    virtualCopy: (scope, event) => {
      const t = panelTexts(event?.locale)
      const status = safe(() => virtualRuntime.api?.status?.(), undefined)
      const url = typeof status?.url === 'string' ? status.url : ''
      if (url === '') return { toast: clip(t.virtualNoUrl, 40) }
      return { copy: url, toast: clip(t.virtualCopied, 40) }
    },
    openAgent: (scope, event) => {
      const t = panelTexts(event?.locale)
      const childId = typeof event?.value?.sessionId === 'string' ? event.value.sessionId : ''
      if (childId === '' || childId.length > 256) return { toast: clip(t.actionFailed, 40) }
      if (capsState.openParams) return { open: { page: 'session', params: { sessionId: childId } } }
      return { copy: childId, toast: clip(t.openUnsupported, 40) }
    },
    openOutput: (scope, event) => {
      const t = panelTexts(event?.locale)
      const path = typeof event?.value?.path === 'string' ? event.value.path : ''
      if (path === '' || path.length > 1024) return { toast: clip(t.actionFailed, 40) }
      const sessionId = resolveActionSessionId(ctx, scope)
      if (sessionId === '') return { toast: clip(t.needsSession, 40) }
      const target = openTargetForOutput(ctx, sessionId, path)
      return { open: { page: target.page, params: target.params } }
    },
    boardFilter: (scope, event) => {
      const value = typeof event?.value?.value === 'string' ? event.value.value : ''
      if (!BOARD_FILTERS.includes(value)) return {}
      filters.set(scopeKey(scope), value)
      refreshFeeds(true)
      return { refresh: PANEL_ID }
    },
    projectGuide: (scope, event) => projectAction(scope, event, 'guide'),
    projectRefresh: (scope, event) => projectAction(scope, event, 'refresh'),
    setEnvironment: async (scope, event) => {
      const t = panelTexts(event?.locale)
      const value = typeof event?.value?.value === 'string' ? event.value.value : ''
      const platform = String(readConfig(options.config, 'hostPlatform', process.platform))
      const arch = String(readConfig(options.config, 'hostArch', process.arch))
      if (!availableEnvironments(platform, arch).includes(value)) return { toast: clip(t.actionFailed, 40) }
      const settings = safe(() => ctx.get?.('settings'))
      if (!settings || typeof settings.mutate !== 'function' || typeof settings.describe !== 'function') {
        return { toast: clip(t.actionFailed, 40) }
      }
      const ops = [{ op: 'set', path: ['environment'], value }]
      const shell = String(readConfig(options.config, 'shellExecutable', '') ?? '')
      if (shell !== '') {
        const choices = readConfig(options.config, 'shellChoices', [])
        const current = listOf(choices).find(choice => isRecord(choice) && choice.id === shell)
        const family = value === 'auto'
          ? safe(() => resolveEnvironment('auto', platform, arch), platform === 'win32' ? 'powershell' : 'bash') : value
        if (current && current.family !== family) ops.push({ op: 'set', path: ['shellExecutable'], value: '' })
      }
      try {
        await mutateSettings(settings, SETTINGS_NAMESPACE, ops)
        refreshFeeds(true)
        return { toast: clip(t.envChanged, 40), refresh: PANEL_ID }
      } catch (error) {
        return { toast: clip(String(error?.message ?? error) || t.actionFailed, 40) }
      }
    },
    // The interface switch lives in the same settings namespace as every other Deeper PTC switch.
    interfaceToggle: async (scope, event) => {
      const t = panelTexts(event?.locale)
      const settings = safe(() => ctx.get?.('settings'))
      if (!settings || typeof settings.mutate !== 'function' || typeof settings.describe !== 'function') {
        return { toast: clip(t.actionFailed, 40) }
      }
      const shown = interfaceOf(ctx).shown
      try {
        await mutateSettings(settings, SETTINGS_NAMESPACE, [{ op: 'set', path: ['showCommandSkills'], value: !shown }])
        refreshFeeds(true)
        return { toast: clip(shown ? t.interfaceHidden : t.interfaceShown, 40), refresh: PANEL_ID }
      } catch (error) {
        return { toast: clip(String(error?.message ?? error) || t.actionFailed, 40) }
      }
    },
  }
}

/** Register the Deeper PTC panel on the DSH Go bridge (`ctx.dshGo`). */
export function installDshGoPanel(ctx, options = {}) {
  const logger = options.logger ?? ctx.logger
  const minEmitMs = options.minEmitMs ?? MIN_EMIT_MS
  const fastMs = options.fastMs ?? FAST_MS
  const fallbackMs = options.fallbackMs ?? FALLBACK_MS
  const feeds = new Set()
  const filters = new Map()
  const timingCache = new Map()
  const capsState = { openParams: false }
  capsState.rich = false
  const refreshFeeds = (force = true) => { for (const feed of [...feeds]) feed.request(0, force) }
  const actions = createActions(ctx, options, capsState, refreshFeeds, filters)
  const collect = typeof options.collect === 'function'
    ? options.collect
    : (scope, now) => collectHostSnapshot(ctx, scope, { config: options.config, features: options.features, now, timingCache })

  let hydrating = false
  async function hydrate() {
    if (hydrating) return
    const query = safe(() => ctx.get?.('sessionQuery'))
    if (!query || typeof query.observeSession !== 'function') return
    const pending = new Set()
    for (const feed of feeds) for (const id of feed.missingAgentIds ?? []) if (!timingCache.has(id)) pending.add(id)
    if (pending.size === 0) return
    hydrating = true
    try {
      for (const id of [...pending].slice(0, 20)) {
        let lease
        try {
          lease = await query.observeSession(id, {})
          const timing = lease?.projections?.values?.subagentTiming
          timingCache.set(id, isRecord(timing) ? timing : null)
        } catch { timingCache.set(id, null) }
        finally { safe(() => lease?.[Symbol.dispose]?.()) }
      }
      for (const feed of feeds) feed.request(0)
    } finally { hydrating = false }
  }

  function onSessionEvent(session, event) {
    const type = typeof event?.type === 'string' ? event.type : ''
    if (type === '') return
    const pluginEvent = type.startsWith('plugin:dsh-deeper-ptc/')
    if (!pluginEvent && !RELEVANT_EVENTS.has(type) && !type.startsWith('job/') && !type.startsWith('subagent/')) return
    const sid = typeof session?.id === 'string' ? session.id : ''
    if (sid !== '') timingCache.delete(sid)
    for (const feed of feeds) {
      const match = feed.sessionId !== '' && sid !== '' && feed.sessionId === sid
      if (match || pluginEvent || type.startsWith('job/') || type.startsWith('subagent/') || type === 'turn/start' || type === 'turn/end') {
        feed.request(0)
      }
    }
    if (type.startsWith('subagent/') || type === 'turn/start' || type === 'turn/end') void hydrate()
  }
  function listen(name, handler) {
    if (typeof ctx.on !== 'function') return
    try {
      if (typeof ctx.effect === 'function') ctx.effect(() => ctx.on(name, handler))
      else ctx.on(name, handler)
    } catch { /* optional host service */ }
  }
  listen('session/event', onSessionEvent)
  listen('loader/volatile-update', () => refreshFeeds(false))

  const data = (scope, emit, caps) => {
    const locale = panelLocale(caps?.locale)
    const feed = {
      scope,
      sessionId: '',
      timer: undefined,
      lastAt: 0,
      lastJson: '',
      stopped: false,
      pendingForce: false,
      fast: false,
      missingAgentIds: [],
      request: () => {},
    }
    const schedule = delay => {
      if (feed.stopped) return
      if (feed.timer !== undefined) clearTimeout(feed.timer)
      feed.timer = setTimeout(() => { feed.timer = undefined; run() }, Math.max(0, delay))
      feed.timer?.unref?.()
    }
    const run = (force = false) => {
      if (feed.stopped) return
      try {
        const now = Date.now()
        const raw = collect(scope, now)
        feed.sessionId = typeof raw?.sessionId === 'string' && raw.sessionId !== '' ? raw.sessionId : feed.sessionId
        const filter = filters.get(scopeKey(scope)) ?? 'all'
        const model = buildModel(raw, { locale, now, boardFilter: filter, rich: capsState.rich })
        const dataObject = buildNativeData(model)
        const json = JSON.stringify(dataObject)
        if (force || feed.pendingForce || json !== feed.lastJson) {
          emit(dataObject)
          feed.lastJson = json
          feed.lastAt = now
          feed.pendingForce = false
        }
        feed.fast = model.sleep.wait !== null || model.agents.running > 0 || model.jobs.running > 0 || (model.creative.on && model.virtual.busy)
        feed.missingAgentIds = listOf(raw?.agents).filter(row => row?.timingMissing === true).map(row => String(row.id ?? '')).filter(Boolean)
        schedule(feed.fast ? fastMs : fallbackMs)
        if (feed.missingAgentIds.length > 0) void hydrate()
      } catch (error) {
        logger?.warn?.('Deeper PTC: the DSH Go panel data failed (%s)', error?.message ?? error)
        schedule(fallbackMs)
      }
    }
    feed.request = (delay = 0, force = false) => {
      if (feed.stopped) return
      if (force) feed.pendingForce = true
      schedule(Math.max(delay, minEmitMs - (Date.now() - feed.lastAt)))
    }
    feeds.add(feed)
    run(true)
    return () => {
      feed.stopped = true
      if (feed.timer !== undefined) clearTimeout(feed.timer)
      feeds.delete(feed)
    }
  }
  return ctx.dshGo.panel(PANEL_ID, {
    view: (scope, caps) => {
      capsState.openParams = Array.isArray(caps?.features) && caps.features.includes('open-params')
      capsState.rich = supportsRich(caps)
      return buildView(caps?.locale, { rich: capsState.rich })
    },
    data,
    actions,
  })
}
