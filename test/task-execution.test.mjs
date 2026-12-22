// Execution control end to end: the user's lasting hold (#93), the confirmation gate that covers the
// period before the first draft (2.9.1), continuation, and the pause/resume surfaces.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TASK_EVENT, blankTask, currentVersion, foldTask, records, taskStatus } from '../lib/tasks/task-state.mjs'
import { HELD, advancesWork, createControl, installExecutionGate, isHeld, parseControl, readExecution } from '../lib/tasks/execution-control.mjs'
import { PENDING, UNAVAILABLE, installConfirmGate, refusalFor, refusesWork } from '../lib/tasks/task-gate.mjs'
import { blocksSideEffects } from '../lib/tasks/side-effects.mjs'
import { TASK_GUIDANCE, stateText } from '../lib/tasks/task-text.mjs'
import { taskRuntime, taskToolDefinition } from '../lib/tasks/task-tool.mjs'
import { installContinuation } from '../lib/tasks/continuation.mjs'
import { CARD_SOURCE } from '../lib/interaction/sources.mjs'
import { TASK_ADJUST } from '../lib/tasks/task-bodies.mjs'
import { registerTaskHandlers } from '../lib/tasks/task-handlers.mjs'
import { ledgerRuntime } from '../lib/interaction/ledger.mjs'

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } }
const itemsOf = items => items.map(({ id, section, text }) => ({ id, section, text }))
const GOALS = itemsOf([{ id: 'G1', section: 'goal', text: 'Fix the importer' }, { id: 'A1', section: 'acceptance', text: 'The tests pass' }])

// A conversation log folded the way the projection folds it: the state is rebuilt from records only.
function log() {
  let seq = 0
  let state = blankTask()
  const push = data => { seq += 1; state = foldTask(state, { ...data, seq }); return seq }
  return {
    record: record => push({ type: TASK_EVENT, data: record }),
    message: (text, source) => push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source } }),
    say: text => push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: 'r' + seq } } }),
    cardAnswer: text => push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source: { kind: CARD_SOURCE } } }),
    raw: data => push(data),
    state: () => state,
  }
}

const confirmed = () => { const l = log(); l.record(records.confirm(GOALS, 'new')); return l }

function hooks() {
  const listeners = new Map()
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {}; } }
  return { ctx, pre: name => listeners.get(name) }
}

const allow = () => ({ kind: 'allow' })
const taskApi = state => ({ enabled: () => true, read: () => state, async append() {} })

// ---- The hold record -------------------------------------------------------------------------

test('side effects in run_code are refused exactly while the card allows no work or execution is paused', () => {
  assert.equal(blocksSideEffects(blankTask()), false, 'a conversation with nothing filed yet')
  const unfiled = log()
  unfiled.say('改一下导入器')
  assert.equal(blocksSideEffects(unfiled.state()), true, 'a user message not on the card authorizes nothing')
  const pending = log()
  pending.record(records.draft({ items: GOALS, next: {} }, []))
  assert.equal(blocksSideEffects(pending.state()), true, 'a pending card authorizes nothing')
  const live = confirmed()
  assert.equal(blocksSideEffects(live.state()), false, 'a confirmed card allows the work')
  live.record(records.hold({ source: 'panel', reason: 'wait' }))
  assert.equal(blocksSideEffects(live.state()), true, 'a hold stops side effects')
  const paused = confirmed()
  paused.raw({ type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  assert.equal(blocksSideEffects(paused.state()), true, 'the user\'s stop stops side effects')
  const done = confirmed()
  done.record(records.close({ status: 'done' }))
  assert.equal(blocksSideEffects(done.state()), true, 'a closed card authorizes nothing')
})

test('a hold is recorded once and survives chat, card answers, a new version, a closed task and a replay', () => {
  const l = confirmed()
  const seq = l.record(records.hold({ source: 'model', reason: '用户要先自己测一下' }))
  const state = l.state()
  assert.equal(state.rev, seq, 'the hold advances the revision the resume must name')
  assert.deepEqual(state.hold, { reason: '用户要先自己测一下', source: 'model', seq, task: 1 })
  assert.equal(taskStatus(state), 'confirmed', 'a hold keeps the card confirmed')

  l.record(records.hold({ source: 'panel', reason: 'second pause' }))
  assert.equal(l.state().hold.source, 'model', 'a second pause changes nothing')

  l.say('还在等你的结果。')
  assert.equal(l.state().hold.reason, '用户要先自己测一下', 'the user\'s chat message does not lift a hold')
  l.cardAnswer('[Card answer] ok')
  assert.ok(l.state().hold, 'a card answer does not lift a hold either')

  l.record(records.confirm(GOALS, 'keep'))
  assert.ok(l.state().hold, 'a new version keeps the hold')
  l.record(records.close({ status: 'done', title: 'done' }))
  assert.ok(l.state().hold, 'a closed task keeps the hold')

  // A restart rebuilds the same state from the log alone.
  let seq2 = 0
  let replayed = blankTask()
  for (const record of [records.confirm(GOALS, 'new'), records.hold({ source: 'panel', reason: 'wait' })]) {
    seq2 += 1
    replayed = foldTask(replayed, { type: TASK_EVENT, data: record, seq: seq2 })
  }
  assert.equal(replayed.hold.source, 'panel', 'the hold is in the log, not in memory')
  assert.equal(replayed.hold.reason, 'wait')
})

test('a stop clears with the next message; only the release record clears a hold', () => {
  const l = confirmed()
  l.record(records.hold({ source: 'model', reason: 'wait' }))
  const beforeStop = l.state().rev
  l.raw({ type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  assert.equal(l.state().paused, true, 'a stop is the other, weaker pause')
  assert.equal(l.state().rev, beforeStop, 'a stop does not advance the revision')
  l.say('继续。')
  assert.equal(l.state().paused, false)
  assert.ok(l.state().hold, 'the user\'s next message ends a stop but never a hold')

  const rev = l.state().rev
  l.record(records.release({ rev: rev - 1, via: 'panel' }))
  assert.ok(l.state().hold, 'a stale resume changes nothing')
  l.record(records.release({ rev, via: 'panel' }))
  assert.equal(l.state().hold, undefined)
  assert.equal(l.state().paused, false)
  assert.equal(l.state().resumed.via, 'panel')
  assert.equal(l.state().rev, rev + 1, 'the resume advances the revision again')

  l.record(records.release({ rev: rev + 1, via: 'panel' }))
  assert.equal(l.state().rev, rev + 1, 'a repeated resume changes nothing')
})

test('a hold with an unknown source is not a hold', () => {
  const l = confirmed()
  l.record(records.hold({ source: 'email', reason: 'x' }))
  assert.equal(l.state().hold, undefined)
  assert.equal(l.state().rev, currentVersion(l.state()).seq - 1 + 1, 'nothing was written')
})

// ---- What a call may do ----------------------------------------------------------------------

test('work means files, commands, delegation, deep sleep, closing verdicts and a hold refusals check', () => {
  for (const [name, args] of [['write', {}], ['pwsh', {}], ['apply_patch', {}], ['subagent', {}], ['enter_worktree', {}],
    ['project_cards', { action: 'write' }], ['task', { action: 'assign' }], ['task', { action: 'sleep' }],
    ['task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }]]) {
    assert.equal(refusesWork(name, args), true, `${name} ${JSON.stringify(args)} pushes work forward`)
  }
  for (const [name, args] of [['read', {}], ['grep', {}], ['ui_card', {}], ['task', { action: 'read' }],
    ['task', { action: 'progress' }], ['task', { action: 'complete' }], ['project_cards', { action: 'read' }]]) {
    assert.equal(refusesWork(name, args), false, `${name} stays open`)
  }
  assert.equal(advancesWork('send_message', {}), true, 'a subagent report does not move a held run')
  assert.equal(advancesWork('read', {}), false)
})

// ---- The hold gate ---------------------------------------------------------------------------

test('a hold refuses work and lets reading, asking and the resume through', () => {
  const l = confirmed()
  l.record(records.hold({ source: 'model', reason: 'wait' }))
  const { ctx, pre } = hooks()
  installExecutionGate(ctx, { applies: () => true, tasks: { api: taskApi(l.state()) } })
  const gate = pre('tools/pre-execute')
  const at = (name, args = {}) => gate({ name, arguments: args, agent: { session } }, allow)
  assert.equal(at('write').kind, 'deny')
  assert.equal(at('write').reason, HELD)
  assert.match(at('bash').reason, /paused/u)
  assert.equal(at('subagent').kind, 'deny')
  assert.equal(at('send_message').kind, 'deny', 'reporting waits while the user asked to wait')
  assert.equal(at('task', { action: 'sleep' }).kind, 'deny', 'no deep sleep card while held')
  assert.equal(at('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }).kind, 'deny', 'no closing verdict while held')
  assert.equal(at('read').kind, 'allow')
  assert.equal(at('task', { action: 'read' }).kind, 'allow')
  assert.equal(at('task', { action: 'resume' }).kind, 'allow', 'the user\'s resume must be able to run')
  assert.equal(at('ui_card', { kind: 'question', title: 'Q' }).kind, 'allow', 'asking stays open')
})

test('the hold gate lifts after the resume, and stays out of the way otherwise', () => {
  const l = confirmed()
  const { ctx, pre } = hooks()
  const apiHolder = { api: taskApi(l.state()) }
  installExecutionGate(ctx, { applies: () => true, tasks: apiHolder })
  const gate = pre('tools/pre-execute')
  const at = (name = 'write', args = {}) => gate({ name, arguments: args, agent: { session } }, allow)
  assert.equal(at().kind, 'allow')
  apiHolder.api = undefined
  assert.equal(at().kind, 'allow', 'an unavailable runtime does not fake a hold')
  apiHolder.api = taskApi({ ...l.state(), paused: true })
  assert.equal(at().kind, 'deny', 'the user stopping the run also stops work')
  assert.equal(at('read').kind, 'allow', 'a stop does not stop reading')
  l.record(records.hold({ source: 'panel', reason: 'wait' }))
  apiHolder.api = taskApi(l.state())
  assert.equal(at().kind, 'deny')
  l.record(records.release({ rev: l.state().rev, via: 'panel' }))
  apiHolder.api = taskApi(l.state())
  assert.equal(at().kind, 'allow')
  const disabled = hooks()
  installExecutionGate(disabled.ctx, { applies: () => true, enabled: () => false, tasks: { api: taskApi(l.state()) } })
  l.record(records.hold({ source: 'panel', reason: 'wait' }))
  assert.equal(disabled.pre('tools/pre-execute')({ name: 'write', arguments: {}, agent: { session } }, allow).kind, 'allow')
  assert.equal(isHeld(session, { api: taskApi(l.state()) }), true)
})

test('readExecution names why nothing may move: no session, no runtime, a hold, a stop, a card, long work', () => {
  assert.deepEqual(readExecution(undefined), { state: 'unavailable', reason: 'no-session' })
  assert.deepEqual(readExecution(session, { tasks: {} }), { state: 'unavailable', reason: 'task-system-off' })
  assert.deepEqual(readExecution(session, { tasks: { api: { read() { throw new Error('gone') } } } }), { state: 'unavailable', reason: 'unreadable' })
  const l = confirmed()
  const deps = { awaiting: () => false, busy: () => false }
  assert.deepEqual(readExecution(session, { tasks: { api: taskApi(l.state()) }, ...deps }), { state: 'ready' })
  l.record(records.hold({ source: 'panel', reason: 'wait' }))
  assert.deepEqual(readExecution(session, { tasks: { api: taskApi(l.state()) }, ...deps }), { state: 'paused', reason: 'hold', rev: l.state().rev, note: 'wait' })
  assert.deepEqual(readExecution(session, { tasks: { api: taskApi({ ...blankTask(), paused: true, rev: 4 }) }, ...deps }), { state: 'paused', reason: 'stopped', rev: 4 })
  assert.deepEqual(readExecution(session, { tasks: { api: taskApi(blankTask()) }, awaiting: () => true, busy: () => false }), { state: 'waiting', reason: 'card' })
  assert.deepEqual(readExecution(session, { tasks: { api: taskApi(blankTask()) }, awaiting: () => false, busy: () => true }), { state: 'waiting', reason: 'busy' })
})

// ---- The confirmation gate -------------------------------------------------------------------

test('a missing draft is not permission: unfiled work, a draft and a closed task refuse work; a later chat keeps the card confirmed', () => {
  const none = log()
  none.say('把导入器修好。')
  assert.equal(refusalFor(none.state()), PENDING, 'the user\'s unfiled message authorizes nothing')
  assert.equal(refusalFor(blankTask()), undefined, 'an empty conversation still allows ordinary work')
  const answered = blankTask()
  const onlyCard = foldTask(answered, { type: 'user/message', data: { content: [{ type: 'text', text: '[Card answer] ok' }], source: { kind: CARD_SOURCE } }, seq: 1 })
  assert.equal(refusalFor(onlyCard), undefined, 'a card answer alone does not authorize work but does not block it either')

  const draft = log()
  draft.record(records.draft({ items: itemsOf([{ id: 'G1', section: 'goal', text: 'Fix it' }]), next: { G: 2, C: 1, A: 1, K: 1 } }, []))
  assert.equal(refusalFor(draft.state()), PENDING)

  const followed = confirmed()
  followed.say('顺便说一下。')
  assert.equal(taskStatus(followed.state()), 'confirmed')
  assert.equal(refusalFor(followed.state()), undefined, 'chat after confirmation keeps the card authorized')

  const done = confirmed()
  done.record(records.close({ status: 'done', title: 'done' }))
  assert.equal(refusalFor(done.state()), PENDING, 'a closed task authorizes nothing until a new card is confirmed')
  const dropped = confirmed()
  dropped.record(records.close({ status: 'dropped', title: 'dropped' }))
  assert.equal(refusalFor(dropped.state()), PENDING)

  assert.equal(refusalFor(undefined), UNAVAILABLE)
  assert.equal(refusalFor(confirmed().state()), undefined)
  const held = confirmed()
  held.record(records.hold({ source: 'panel', reason: 'wait' }))
  assert.equal(refusalFor(held.state()), undefined, 'the hold gate speaks first while a hold lasts')
})

test('the confirmation gate refuses work before the first draft and steps aside for a hold', () => {
  const { ctx, pre } = hooks()
  const apiHolder = { api: taskApi(blankTask()) }
  installConfirmGate(ctx, { applies: () => true, tasks: apiHolder })
  const gate = pre('tools/pre-execute')
  const at = (name, args = {}) => gate({ name, arguments: args, agent: { session } }, allow)
  assert.equal(at('write').kind, 'allow', 'no message yet: nothing to authorize')

  const l = log()
  const seq = l.say('把导入器修好。')
  apiHolder.api = taskApi(l.state())
  assert.equal(at('write').kind, 'deny', 'a user message before the first filing authorizes nothing')
  assert.match(at('write').reason, /DENIED\[TASK_UNCONFIRMED\]/u)
  assert.match(at('write').reason, /blocked_tool: write/u)
  assert.match(at('write').reason, /phase: none/u)
  assert.equal(at('read').kind, 'allow')
  assert.equal(at('task', { action: 'file', items: [] }).kind, 'allow', 'filing the card stays open')
  assert.equal(l.state().messages.at(-1).seq, seq)

  apiHolder.api = taskApi(confirmed().state())
  assert.equal(at('write').kind, 'allow')
  apiHolder.api = taskApi((() => { const c = confirmed(); c.record(records.hold({ source: 'model', reason: 'wait' })); return c.state() })())
  assert.equal(at('write').kind, 'allow', 'the hold gate answers while a hold lasts')
})

test('the gate refuses closing verdicts, delegation and deep sleep while the card is not confirmed', () => {
  const c = log()
  c.say('换个做法。')
  const { ctx, pre } = hooks()
  installConfirmGate(ctx, { applies: () => true, tasks: { api: taskApi(c.state()) } })
  const gate = pre('tools/pre-execute')
  const at = (name, args) => gate({ name, arguments: args, agent: { session } }, allow)
  assert.equal(at('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }).kind, 'deny')
  assert.equal(at('task', { action: 'complete' }).kind, 'allow', 'the checklist itself is a read')
  assert.equal(at('task', { action: 'progress', done: [{ id: 'G1' }] }).kind, 'allow')
  assert.equal(at('task', { action: 'assign' }).kind, 'deny')
  assert.equal(at('task', { action: 'sleep' }).kind, 'deny')
  assert.match(at('edit').reason, /DENIED\[TASK_UNCONFIRMED\]/u)
  assert.match(at('edit').reason, /blocked_tool: edit/u)
})

test('an unavailable task state refuses work instead of assuming a confirmation', () => {
  const { ctx, pre } = hooks()
  installConfirmGate(ctx, { applies: () => true, tasks: { api: undefined } })
  const denied = pre('tools/pre-execute')({ name: 'write', arguments: {}, agent: { session } }, allow)
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /DENIED\[TASK_UNCONFIRMED\]/u)
  assert.match(denied.reason, /blocked_tool: write/u)
  assert.match(denied.reason, /phase: unavailable/u)
  assert.equal(refusalFor(undefined), UNAVAILABLE)
  const off = hooks()
  installConfirmGate(off.ctx, { applies: () => true, enabled: () => false, tasks: { api: undefined } })
  assert.equal(off.pre('tools/pre-execute')({ name: 'write', arguments: {}, agent: { session } }, allow).kind, 'allow')
})

// ---- The task tool's pause and resume --------------------------------------------------------

function liveTask() {
  let seq = 0
  let state = blankTask()
  const push = data => { seq += 1; state = foldTask(state, { ...data, seq }) }
  const api = { enabled: () => true, read: () => state, append: async (_session, record) => push({ type: TASK_EVENT, data: record }) }
  return { api, push, get: () => state }
}

test('task action=pause records a lasting hold; action=resume lifts it and asks for one more round', async () => {
  const live = liveTask()
  const kicks = []
  const tool = taskToolDefinition({ api: live.api, kick: async (...args) => { kicks.push(args); return true } })
  const call = args => tool.execute(args, { agent: { id: 'a1', session }, rootCallId: 'root' })
  await live.api.append(session, records.confirm(GOALS, 'new'))

  const paused = await call({ action: 'pause', reason: '用户要先自己测一下' })
  assert.equal(paused.paused, true)
  assert.equal(live.get().hold.source, 'model')
  assert.equal(live.get().hold.reason, '用户要先自己测一下')
  assert.match(paused.next, /only the user lifts it/iu)
  const rev = paused.rev
  const again = await call({ action: 'pause' })
  assert.equal(again.rev, rev, 'a second pause changes nothing')

  live.push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '我再确认一下。' }], source: { kind: 'user', rpcId: 'r2' } } })
  assert.ok(live.get().hold, 'the user writing does not lift the hold')
  assert.equal(taskStatus(live.get()), 'confirmed')

  const resumed = await call({ action: 'resume' })
  assert.equal(resumed.paused, false)
  assert.equal(live.get().hold, undefined)
  assert.equal(live.get().resumed.via, 'model')
  assert.equal(kicks.length, 1, 'the resume asks for exactly one round')
  assert.equal(kicks[0][0], session)
  assert.equal(resumed.note, undefined, 'the confirmed card needs no confirmation again')
  await assert.rejects(call({ action: 'resume' }), /Nothing is paused/u)
})

test('a stale release is ignored, and the tool never lifts a hold without the user asking', async () => {
  const live = liveTask()
  const tool = taskToolDefinition({ api: live.api })
  await live.api.append(session, records.confirm(GOALS, 'new'))
  await tool.execute({ action: 'pause', reason: 'wait' }, { agent: { id: 'a1', session } })
  const held = live.get()
  await live.api.append(session, records.release({ rev: held.rev - 1, via: 'panel' }))
  assert.ok(live.get().hold, 'a release against another revision changes nothing')
  const resumed = await tool.execute({ action: 'resume' }, { agent: { id: 'a1', session } })
  assert.equal(resumed.paused, false)
  assert.equal(live.get().hold, undefined)
})

// ---- Continuation -----------------------------------------------------------------------------

function continuation(read, options = {}) {
  const sent = []
  const agent = { status: 'idle', inbox: { hasPending: false }, followup: message => sent.push(message) }
  const ctx = { on() {}, effect() {}, get: () => ({ get: () => agent }) }
  const { maybeContinue } = installContinuation(ctx, { read: () => read, applies: () => true, blocked: () => false, unattended: () => true, ...options })
  return { sent, maybeContinue }
}

test('a hold stops the next round; lifting it starts one', async () => {
  const l = confirmed()
  l.record(records.hold({ source: 'panel', reason: 'wait' }))
  const stopped = continuation(l.state())
  assert.equal(await stopped.maybeContinue(session), false, 'no round while the hold lasts')
  assert.equal(stopped.sent.length, 0)
  l.record(records.release({ rev: l.state().rev, via: 'panel' }))
  const resumed = continuation(l.state())
  assert.equal(await resumed.maybeContinue(session, undefined, 'The user lifted the pause.'), true)
  assert.match(resumed.sent[0].content[0].text, /The user lifted the pause\.[\s\S]*Round 1/u)
})

test('a conversation that waits for the user starts no round on its own; only their resume does', async () => {
  const l = confirmed()
  const quiet = continuation(l.state(), { unattended: () => false })
  assert.equal(await quiet.maybeContinue(session), false, 'no automatic round without deep sleep')
  assert.equal(quiet.sent.length, 0)
  const resumed = continuation(l.state(), { unattended: () => false })
  assert.equal(await resumed.maybeContinue(session, undefined, 'The user resumed execution from the panel.', true), true, 'the resume starts one round')
  assert.match(resumed.sent[0].content[0].text, /The user resumed execution from the panel\.[\s\S]*Round 1/u)
})

// ---- The user's pause/resume command ---------------------------------------------------------

test('the control command pauses and resumes only this conversation, against the revision the user saw', async () => {
  const live = liveTask()
  await live.api.append(session, records.confirm(GOALS, 'new'))
  const kicks = []
  const control = createControl({ tasks: { api: live.api }, covers: () => true, kick: async (...args) => { kicks.push(args); return true } })
  const run = rawInput => control({ agent: { session }, rawInput: JSON.stringify(rawInput) })
  const base = { sessionId: 's1', via: 'panel' }

  assert.equal((await run({ ...base, op: 'pause' })).kind, 'success')
  assert.equal(live.get().hold.source, 'panel')
  assert.equal(live.get().hold.reason, 'paused by the user')

  assert.equal((await run({ ...base, op: 'resume' })).kind, 'error', 'a resume names the revision')
  assert.equal((await run({ ...base, op: 'resume', rev: 0 })).text.includes('task-control:stale'), true)
  assert.equal((await run({ ...base, op: 'resume', rev: live.get().rev })).kind, 'success')
  assert.equal(live.get().hold, undefined)
  assert.equal(kicks.length, 1)

  assert.equal((await run({ sessionId: 's2', via: 'panel', op: 'pause' })).text.includes('task-control:wrong-session'), true)
  assert.equal((await run({ sessionId: 's1', op: 'pause' })).text.includes('task-control:no-surface'), true)
  assert.equal((await run({ ...base, op: 'resume', rev: 1 })).text.includes('task-control:not-paused'), true)
  assert.equal((await run({ ...base, op: 'dance' })).text.includes('task-control:invalid'), true)
  assert.equal(parseControl('not json'), undefined)
  assert.equal(parseControl('[1,2]'), undefined)
  assert.deepEqual(parseControl(JSON.stringify({ op: 'pause', sessionId: 's1', via: 'tui', reason: '  x  ' })), { op: 'pause', sessionId: 's1', via: 'tui', rev: undefined, reason: 'x' })
})

test('the panel can propose cancelling the task, and only against the revision the user saw', async () => {
  const live = liveTask()
  await live.api.append(session, records.confirm(GOALS, 'new'))
  const posted = []
  const prior = ledgerRuntime.store
  ledgerRuntime.store = { enabled: kind => kind === TASK_ADJUST, read: () => ({ versions: [], seq: 0 }), async post(_session, id, card) { posted.push({ id, card }) } }
  try {
    const control = createControl({ tasks: { api: live.api }, covers: () => true })
    const run = rawInput => control({ agent: { session }, rawInput: JSON.stringify(rawInput) })
    const stale = await run({ op: 'request-drop', sessionId: 's1', via: 'panel', rev: 99 })
    assert.equal(stale.kind, 'error')
    assert.match(stale.text, /task-control:stale/u)
    const proposed = await run({ op: 'request-drop', sessionId: 's1', via: 'panel', rev: live.get().rev })
    assert.equal(proposed.kind, 'success')
    assert.equal(posted.length, 1)
    assert.equal(posted[0].id, 'cancel-task-v1')
    assert.deepEqual(posted[0].card.rows.map(row => row.op), ['drop'])
    assert.equal(taskStatus(live.get()), 'confirmed', 'the task stays as it is until the user applies the card')
  } finally { ledgerRuntime.store = prior }
})

// ---- What the model reads ---------------------------------------------------------------------

test('the task state the model reads says a hold lasts and how it ends', () => {
  const l = confirmed()
  l.record(records.hold({ source: 'model', reason: '等用户测完' }))
  const text = stateText(l.state())
  assert.match(text, /Execution is on hold \(rev \d+\)/u)
  assert.match(text, /等用户测完/u)
  assert.match(text, /only they lift it/u)
  assert.match(text, /# Task card v1 — Confirmed by the user/u, 'a held card still reads confirmed')
  assert.match(stateText(blankTask()), /^$/u)
  assert.match(TASK_GUIDANCE, /call task action=pause/u)
  assert.match(TASK_GUIDANCE, /task action=resume only when they ask/u)
})

// ---- Giving the task up ----------------------------------------------------------------------

test('the user giving the task up tells the card layer to cancel without starting a round', async () => {
  const live = liveTask()
  await live.api.append(session, records.confirm(GOALS, 'new'))
  const prior = taskRuntime.api
  taskRuntime.api = live.api
  const off = registerTaskHandlers()
  try {
    const card = { id: 'adjust-1', kind: TASK_ADJUST, title: 'Cancel the task', base: 1, rows: [{ key: 'r1', op: 'drop' }] }
    const view = await ledgerRuntime.handlers.get(TASK_ADJUST).answer({ session, version: card, answer: { decision: 'apply' } })
    assert.equal(view.event, 'cancelled')
    assert.deepEqual(view.details, { status: 'dropped', continue: false })
    assert.equal(taskStatus(live.get()), 'dropped')
    assert.match(view.text, /give the task up/u)
  } finally { off(); taskRuntime.api = prior }
})

// ---- The task guidance's phase wording ------------------------------------------------

test('the task guidance names plan approval first, then confirmation, then work', () => {
  assert.match(TASK_GUIDANCE, /Plan approval first, then ask, file, confirm, then work/u)
  assert.match(TASK_GUIDANCE, /plan approval → task card confirmation → work/u)
  assert.match(TASK_GUIDANCE, /A draft may exist during the plan stage; it authorizes nothing/u)
  assert.match(TASK_GUIDANCE, /only the calls the phase rules allow may run/u)
  assert.match(TASK_GUIDANCE, /`pwsh`, `bash`, `zsh`, `fl_bash` are unavailable even for read-only commands/u)
  assert.match(TASK_GUIDANCE, /A gate refusal is not an obstacle/u)
  assert.doesNotMatch(TASK_GUIDANCE, /\*\*Ask, file, confirm, then work\.\*\*/u)
  assert.doesNotMatch(TASK_GUIDANCE, /Reading and searching are fine, and so is asking/u)
  assert.doesNotMatch(TASK_GUIDANCE, /nothing that changes files, runs commands or delegates work may run\. Reading/u)
})
