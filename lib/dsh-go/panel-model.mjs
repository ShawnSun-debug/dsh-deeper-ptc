// Model and native view data for the DSH Go Deeper PTC panel.
//
// Pure: a host snapshot (gathered by lib/dsh-go/panel.mjs) goes in; the bound data
// object and the static view tree come out. Tests exercise this module with plain
// fixtures, without a host context.

export const PANEL_ID = 'deeper-ptc'
export const BOARD_FILTERS = ['all', 'open', 'claimed', 'done']

const TEXT = {
  zh: {
    panelTitle: 'Deeper PTC',
    notFound: '找不到这个对话，或对话还没有加载。',
    noSession: '从对话详情里打开面板，才能看到这个对话的状态。',
    sessionInferred: '未指定对话，显示最近活跃的 Deeper PTC 对话。',
    otherMode: '当前对话不是 Deeper PTC 模式。下面的执行环境用于之后新建的 Deeper PTC 会话。',
    featureOff: '已在设置中关闭',
    refresh: '刷新',
    state: '状态',
    environment: '执行环境',
    envConfigured: '配置',
    envEffective: '实际',
    envPlatform: '平台',
    envDistribution: 'WSL 发行版',
    envShell: 'Shell',
    envAuto: '自动',
    envChanged: '执行环境已切换',
    envNewSession: '环境修改在新建会话时生效。',
    taskTitle: '任务卡',
    taskNone: '本对话还没有任务卡。',
    taskChecksLabel: '验收',
    taskChecks: '{done}/{total} 项已验收',
    taskGoal: '目标',
    taskConstraint: '要求',
    taskAcceptance: '验收',
    taskContext: '背景',
    taskMore: '另有 {count} 项',
    taskStatus_pending: '待确认',
    taskStatus_confirmed: '已确认',
    taskStatus_done: '已完成',
    taskStatus_dropped: '已放弃',
    taskStatus_wasConfirmed: '待重新确认',
    taskStatus_none: '—',
    sleepOn: '已开启',
    sleepOff: '已关闭',
    phaseOff: '已关闭',
    phaseIdle: '已开启，等待确认卡',
    phaseRunning: '无人值守运行中',
    phaseDone: '运行已结束',
    sleepStart: '开启睡眠',
    sleepStop: '关闭睡眠',
    sleepWaitSeconds: '{seconds} 秒',
    sleepWaitMinutes: '{minutes} 分 {seconds} 秒',
    sleepWaiting: '等待中：{names}（已等 {time}）',
    sleepHintIdle: '任务卡确认后，模型会发睡眠确认卡，你在卡上点开始才会无人值守。',
    sleepHintOff: '适合长程任务：任务卡确认后，模型发确认卡，你点开始后它自行做到验收完成。',
    sleepHintRunning: '正在无人值守运行，达到轮次上限或任务结束时会停下。',
    sleepHintDone: '这次睡眠运行已结束。',
    creativeSwitch: '深度创造模式',
    creativeOn: '已开启',
    creativeOff: '已关闭',
    creativeStart: '开启创造',
    creativeStop: '关闭创造',
    virtualTitle: '虚拟 DSH',
    virtualUrl: '地址',
    virtualRunning: '运行中',
    virtualStopped: '已停止',
    virtualFailed: '启动失败',
    virtualBusy: '启动中…',
    virtualStart: '启动',
    virtualStop: '停止',
    virtualCopy: '复制地址',
    virtualCopied: '地址已复制',
    virtualNoUrl: '虚拟 DSH 还没有地址',
    projectTab: '特点卡片',
    projectNone: '这个工作区还没有特点卡片。',
    projectCount: '{count} 张设定卡 · {records} 张记录卡',
    projectPending: '{count} 个待批准',
    projectItems: '{count} 条',
    projectCardNone: '没有条目',
    projectAccessLinked: '可读 {count} 个工作区',
    projectAccessOnlySelf: '只读本工作区',
    projectGuideFirst: '引导设置',
    projectGuideMore: '继续完善',
    projectRefresh: '刷新卡片',
    projectGuideDone: '已请模型引导设置',
    projectRefreshed: '卡片已刷新',
    boardTitle: '共享看板',
    boardAll: '全部',
    boardOpen: '待领取',
    boardClaimed: '进行中',
    boardDone: '已完成',
    boardFilter: '筛选',
    boardBackground: '背景',
    boardAsk: '要做什么',
    boardAcceptance: '验收',
    boardAssignee: '处理人',
    boardEmpty: '看板上还没有票。',
    boardEmptyFilter: '没有符合条件的票。',
    boardUnavailable: '这个对话没有可用的共享看板。',
    boardOff: '共享看板已在设置中关闭。',
    agentsTitle: '子代理',
    agentsEmpty: '没有子代理。',
    agentsMore: '另有 {count} 个',
    agentRunning: '运行中',
    agentCompleted: '已完成',
    agentIdle: '空闲',
    agentExternal: '外部',
    modeOneShot: '一次性',
    modeContinuable: '可持续',
    modeExternal: '外部',
    modeUnknown: '未知',
    durationSeconds: '{s} 秒',
    durationMinutes: '{m} 分 {s} 秒',
    durationHours: '{h} 小时 {m} 分',
    openUnsupported: '当前 App 不支持直接打开，已复制',
    jobsTitle: '后台任务',
    jobsEmpty: '没有后台任务。',
    jobsMore: '另有 {count} 个',
    jobRunning: '运行中',
    jobStopping: '停止中',
    jobCompleted: '已完成',
    jobKilled: '已取消',
    jobFailed: '失败',
    jobEnded: '已结束',
    outputsTitle: '输出文件',
    outputsEmpty: '本会话暂无输出文件。',
    outputsMore: '另有 {count} 个',
    outputPresented: '已交付',
    outputTurn: '第 {turn} 轮',
    toolsSection: '工具状态',
    interfaceSection: '命令与技能',
    interfaceOn: '显示中',
    interfaceOff: '已隐藏',
    interfaceHint: '关闭后，Deeper PTC 的命令与技能不再出现在网页和 App 的列表里；模型仍能使用这些技能，面板与卡片按钮照常工作。',
    interfaceShow: '显示命令与技能',
    interfaceHide: '隐藏命令与技能',
    interfaceShown: '已恢复显示',
    interfaceHidden: '已隐藏命令与技能',
    toolsOk: '正常',
    toolFailures: '工具适配提醒（{count}）',
    toolFailureHint: '以下外部工具调用失败，可能不兼容，已在本对话禁用。',
    toolReset: '重载',
    metricTask: '任务',
    metricBoard: '看板',
    metricAgents: '子代理',
    metricJobs: '后台',
    actionFailed: '操作没有成功',
    noAgent: '当前对话没有运行中的智能体',
    needsSession: '需要打开一个对话',
    sleepOnDone: '已开启深度睡眠',
    sleepOffDone: '已关闭深度睡眠',
    creativeOnDone: '已开启创造模式',
    creativeOffDone: '已关闭创造模式',
    virtualStarted: '正在启动虚拟 DSH',
    virtualStoppedDone: '已停止虚拟 DSH',
    toolsResetDone: '已重载工具状态',
    overviewTitle: '运行总览',
    overviewCaption: 'DSH Go · 实时状态',
    overviewActive: '运行中',
    overviewIdle: '空闲',
    autoTitle: '自动迭代',
    autoSubtitle: '深度睡眠续跑',
    autoRoundBudget: '轮次预算',
    autoRounds: '轮',
    autoWaitLimit: '等待上限',
    autoMinutes: '分钟',
    autoRoundsDone: '已自动续跑',
    autoStepRun: '本轮运行',
    autoStepContinue: '自动续跑',
    taskItemsFold: '任务条目（{count}）',
    projectCardsFold: '卡片（{count}）',
    boardTicketsFold: '票（{count}）',
    agentsFold: '子代理（{count}）',
    jobsFold: '任务（{count}）',
    outputsFold: '文件（{count}）',
    toolsFold: '工具（{count}）',
    listMore: '另有 {count} 项',
  },
  en: {
    panelTitle: 'Deeper PTC',
    notFound: 'This conversation cannot be found or is not loaded yet.',
    noSession: 'Open the panel from a conversation to see its Deeper PTC state.',
    sessionInferred: 'No conversation was specified; showing the most recent active Deeper PTC conversation.',
    otherMode: 'This conversation is not in Deeper PTC mode. The environment here applies to new Deeper PTC sessions.',
    featureOff: 'Off in settings',
    refresh: 'Refresh',
    state: 'State',
    environment: 'Execution environment',
    envConfigured: 'Configured',
    envEffective: 'Effective',
    envPlatform: 'Platform',
    envDistribution: 'WSL distribution',
    envShell: 'Shell',
    envAuto: 'Auto',
    envChanged: 'Environment changed',
    envNewSession: 'Environment changes apply to new sessions.',
    taskTitle: 'Task card',
    taskNone: 'No task card in this conversation yet.',
    taskChecksLabel: 'Checks',
    taskChecks: '{done}/{total} accepted',
    taskGoal: 'Goal',
    taskConstraint: 'Requirement',
    taskAcceptance: 'Acceptance',
    taskContext: 'Context',
    taskMore: '{count} more items',
    taskStatus_pending: 'Awaiting confirmation',
    taskStatus_confirmed: 'Confirmed',
    taskStatus_done: 'Done',
    taskStatus_dropped: 'Dropped',
    taskStatus_wasConfirmed: 'Needs reconfirmation',
    taskStatus_none: '—',
    sleepOn: 'On',
    sleepOff: 'Off',
    phaseOff: 'Off',
    phaseIdle: 'On, waiting for the sleep card',
    phaseRunning: 'Unattended run in progress',
    phaseDone: 'Run ended',
    sleepStart: 'Turn on sleep',
    sleepStop: 'Turn off sleep',
    sleepWaitSeconds: '{seconds}s',
    sleepWaitMinutes: '{minutes}m {seconds}s',
    sleepWaiting: 'Waiting for {names} ({time})',
    sleepHintIdle: 'Once the task card is confirmed the model posts a sleep card; press Start there to run unattended.',
    sleepHintOff: 'For long-running work: after the task card is confirmed, press Start on the sleep card to let it finish the acceptance on its own.',
    sleepHintRunning: 'Running unattended; it stops at the round limit or when the task ends.',
    sleepHintDone: 'This sleep run has ended.',
    creativeSwitch: 'Deep creative mode',
    creativeOn: 'On',
    creativeOff: 'Off',
    creativeStart: 'Enable creative',
    creativeStop: 'Disable creative',
    virtualTitle: 'Virtual DSH',
    virtualUrl: 'Address',
    virtualRunning: 'Running',
    virtualStopped: 'Stopped',
    virtualFailed: 'Failed to start',
    virtualBusy: 'Starting…',
    virtualStart: 'Start',
    virtualStop: 'Stop',
    virtualCopy: 'Copy address',
    virtualCopied: 'Address copied',
    virtualNoUrl: 'The virtual DSH has no address yet',
    projectTab: 'Project cards',
    projectNone: 'No project cards in this workspace yet.',
    projectCount: '{count} setting cards · {records} model records',
    projectPending: '{count} waiting for approval',
    projectItems: '{count} items',
    projectCardNone: 'No items',
    projectAccessLinked: '{count} linked workspaces',
    projectAccessOnlySelf: 'Only this workspace',
    projectGuideFirst: 'Guide setup',
    projectGuideMore: 'Continue setup',
    projectRefresh: 'Refresh cards',
    projectGuideDone: 'Asked the model to guide setup',
    projectRefreshed: 'Cards refreshed',
    boardTitle: 'Shared board',
    boardAll: 'All',
    boardOpen: 'Open',
    boardClaimed: 'Claimed',
    boardDone: 'Done',
    boardFilter: 'Filter',
    boardBackground: 'Background',
    boardAsk: 'Ask',
    boardAcceptance: 'Acceptance',
    boardAssignee: 'Assignee',
    boardEmpty: 'No tickets on the board yet.',
    boardEmptyFilter: 'No tickets match this filter.',
    boardUnavailable: 'This conversation has no shared board available.',
    boardOff: 'The shared board is off in settings.',
    agentsTitle: 'Subagents',
    agentsEmpty: 'No subagents.',
    agentsMore: '{count} more',
    agentRunning: 'Running',
    agentCompleted: 'Completed',
    agentIdle: 'Idle',
    agentExternal: 'External',
    modeOneShot: 'One-shot',
    modeContinuable: 'Continuable',
    modeExternal: 'External',
    modeUnknown: 'Unknown',
    durationSeconds: '{s}s',
    durationMinutes: '{m}m {s}s',
    durationHours: '{h}h {m}m',
    openUnsupported: 'This app cannot open it; copied instead',
    jobsTitle: 'Background jobs',
    jobsEmpty: 'No background jobs.',
    jobsMore: '{count} more',
    jobRunning: 'Running',
    jobStopping: 'Stopping',
    jobCompleted: 'Completed',
    jobKilled: 'Canceled',
    jobFailed: 'Failed',
    jobEnded: 'Ended',
    outputsTitle: 'Output files',
    outputsEmpty: 'No output files in this conversation yet.',
    outputsMore: '{count} more',
    outputPresented: 'Presented',
    outputTurn: 'Turn {turn}',
    toolsSection: 'Tool state',
    interfaceSection: 'Commands & skills',
    interfaceOn: 'Shown',
    interfaceOff: 'Hidden',
    interfaceHint: 'Off hides Deeper PTC commands and skills from the web and app lists. The model keeps the skills, and the panel and card buttons keep working.',
    interfaceShow: 'Show commands & skills',
    interfaceHide: 'Hide commands & skills',
    interfaceShown: 'Commands and skills shown again',
    interfaceHidden: 'Commands and skills hidden',
    toolsOk: 'OK',
    toolFailures: 'Tool compatibility ({count})',
    toolFailureHint: 'These external tools failed and may be incompatible; they are disabled in this conversation.',
    toolReset: 'Reload',
    metricTask: 'Task',
    metricBoard: 'Board',
    metricAgents: 'Subagents',
    metricJobs: 'Jobs',
    actionFailed: 'That did not work',
    noAgent: 'This conversation has no running agent',
    needsSession: 'Open a conversation first',
    sleepOnDone: 'Deep sleep is on',
    sleepOffDone: 'Deep sleep is off',
    creativeOnDone: 'Creative mode is on',
    creativeOffDone: 'Creative mode is off',
    virtualStarted: 'Starting the virtual DSH',
    virtualStoppedDone: 'Virtual DSH stopped',
    toolsResetDone: 'Tool states reloaded',
    overviewTitle: 'Overview',
    overviewCaption: 'DSH Go · Live state',
    overviewActive: 'Active',
    overviewIdle: 'Idle',
    autoTitle: 'Auto-iteration',
    autoSubtitle: 'Deep sleep continuation',
    autoRoundBudget: 'Round budget',
    autoRounds: 'rounds',
    autoWaitLimit: 'Wait limit',
    autoMinutes: 'min',
    autoRoundsDone: 'Auto-continued',
    autoStepRun: 'This run',
    autoStepContinue: 'Auto-continue',
    taskItemsFold: 'Task items ({count})',
    projectCardsFold: 'Cards ({count})',
    boardTicketsFold: 'Tickets ({count})',
    agentsFold: 'Subagents ({count})',
    jobsFold: 'Jobs ({count})',
    outputsFold: 'Files ({count})',
    toolsFold: 'Tools ({count})',
    listMore: '{count} more',
  },
}

const ENV_LABELS = { 'fl-bash': 'fl_bash', wsl: 'WSL', powershell: 'PowerShell', zsh: 'Zsh', bash: 'Bash' }
const PHASES = ['off', 'idle', 'running', 'done']
const TASK_STATUSES = ['none', 'pending', 'confirmed', 'was-confirmed', 'done', 'dropped']
const VIRTUAL_BUSY = ['preparing', 'installing', 'adding package', 'starting', 'restarting', 'stopping']
const AGENT_STATES = ['running', 'completed', 'idle', 'external']
const JOB_STATES = ['running', 'stopping', 'completed', 'killed', 'failed', 'ended']
const LIVE_JOBS = ['running', 'stopping']

export function panelLocale(value) {
  return String(value ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh'
}

export function panelTexts(locale) {
  return TEXT[panelLocale(locale)]
}

export function clip(value, max) {
  const text = String(value ?? '').replace(/\s+/gu, ' ').trim()
  if (max === undefined || max < 1 || text.length <= max) return text
  return text.slice(0, max - 1) + '…'
}

function fill(template, values) {
  return String(template).replace(/\{(\w+)\}/gu, (_, key) => (values[key] === undefined ? '' : String(values[key])))
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const listOf = value => (Array.isArray(value) ? value : [])
const textOf = value => (typeof value === 'string' ? value : '')
const fileName = path => String(path ?? '').split(/[\\/]/u).filter(Boolean).at(-1) ?? String(path ?? '')

function featureFlags(source) {
  const flags = {}
  for (const name of ['deepSleep', 'creativeMode', 'virtualDsh', 'projectCards', 'sharedBoard', 'taskSystem']) {
    flags[name] = !(isRecord(source) && source[name] === false)
  }
  return flags
}

function normalizeEnvironment(raw) {
  const source = isRecord(raw) ? raw : {}
  const configured = textOf(source.configured) || 'auto'
  return {
    platform: textOf(source.platform) || 'unknown',
    arch: textOf(source.arch) || 'unknown',
    configured,
    effective: textOf(source.effective) || configured,
    distribution: textOf(source.distribution),
    shell: textOf(source.shell),
    choices: listOf(source.choices).filter(choice => typeof choice === 'string' && choice !== ''),
    switchable: source.switchable === true,
  }
}

function normalizeTask(raw) {
  const state = isRecord(raw) ? raw : {}
  const status = TASK_STATUSES.includes(state.status)
    ? state.status
    : isRecord(state.draft) ? 'pending' : listOf(state.versions).length > 0 ? 'confirmed' : 'none'
  const versions = listOf(state.versions)
  const current = state.current !== undefined && state.current !== null
    ? versions.find(version => version?.v === state.current) || versions.at(-1)
    : versions.at(-1)
  // While a draft waits for confirmation it is the task the user is looking at,
  // not the previous confirmed version; its items carry no completion marks yet.
  const draft = status === 'pending' && isRecord(state.draft) ? state.draft : undefined
  const source = draft !== undefined ? listOf(draft.items) : listOf(current?.items)
  const progress = isRecord(state.progress) ? state.progress : {}
  const items = source.filter(isRecord).map(item => {
    const mark = draft === undefined && item.id !== undefined ? progress[item.id] : undefined
    const evidence = isRecord(mark) && typeof mark.evidence === 'string' ? clip(mark.evidence, 80) : ''
    return {
      id: textOf(item.id),
      section: textOf(item.section),
      text: clip(item.text, 140),
      done: Boolean(mark),
      evidence,
    }
  })
  const done = items.filter(item => item.done).length
  const rounds = Number.isFinite(state.rounds) && state.rounds >= 0 ? Math.floor(state.rounds) : 0
  return { status, items, done, total: items.length, rounds }
}

function normalizeSleep(raw) {
  const state = isRecord(raw) ? raw : {}
  const phase = PHASES.includes(state.phase) ? state.phase : state.on === true ? 'idle' : 'off'
  const waitSource = isRecord(state.wait) && Array.isArray(state.wait.names) ? state.wait : undefined
  const names = waitSource === undefined ? []
    : waitSource.names.filter(name => typeof name === 'string' && name.trim() !== '').map(name => clip(name, 60)).slice(0, 8)
  const wait = names.length > 0 && Number.isFinite(waitSource.at)
    ? { names, at: waitSource.at, seconds: 0 }
    : null
  const runSource = isRecord(state.run) ? state.run : undefined
  const run = runSource === undefined ? null : {
    roundBudget: Number.isFinite(runSource.roundBudget) ? Math.floor(runSource.roundBudget) : undefined,
    waitMinutes: Number.isFinite(runSource.waitMinutes) ? Math.floor(runSource.waitMinutes) : undefined,
  }
  return { on: state.on === true, phase, wait, run }
}

function normalizeVirtual(raw) {
  const source = isRecord(raw) ? raw : {}
  const status = isRecord(source.status) ? source.status : source
  const state = textOf(status.state) || 'stopped'
  return {
    state,
    url: textOf(status.url),
    error: clip(status.error, 160),
    running: state === 'running',
    busy: VIRTUAL_BUSY.includes(state),
  }
}

function pathKey(path) {
  const text = String(path ?? '').replace(/[\\/]+$/u, '')
  return /^[A-Za-z]:|\\/u.test(text) ? text.replace(/\//gu, '\\').toLowerCase() : text
}

function normalizeFamily(raw) {
  if (!isRecord(raw) || !Array.isArray(raw.nodes)) return null
  const nodes = raw.nodes.filter(isRecord).map(node => ({
    path: textOf(node.path),
    parent: node.parent === null || node.parent === undefined ? null : textOf(node.parent),
  }))
  const self = textOf(raw.self)
  if (self === '') return null
  return { self, nodes }
}

function normalizeAccess(raw) {
  const source = isRecord(raw) ? raw : {}
  return {
    include: listOf(source.include).filter(item => typeof item === 'string'),
    exclude: listOf(source.exclude).filter(item => typeof item === 'string'),
    noChildren: source.noChildren === true,
  }
}

function readableWorkspaces(family, access) {
  if (family === null) return undefined
  const byKey = new Map(family.nodes.map(node => [pathKey(node.path), node]))
  const self = byKey.get(pathKey(family.self))
  if (self === undefined) return undefined
  const parentOf = node => (node?.parent === null || node?.parent === undefined ? undefined : byKey.get(pathKey(node.parent)))
  const nested = node => {
    for (let cursor = parentOf(node), depth = 0; cursor && depth < 64; cursor = parentOf(cursor), depth++) if (cursor === self) return true
    return false
  }
  const listed = (list, node) => list.some(path => pathKey(path) === pathKey(node.path))
  const reads = node => node === self || ((nested(node) && !access.noChildren)
    ? !listed(access.exclude, node) : listed(access.include, node))
  return family.nodes.filter(node => node !== self && reads(node)).length
}

function normalizeProject(raw) {
  const state = isRecord(raw) ? raw : {}
  const cards = listOf(state.cards).filter(isRecord).map(card => ({
    id: textOf(card.id),
    kind: textOf(card.kind) || 'setting',
    title: clip(card.title || card.id, 70),
    items: listOf(card.items).filter(isRecord).map(item => ({
      id: textOf(item.id),
      text: clip(item.text, 90),
    })),
  }))
  const family = normalizeFamily(state.family)
  return {
    cards,
    pending: listOf(state.proposals).length,
    settings: cards.filter(card => card.kind === 'setting').length,
    linked: readableWorkspaces(family, normalizeAccess(state.access)),
  }
}

function normalizeCounts(raw) {
  const source = isRecord(raw) ? raw : {}
  const count = value => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
  return { all: count(source.all), open: count(source.open), claimed: count(source.claimed), done: count(source.done) }
}

function normalizeBoard(raw, filter) {
  const state = isRecord(raw) ? raw : {}
  const available = state.available === true
  const tickets = listOf(state.tickets).filter(isRecord).map(ticket => ({
    id: textOf(ticket.id),
    title: clip(ticket.title || ticket.id, 90),
    status: ['open', 'claimed', 'done'].includes(ticket.status) ? ticket.status : 'open',
    background: clip(ticket.background, 80),
    ask: clip(ticket.ask, 100),
    acceptance: clip(ticket.acceptance, 80),
    assignee: clip(ticket.assignee?.title || ticket.assignee?.sessionId || '', 40),
  }))
  return {
    available,
    filter: BOARD_FILTERS.includes(filter) ? filter : 'all',
    counts: normalizeCounts(state.counts),
    tickets,
  }
}

function normalizeAgents(raw) {
  const rows = listOf(raw).filter(isRecord).map(entry => ({
    id: textOf(entry.id),
    label: clip(entry.label || entry.name || entry.id, 56),
    mode: textOf(entry.mode) || 'unknown',
    state: AGENT_STATES.includes(entry.state) ? entry.state : 'idle',
    durationMs: Number.isFinite(entry.durationMs) && entry.durationMs >= 0 ? Math.floor(entry.durationMs) : undefined,
  }))
  return { rows, total: rows.length, running: rows.filter(row => row.state === 'running').length }
}

function normalizeJobs(raw) {
  const rows = listOf(raw).filter(isRecord).map(job => ({
    id: textOf(job.id),
    label: clip(job.label || job.kind || job.id, 80),
    kind: textOf(job.kind),
    status: JOB_STATES.includes(job.status) ? job.status : 'ended',
    detail: clip(job.detail, 100),
    progress: typeof job.progress === 'string' ? clip(job.progress, 60) : '',
    startedAt: Number.isFinite(job.startedAt) ? job.startedAt : 0,
    finishedAt: Number.isFinite(job.finishedAt) ? job.finishedAt : 0,
  }))
  rows.sort((a, b) => {
    const rank = JOB_RANK(a) - JOB_RANK(b)
    if (rank !== 0) return rank
    return LIVE_JOBS.includes(a.status) ? a.startedAt - b.startedAt : b.finishedAt - a.finishedAt
  })
  return {
    rows,
    total: rows.length,
    running: rows.filter(row => LIVE_JOBS.includes(row.status)).length,
    completed: rows.filter(row => row.status === 'completed').length,
    failed: rows.filter(row => row.status === 'failed').length,
  }
}

const JOB_RANK = job => (LIVE_JOBS.includes(job.status) ? 0 : 1)

function normalizeOutputs(raw) {
  const rows = listOf(raw).filter(isRecord).map(output => ({
    path: textOf(output.path),
    kind: output.kind === 'presented' ? 'presented' : 'produced',
    turn: Number.isFinite(output.turn) ? output.turn : 0,
  })).filter(output => output.path !== '')
  return { rows, total: rows.length }
}

function normalizeTools(raw) {
  const state = isRecord(raw) ? raw : {}
  const reported = isRecord(state.report) && Array.isArray(state.report.tools) ? state.report.tools : undefined
  const source = reported ?? listOf(state.blocked)
  const failures = source.filter(isRecord).map(row => ({
    name: clip(row.name, 80),
    provider: clip(row.provider ?? row.kind, 44),
  })).filter(row => row.name !== '')
  return { failures, total: failures.length }
}

export function buildModel(raw, options = {}) {
  const texts = panelTexts(options.locale)
  const source = isRecord(raw) ? raw : {}
  const sessionId = textOf(source.sessionId)
  const found = source.found === true
  const preset = textOf(source.preset)
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const sleep = normalizeSleep(source.sleep)
  if (sleep.wait !== null) sleep.wait.seconds = Math.max(0, Math.floor((now - sleep.wait.at) / 1000))
  return {
    texts,
    sessionId,
    found,
    inferred: source.inferred === true,
    rich: options.rich === true,
    deep: found && preset === 'deeper-ptc',
    features: featureFlags(source.features),
    environment: normalizeEnvironment(source.environment),
    task: normalizeTask(source.task),
    sleep,
    creative: { on: source.creative?.on === true, subagent: source.creative?.subagent === true },
    virtual: normalizeVirtual(source.virtual),
    project: normalizeProject(source.project),
    board: normalizeBoard(source.board, options.boardFilter),
    agents: normalizeAgents(source.agents),
    jobs: normalizeJobs(source.jobs),
    outputs: normalizeOutputs(source.outputs),
    tools: normalizeTools(source.tools),
    interface: { shown: source.interface?.shown !== false },
  }
}

function envLabel(value, t) {
  const name = String(value ?? 'auto')
  if (name === 'auto') return t.envAuto
  return ENV_LABELS[name] ?? clip(name, 24)
}

function taskStatusLabel(status, t) {
  const key = status === 'was-confirmed' ? 'taskStatus_wasConfirmed' : 'taskStatus_' + status
  return t[key] ?? t.taskStatus_none
}

function taskTone(status) {
  if (status === 'pending') return 'warn'
  if (status === 'confirmed') return 'info'
  if (status === 'done') return 'good'
  return 'muted'
}

function sectionLabel(section, t) {
  if (section === 'goal') return t.taskGoal
  if (section === 'constraint') return t.taskConstraint
  if (section === 'acceptance') return t.taskAcceptance
  if (section === 'context') return t.taskContext
  return ''
}

function phaseLabel(phase, t) {
  if (phase === 'running') return t.phaseRunning
  if (phase === 'idle') return t.phaseIdle
  if (phase === 'done') return t.phaseDone
  return t.phaseOff
}

function sleepHint(sleep, t) {
  if (sleep.phase === 'running') return t.sleepHintRunning
  if (sleep.phase === 'done') return t.sleepHintDone
  if (sleep.on) return t.sleepHintIdle
  return t.sleepHintOff
}

function waitTimeText(seconds, t) {
  if (seconds < 60) return fill(t.sleepWaitSeconds, { seconds })
  return fill(t.sleepWaitMinutes, { minutes: Math.floor(seconds / 60), seconds: seconds % 60 })
}

function durationText(ms, t) {
  const total = Math.floor(Math.max(0, ms) / 1000)
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
  if (h > 0) return fill(t.durationHours, { h, m })
  if (total >= 60) return fill(t.durationMinutes, { m, s })
  return fill(t.durationSeconds, { s })
}

function modeLabel(mode, t) {
  if (mode === 'one-shot') return t.modeOneShot
  if (mode === 'continuable') return t.modeContinuable
  if (mode === 'external') return t.modeExternal
  return t.modeUnknown
}

function virtualLabel(virtual, t) {
  if (virtual.running) return t.virtualRunning
  if (virtual.state === 'failed') return t.virtualFailed
  if (virtual.busy) return t.virtualBusy
  return t.virtualStopped
}

function agentLabel(state, t) {
  if (state === 'running') return t.agentRunning
  if (state === 'completed') return t.agentCompleted
  if (state === 'external') return t.agentExternal
  return t.agentIdle
}

function agentTone(state) {
  if (state === 'running') return 'info'
  if (state === 'completed') return 'good'
  return 'muted'
}

function jobLabel(status, t) {
  if (status === 'running') return t.jobRunning
  if (status === 'stopping') return t.jobStopping
  if (status === 'completed') return t.jobCompleted
  if (status === 'failed') return t.jobFailed
  if (status === 'killed') return t.jobKilled
  return t.jobEnded
}

function jobTone(status) {
  if (status === 'running') return 'info'
  if (status === 'stopping') return 'warn'
  if (status === 'completed') return 'good'
  if (status === 'failed') return 'bad'
  return 'muted'
}

function boardTone(status) {
  if (status === 'claimed') return 'warn'
  if (status === 'done') return 'good'
  return 'info'
}

function boardLabel(status, t) {
  if (status === 'claimed') return t.boardClaimed
  if (status === 'done') return t.boardDone
  if (status === 'all') return t.boardAll
  return t.boardOpen
}

const metric = (label, value, tone) => ({ type: 'metric', label, value, ...(tone && tone !== 'muted' ? { tone } : {}) })
const muted = (text, caption = false) => ({ type: 'text', text, tone: 'muted', ...(caption ? { style: { size: 'caption' } } : {}) })
const heading = text => ({ type: 'text', text })
const more = (template, count) => ({ type: 'text', text: fill(template, { count }), tone: 'muted', style: { size: 'caption' } })
const card = (children, style = { card: 'surface', padding: 'M', gap: 'S' }) => ({ type: 'stack', style, children })
const badge = (text, tone) => ({ type: 'badge', text, tone })
const spannedNote = (title, detail) => ({
  type: 'text',
  text: `${title} · ${detail}`,
  style: { size: 'caption' },
  spans: [
    { text: title, weight: 'semibold', color: 'accent' },
    { text: ` · ${detail}`, color: 'gray' },
  ],
})

function sectionTitle(text, tone) {
  const title = { type: 'text', text, style: { size: 'subtitle', weight: 'semibold' } }
  return tone === undefined ? title : { type: 'row', style: { gap: 'S' }, children: [title, badge(tone.text, tone.tone)] }
}

function sectionNodes(model, title, children, tone, cardKind = 'surface') {
  if (!model.rich) return [heading(title), ...children]
  return [card([sectionTitle(title, tone), ...children], { card: cardKind, padding: 'M', gap: 'S' })]
}

function emptyNode(model, title, message, icon) {
  if (!model.rich) return muted(message ?? title)
  return { type: 'emptyState', title: clip(title, 40), ...(message ? { message: clip(message, 120) } : {}), icon }
}

function collapsible(label, children, expanded) {
  return { type: 'collapsible', label, expanded, children }
}

function autoRows(model, t) {
  const rows = [[t.state, phaseLabel(model.sleep.phase, t)]]
  const run = model.sleep.run
  if (run !== null && run.roundBudget !== undefined) rows.push([t.autoRoundBudget, `${run.roundBudget} ${t.autoRounds}`])
  if (run !== null && run.waitMinutes !== undefined) rows.push([t.autoWaitLimit, `${run.waitMinutes} ${t.autoMinutes}`])
  if (model.task.rounds > 0) rows.push([t.autoRoundsDone, `${model.task.rounds} ${t.autoRounds}`])
  return rows
}

function headerNodes(model) {
  const t = model.texts
  if (!model.found) return [{ type: 'callout', text: model.sessionId ? t.notFound : t.noSession, tone: 'warn' }]
  if (!model.deep) return [{ type: 'callout', text: t.otherMode, tone: 'info' }]
  const task = model.task
  const taskValue = task.total > 0 ? `${task.done}/${task.total}` : taskStatusLabel(task.status, t)
  const boardValue = model.board.available ? String(model.board.counts.open + model.board.counts.claimed) : '—'
  const agentsValue = model.agents.total > 0 ? `${model.agents.running}/${model.agents.total}` : '0'
  const jobsValue = model.jobs.total > 0 ? `${model.jobs.running}/${model.jobs.total}` : '0'
  const metrics = [
    metric(t.metricTask, taskValue, taskTone(task.status)),
    metric(t.metricBoard, boardValue, model.board.available ? 'info' : 'muted'),
    metric(t.metricAgents, agentsValue, model.agents.running > 0 ? 'info' : 'muted'),
    metric(t.metricJobs, jobsValue, model.jobs.running > 0 ? 'info' : 'muted'),
  ]
  if (!model.rich) {
    const nodes = []
    if (model.inferred) nodes.push(muted(t.sessionInferred))
    nodes.push({ type: 'row', children: metrics })
    return nodes
  }
  const active = model.sleep.phase === 'running' || model.agents.running > 0 || model.jobs.running > 0
  const titleBlock = {
    type: 'stack',
    style: { gap: 'S' },
    children: [
      { type: 'row', style: { gap: 'S' }, children: [
        { type: 'text', text: t.overviewTitle, style: { size: 'title', weight: 'bold' } },
        badge(active ? t.overviewActive : t.overviewIdle, active ? 'info' : 'muted'),
      ] },
      muted(t.overviewCaption, true),
    ],
  }
  const children = [{ type: 'row', style: { gap: 'S' }, children: [
    { type: 'avatar', src: 'asset:icon.jpg', alt: t.panelTitle },
    titleBlock,
  ] }]
  if (model.inferred) children.push(muted(t.sessionInferred, true))
  children.push({ type: 'grid', columns: 2, children: metrics })
  children.push({ type: 'actions', items: [{ label: t.refresh, action: 'refresh', icon: 'refresh' }] })
  return [card(children, { card: 'tinted', padding: 'M', gap: 'S', dividers: true })]
}

function environmentNodes(model) {
  const t = model.texts
  const env = model.environment
  const children = []
  if (env.switchable && env.choices.length > 0) {
    children.push({ type: 'options', id: 'setEnvironment', options: env.choices.map(value => ({ label: envLabel(value, t), value })), selected: env.configured })
  }
  const rows = [
    [t.envConfigured, envLabel(env.configured, t)],
    [t.envEffective, envLabel(env.effective, t)],
    [t.envPlatform, clip(`${env.platform} ${env.arch}`, 40)],
  ]
  if (env.distribution) rows.push([t.envDistribution, clip(env.distribution, 60)])
  if (env.shell) rows.push([t.envShell, clip(env.shell, 80)])
  children.push({ type: 'keyValue', items: rows })
  if (model.deep) children.push(muted(t.envNewSession, true))
  return sectionNodes(model, t.environment, children, { text: envLabel(env.effective, t), tone: 'info' }, 'outlined')
}

function taskNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  if (!model.features.taskSystem) {
    return sectionNodes(model, t.taskTitle, [emptyNode(model, t.featureOff, undefined, 'todo')], { text: t.featureOff, tone: 'muted' })
  }
  const task = model.task
  if (task.status === 'none' || (task.items.length === 0 && task.status !== 'pending')) {
    return sectionNodes(model, t.taskTitle, [emptyNode(model, t.taskNone, undefined, 'todo')], { text: taskStatusLabel(task.status, t), tone: taskTone(task.status) })
  }
  const children = []
  const rows = [[t.state, taskStatusLabel(task.status, t)]]
  if (task.total > 0) rows.push([t.taskChecksLabel, fill(t.taskChecks, { done: task.done, total: task.total })])
  if (model.rich) {
    const ring = task.total > 0 ? { type: 'progress', shape: 'ring', value: task.done, max: task.total, label: t.taskChecksLabel, caption: fill(t.taskChecks, { done: task.done, total: task.total }), tone: task.done === task.total ? 'good' : 'info' } : null
    children.push({ type: 'row', style: { gap: 'M' }, children: ring === null ? [{ type: 'keyValue', items: rows }] : [ring, { type: 'stack', style: { gap: 'S' }, children: [{ type: 'keyValue', items: rows }] }] })
  } else {
    children.push({ type: 'keyValue', items: rows })
  }
  if (task.items.length > 0) {
    const limit = model.rich ? 9 : 10
    const list = { type: 'list', items: task.items.slice(0, limit).map(item => ({
      title: clip(item.id ? `${item.id} ${item.text}` : item.text, 80),
      ...(item.evidence ? { subtitle: item.evidence } : {}),
      trailing: (item.done ? '✓ ' : '') + sectionLabel(item.section, t),
      tone: item.done ? 'good' : 'muted',
    })) }
    const extra = task.items.length > limit ? [more(t.taskMore, task.items.length - limit)] : []
    if (model.rich) children.push(collapsible(fill(t.taskItemsFold, { count: task.total }), [list, ...extra], task.total <= 5))
    else children.push(list, ...extra)
  }
  return sectionNodes(model, t.taskTitle, children, { text: taskStatusLabel(task.status, t), tone: taskTone(task.status) })
}

function sleepNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  if (!model.features.deepSleep) {
    return sectionNodes(model, t.autoTitle, [emptyNode(model, t.featureOff, undefined, 'pause')], { text: t.featureOff, tone: 'muted' })
  }
  const sleep = model.sleep
  const hint = sleepHint(sleep, t)
  const children = model.rich
    ? [spannedNote(t.autoSubtitle, hint)]
    : [muted(t.autoSubtitle), { type: 'keyValue', items: autoRows(model, t) }]
  if (model.rich && sleep.on) {
    children.push({ type: 'steps', items: [
      { label: t.sleepOn, status: 'done' },
      { label: t.autoStepRun, status: sleep.phase === 'running' ? 'current' : sleep.phase === 'done' ? 'done' : 'todo' },
      { label: t.autoStepContinue, status: model.task.rounds > 0 ? 'done' : 'todo' },
    ] })
  }
  if (model.rich) {
    const rows = autoRows(model, t).filter(([label]) => label !== t.state)
    if (rows.length > 0) children.push({ type: 'keyValue', items: rows })
  }
  if (sleep.wait !== null) {
    children.push({ type: 'callout', text: fill(t.sleepWaiting, { names: clip(sleep.wait.names.join(', '), 80), time: waitTimeText(sleep.wait.seconds, t) }), tone: 'warn' })
  } else if (!model.rich) {
    children.push(muted(hint))
  }
  children.push({ type: 'actions', items: [{
    label: sleep.on ? t.sleepStop : t.sleepStart,
    action: sleep.on ? 'sleepOff' : 'sleepOn',
    icon: sleep.on ? 'pause' : 'play',
  }] })
  return sectionNodes(model, t.autoTitle, children, { text: phaseLabel(sleep.phase, t), tone: sleep.phase === 'running' ? 'warn' : sleep.phase === 'done' ? 'good' : sleep.on ? 'info' : 'muted' })
}

function creativeNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const creative = model.creative
  if (creative.subagent) return []
  if (!model.features.creativeMode) {
    return sectionNodes(model, t.creativeSwitch, [emptyNode(model, t.featureOff, undefined, 'sparkle')], { text: t.featureOff, tone: 'muted' })
  }
  const children = [{ type: 'keyValue', items: [[t.state, creative.on ? t.creativeOn : t.creativeOff]] }]
  children.push({ type: 'actions', items: [{
    label: creative.on ? t.creativeStop : t.creativeStart,
    action: creative.on ? 'creativeOff' : 'creativeOn',
    icon: creative.on ? 'pause' : 'play',
  }] })
  if (creative.on && model.features.virtualDsh) {
    const virtual = model.virtual
    const virtualChildren = [{ type: 'keyValue', items: [[t.state, virtualLabel(virtual, t)], ...(virtual.url ? [[t.virtualUrl, clip(virtual.url, 80)]] : [])] }]
    if (virtual.error) virtualChildren.push(muted(clip(virtual.error, 120)))
    const actions = []
    if (virtual.running) {
      actions.push({ label: t.virtualStop, action: 'virtualStop', icon: 'stop' })
      if (virtual.url) actions.push({ label: t.virtualCopy, action: 'virtualCopy', icon: 'copy' })
    } else if (virtual.busy) {
      if (virtual.state !== 'stopping') actions.push({ label: t.virtualStop, action: 'virtualStop', icon: 'stop' })
    } else {
      actions.push({ label: t.virtualStart, action: 'virtualStart', icon: 'play' })
    }
    if (actions.length > 0) virtualChildren.push({ type: 'actions', items: actions.slice(0, 4) })
    if (model.rich) {
      children.push(card([
        { type: 'row', style: { gap: 'S' }, children: [
          { type: 'text', text: t.virtualTitle, style: { size: 'body', weight: 'semibold' } },
          badge(virtualLabel(virtual, t), virtual.running ? 'good' : virtual.state === 'failed' ? 'bad' : 'muted'),
        ] },
        ...virtualChildren,
      ], { card: 'outlined', padding: 'S', gap: 'S' }))
    } else {
      children.push(heading(t.virtualTitle), ...virtualChildren)
    }
  }
  return sectionNodes(model, t.creativeSwitch, children, { text: creative.on ? t.creativeOn : t.creativeOff, tone: creative.on ? 'info' : 'muted' })
}

function projectNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  if (!model.features.projectCards) {
    return sectionNodes(model, t.projectTab, [emptyNode(model, t.featureOff, undefined, 'book')], { text: t.featureOff, tone: 'muted' })
  }
  const project = model.project
  const summary = []
  if (project.cards.length === 0) summary.push(t.projectNone)
  else summary.push(fill(t.projectCount, { count: project.settings, records: project.cards.length - project.settings }))
  if (project.pending > 0) summary.push(fill(t.projectPending, { count: project.pending }))
  if (project.linked !== undefined) summary.push(project.linked === 0 ? t.projectAccessOnlySelf : fill(t.projectAccessLinked, { count: project.linked }))
  const children = [muted(summary.join(' · '))]
  if (project.cards.length > 0) {
    const limit = model.rich ? 5 : 6
    const list = { type: 'list', items: project.cards.slice(0, limit).map(card => {
      const first = card.items[0]
      const detail = first ? `${first.id} ${first.text}` : t.projectCardNone
      return {
        title: card.title || card.id,
        subtitle: clip(`${fill(t.projectItems, { count: card.items.length })} · ${detail}`, 88),
        trailing: card.id,
        icon: card.kind === 'features' ? 'puzzle' : card.kind === 'requirements' ? 'todo' : card.kind === 'tasks' ? 'archive' : 'book',
      }
    }) }
    const extra = project.cards.length > limit ? [more(t.listMore, project.cards.length - limit)] : []
    if (model.rich) children.push(collapsible(fill(t.projectCardsFold, { count: project.cards.length }), [list, ...extra], project.cards.length <= 3))
    else children.push(list, ...extra)
  }
  children.push({ type: 'actions', items: [
    { label: project.cards.length === 0 ? t.projectGuideFirst : t.projectGuideMore, action: 'projectGuide', icon: 'robot' },
    { label: t.projectRefresh, action: 'projectRefresh', icon: 'refresh' },
  ] })
  const tone = project.pending > 0 ? { text: fill(t.projectPending, { count: project.pending }), tone: 'warn' } : undefined
  return sectionNodes(model, t.projectTab, children, tone)
}

function ticketSubtitle(ticket, t) {
  const parts = []
  if (ticket.ask) parts.push(`${t.boardAsk}: ${ticket.ask}`)
  if (ticket.acceptance) parts.push(`${t.boardAcceptance}: ${ticket.acceptance}`)
  if (ticket.background) parts.push(`${t.boardBackground}: ${ticket.background}`)
  if (ticket.assignee) parts.push(`${t.boardAssignee}: ${ticket.assignee}`)
  return clip(parts.join(' · '), 104)
}

function boardNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  if (!model.features.sharedBoard) {
    return sectionNodes(model, t.boardTitle, [emptyNode(model, t.boardOff, undefined, 'todo')], { text: t.boardOff, tone: 'muted' })
  }
  const board = model.board
  if (!board.available) {
    return sectionNodes(model, t.boardTitle, [emptyNode(model, t.boardUnavailable, undefined, 'todo')], { text: '—', tone: 'muted' })
  }
  const metrics = [
    metric(t.boardAll, String(board.counts.all), board.counts.all > 0 ? 'info' : 'muted'),
    metric(t.boardOpen, String(board.counts.open), board.counts.open > 0 ? 'info' : 'muted'),
    metric(t.boardClaimed, String(board.counts.claimed), board.counts.claimed > 0 ? 'warn' : 'muted'),
    metric(t.boardDone, String(board.counts.done), board.counts.done > 0 ? 'good' : 'muted'),
  ]
  const children = [model.rich ? { type: 'grid', columns: 2, children: metrics } : { type: 'row', children: metrics }]
  children.push({ type: 'options', id: 'boardFilter', options: BOARD_FILTERS.map(value => ({ label: boardLabel(value, t), value })), selected: board.filter })
  const shown = board.filter === 'all' ? board.tickets : board.tickets.filter(ticket => ticket.status === board.filter)
  if (shown.length === 0) {
    children.push(emptyNode(model, board.tickets.length === 0 ? t.boardEmpty : t.boardEmptyFilter, undefined, 'todo'))
  } else {
    const limit = model.rich ? 9 : 10
    const list = { type: 'list', items: shown.slice(0, limit).map(ticket => ({
      title: ticket.title,
      ...(ticketSubtitle(ticket, t) ? { subtitle: ticketSubtitle(ticket, t) } : {}),
      trailing: `${ticket.id} · ${boardLabel(ticket.status, t)}`,
      tone: boardTone(ticket.status),
    })) }
    const extra = shown.length > limit ? [more(t.listMore, shown.length - limit)] : []
    if (model.rich) children.push(collapsible(fill(t.boardTicketsFold, { count: shown.length }), [list, ...extra], shown.length <= 4))
    else children.push(list, ...extra)
  }
  return sectionNodes(model, t.boardTitle, children, { text: `${boardLabel('open', t)} ${board.counts.open}`, tone: board.counts.open > 0 ? 'info' : 'muted' })
}

function agentsNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const agents = model.agents
  if (agents.rows.length === 0) {
    return sectionNodes(model, t.agentsTitle, [emptyNode(model, t.agentsEmpty, undefined, 'team')], { text: '0', tone: 'muted' })
  }
  const list = { type: 'list', items: agents.rows.slice(0, 10).map(row => {
    const detail = [agentLabel(row.state, t), row.durationMs === undefined ? '' : durationText(row.durationMs, t), modeLabel(row.mode, t)].filter(Boolean).join(' · ')
    const item = {
      title: row.label,
      subtitle: detail,
      tone: agentTone(row.state),
    }
    if (row.mode !== 'external' && row.id !== '') item.action = { id: 'openAgent', args: { sessionId: row.id } }
    return item
  }) }
  const extra = agents.rows.length > 10 ? [more(t.agentsMore, agents.rows.length - 10)] : []
  const children = model.rich
    ? [collapsible(fill(t.agentsFold, { count: agents.total }), [list, ...extra], agents.rows.length <= 4)]
    : [list, ...extra]
  return sectionNodes(model, t.agentsTitle, children, { text: `${agents.running}/${agents.total}`, tone: agents.running > 0 ? 'info' : 'muted' })
}

function jobsNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const jobs = model.jobs
  if (jobs.rows.length === 0) {
    return sectionNodes(model, t.jobsTitle, [emptyNode(model, t.jobsEmpty, undefined, 'job')], { text: '0', tone: 'muted' })
  }
  const counts = [
    jobs.running > 0 ? `${t.jobRunning} ${jobs.running}` : '',
    jobs.completed > 0 ? `${t.jobCompleted} ${jobs.completed}` : '',
    jobs.failed > 0 ? `${t.jobFailed} ${jobs.failed}` : '',
  ].filter(Boolean)
  const children = counts.length > 0 ? [muted(counts.join(' · '))] : []
  const list = { type: 'list', items: jobs.rows.slice(0, 10).map(job => {
    const subtitle = clip([job.kind, job.progress, job.detail].filter(Boolean).join(' · '), 64)
    return {
      title: job.label,
      ...(subtitle ? { subtitle } : {}),
      trailing: jobLabel(job.status, t),
      tone: jobTone(job.status),
    }
  }) }
  const extra = jobs.rows.length > 10 ? [more(t.jobsMore, jobs.rows.length - 10)] : []
  if (model.rich) children.push(collapsible(fill(t.jobsFold, { count: jobs.total }), [list, ...extra], jobs.rows.length <= 4))
  else children.push(list, ...extra)
  return sectionNodes(model, t.jobsTitle, children, { text: jobs.running > 0 ? `${t.jobRunning} ${jobs.running}` : `${jobs.total}`, tone: jobs.running > 0 ? 'info' : 'muted' })
}

function outputsNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const outputs = model.outputs
  if (outputs.rows.length === 0) {
    return sectionNodes(model, t.outputsTitle, [emptyNode(model, t.outputsEmpty, undefined, 'file')], { text: '0', tone: 'muted' })
  }
  const list = { type: 'list', items: outputs.rows.slice(0, 8).map(output => ({
    title: clip(fileName(output.path), 60),
    subtitle: clip(output.path, 72),
    trailing: output.kind === 'presented' ? t.outputPresented : fill(t.outputTurn, { turn: output.turn }),
    icon: 'file',
    action: { id: 'openOutput', args: { path: output.path } },
  })) }
  const extra = outputs.rows.length > 8 ? [more(t.outputsMore, outputs.rows.length - 8)] : []
  const children = model.rich
    ? [collapsible(fill(t.outputsFold, { count: outputs.total }), [list, ...extra], outputs.rows.length <= 4)]
    : [list, ...extra]
  return sectionNodes(model, t.outputsTitle, children, { text: String(outputs.total), tone: 'muted' })
}

function toolsNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const tools = model.tools
  const children = [tools.failures.length > 0
    ? { type: 'text', text: fill(t.toolFailures, { count: tools.failures.length }), tone: 'warn' }
    : emptyNode(model, t.toolsOk, undefined, 'check')]
  if (tools.failures.length > 0) {
    const list = { type: 'list', items: tools.failures.slice(0, 8).map(row => ({
      title: row.name,
      ...(row.provider ? { subtitle: row.provider } : {}),
      tone: 'warn',
      icon: 'warning',
    })) }
    const extra = tools.failures.length > 8 ? [more(t.listMore, tools.failures.length - 8)] : []
    if (model.rich) children.push(collapsible(fill(t.toolsFold, { count: tools.total }), [list, ...extra], tools.failures.length <= 3))
    else children.push(list, ...extra)
    children.push(muted(t.toolFailureHint, true))
  }
  children.push({ type: 'actions', items: [{ label: t.toolReset, action: 'toolsReset', icon: 'refresh' }] })
  return sectionNodes(model, t.toolsSection, children, tools.failures.length > 0 ? { text: fill(t.toolFailures, { count: tools.failures.length }), tone: 'warn' } : { text: t.toolsOk, tone: 'good' }, 'outlined')
}

// The interface switch: whether Deeper PTC's own commands and its bundled skills are listed in the
// web and DSH Go menus. The model catalog never follows it, so hiding stays a display choice.
function interfaceNodes(model) {
  if (!model.deep) return []
  const t = model.texts
  const shown = model.interface.shown
  const badge = { text: shown ? t.interfaceOn : t.interfaceOff, tone: shown ? 'good' : 'muted' }
  return sectionNodes(model, t.interfaceSection, [
    { type: 'text', text: shown ? t.interfaceOn : t.interfaceOff, tone: shown ? 'good' : 'muted' },
    muted(t.interfaceHint, true),
    { type: 'actions', items: [{ label: shown ? t.interfaceHide : t.interfaceShow, action: 'interfaceToggle' }] },
  ], badge, 'outlined')
}

function footerNodes(model) {
  if (model.rich) return []
  return [{ type: 'actions', items: [{ label: model.texts.refresh, action: 'refresh', icon: 'refresh', style: 'primary' }] }]
}

export function buildSectionMap(model) {
  return {
    headerNodes: headerNodes(model),
    environmentNodes: environmentNodes(model),
    taskNodes: taskNodes(model),
    sleepNodes: sleepNodes(model),
    creativeNodes: creativeNodes(model),
    projectNodes: projectNodes(model),
    boardNodes: boardNodes(model),
    agentsNodes: agentsNodes(model),
    jobsNodes: jobsNodes(model),
    outputsNodes: outputsNodes(model),
    toolsNodes: toolsNodes(model),
    interfaceNodes: interfaceNodes(model),
    footerNodes: footerNodes(model),
  }
}

/** Flattened nodes bound by the root view; hidden sections contribute no node, so no empty binding shows. */
export function buildNativeData(model) {
  const map = buildSectionMap(model)
  let sections = Object.values(map).flat()
  if (model.rich && model.deep) {
    const extras = [...map.environmentNodes, ...map.toolsNodes, ...map.interfaceNodes]
    if (extras.length > 0) {
      const nested = new Set(extras)
      sections = sections.filter(node => !nested.has(node))
      const items = [
        map.environmentNodes.length > 0 ? { label: model.texts.environment, children: map.environmentNodes } : null,
        map.toolsNodes.length > 0 ? { label: model.texts.toolsSection, children: map.toolsNodes } : null,
        map.interfaceNodes.length > 0 ? { label: model.texts.interfaceSection, children: map.interfaceNodes } : null,
      ].filter(Boolean)
      sections.push({ type: 'accordion', items })
    }
  }
  const size = Math.max(1, Math.ceil(sections.length / 3))
  const chunks = [0, 1, 2].map(index => sections.slice(index * size, (index + 1) * size))
  // An empty binding would render the app's "no data yet" placeholder; a stack with no
  // children draws nothing and keeps the third slot harmless on small panels.
  for (const chunk of chunks) if (chunk.length === 0) chunk.push({ type: 'stack', children: [] })
  return { sectionChunks: chunks }
}

export function buildView(locale, options = {}) {
  const t = panelTexts(locale)
  const chunk = index => ({
    type: 'stack',
    ...(options.rich ? { style: { gap: 'M' } } : {}),
    children: { $: `data.sectionChunks[${index}]` },
  })
  const view = { type: 'stack', title: t.panelTitle, children: [chunk(0), chunk(1), chunk(2)] }
  if (!options.rich) return { ...view, v: 1 }
  return { ...view, v: 2, accent: 'indigo', style: { gap: 'M' } }
}
