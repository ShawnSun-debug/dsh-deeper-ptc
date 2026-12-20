// Issue 01: while the task card is not confirmed, the runtime allows only the calls in the exported
// whitelist (lib/interaction/unconfirmed-policy.mjs). Everything else is refused with the next step; the card
// wait and user pause gates keep their earlier decisions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TASK_EVENT, blankTask, foldTask, records, taskStatus } from '../lib/tasks/task-state.mjs'
import { PENDING, UNAVAILABLE, WAS_CONFIRMED, installConfirmGate, refusalFor, refusesWork } from '../lib/tasks/task-gate.mjs'
import { HELD, advancesWork, installExecutionGate } from '../lib/tasks/execution-control.mjs'
import { CARD_ASK, PRE_CARD, READ_ONLY, REFUSED, UNCONFIRMED_TOOL_POLICY, isAllowedUnconfirmed, toolNamesOf, unconfirmedAccess } from '../lib/interaction/unconfirmed-policy.mjs'
import { CARD_WAITS, installGate } from '../lib/interaction/gate.mjs'
import { isMutating } from '../lib/interaction/mutating.mjs'
import { createOutbox } from '../lib/interaction/outbox.mjs'

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } }
const itemsOf = items => items.map(({ id, section, text }) => ({ id, section, text }))
const GOALS = itemsOf([{ id: 'G1', section: 'goal', text: 'Fix the importer' }, { id: 'A1', section: 'acceptance', text: 'The tests pass' }])
const NEXT = { G: 2, C: 1, A: 2, K: 1 }

function log() {
  let seq = 0
  let state = blankTask()
  const push = data => { seq += 1; state = foldTask(state, { ...data, seq }); return seq }
  return {
    record: record => push({ type: TASK_EVENT, data: record }),
    say: text => push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: 'r' + seq } } }),
    state: () => state,
  }
}
const confirmed = () => { const l = log(); l.record(records.confirm(GOALS, 'new')); return l }

// Every state the confirmation gate treats as not authorized, with the reason it returns.
function unconfirmed() {
  const unfiled = log(); unfiled.say('把导入器修好。')
  const draftOnly = log(); draftOnly.record(records.draft({ items: GOALS, next: NEXT }, []))
  const pending = log(); pending.say('把导入器修好。'); pending.record(records.draft({ items: GOALS, next: NEXT }, []))
  const done = confirmed(); done.record(records.close({ status: 'done', title: 'done' }))
  const dropped = confirmed(); dropped.record(records.close({ status: 'dropped', title: 'dropped' }))
  return [
    ['a work message that was never filed', unfiled.state(), PENDING],
    ['a draft only', draftOnly.state(), PENDING],
    ['a pending card', pending.state(), PENDING],
    ['done', done.state(), PENDING],
    ['dropped', dropped.state(), PENDING],
  ]
}

// Calls that need a confirmed card, and calls that stay open in every unconfirmed state.
const WORK = [
  ['pwsh', { command: 'Get-ChildItem' }], ['write', { file_path: 'x.txt', content: 'x' }], ['edit', { file_path: 'x.txt' }],
  ['apply_patch', { input: '*** Begin Patch' }], ['subagent', {}], ['subagent_fork', {}],
  ['timeline_tree', { action: 'start', title: 'x' }], ['timeline_tasks', { tasks: [{ id: 't01', title: 'x' }] }],
  ['timeline_reply', { id: 'a1', text: 'x' }], ['cua', {}], ['plugin_manager', { action: 'list_plugins' }],
  ['virtual_dsh', { action: 'start' }], ['schedule_create', {}], ['schedule_edit', {}], ['enter_worktree', {}],
  ['exit_worktree', {}], ['send_message', { agent: 'lead', message: 'x' }], ['job_kill', { job_id: 'j1' }],
  ['present', { files: [] }], ['no_such_tool', {}], ['mcp__no_such_server__do', {}],
  ['task', { action: 'assign' }], ['task', { action: 'sleep' }],
  ['task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }], ['task', { action: 'made-up' }], ['task', {}],
  ['project_cards', { action: 'propose' }], ['project_cards', { action: 'write', items: [] }],
  ['project_cards', { action: 'setup', status: 'guiding' }], ['project_cards', { action: 'suggest', draft: 'd1' }],
  ['project_cards', { action: 'clarify' }], ['project_cards', { action: 'made-up' }], ['project_cards', {}],
  ['context', { op: 'append', text: 'x' }], ['context', { op: 'compact' }], ['context', {}],
  ['deep_ptc_tools', { action: 'made-up' }],
  ['board', { action: 'post' }], ['board', { action: 'update' }], ['board', { action: 'release' }],
  ['board', { action: 'complete' }], ['board', { action: 'reopen' }], ['board', { action: 'made-up' }],
  ['board', {}],
]
const OPEN = [
  ['read', { file_path: 'x' }], ['glob', { pattern: '**' }], ['grep', { pattern: 'x' }], ['read_image', { file_path: 'x.png' }],
  ['skill', { name: 'poteto-mode' }], ['web_search', { queries: ['x'] }], ['web_fetch', { url: 'https://example.com' }],
  ['session_search', { query: 'x' }], ['session_trace', {}], ['session_event_search', { query: 'x' }],
  ['session_event_read', { seq: 1 }], ['session_event_trace', { seq: 1 }], ['list_agents', {}],
  ['list_subagent_models', {}], ['job_list', {}], ['job_output', { job_id: 'j1' }],
  ['list_mcp_resources', { server: 'x' }], ['list_mcp_resource_templates', { server: 'x' }],
  ['read_mcp_resource', { server: 'x', uri: 'y' }], ['schedule_list', {}], ['schedule_view', { id: 'x' }],
  ['cordis_inspect', { query: {} }], ['timeline_read', {}], ['timeline_pull', {}],
  ['ui_card', { kind: 'question', title: 'Q' }], ['ask_user_question', { questions: [] }],
  ['task', { action: 'read' }], ['task', { action: 'source', ref: 'm1' }], ['task', { action: 'ask' }],
  ['task', { action: 'file', items: [] }], ['task', { action: 'propose' }], ['task', { action: 'keep' }],
  ['task', { action: 'adjust' }], ['task', { action: 'progress' }], ['task', { action: 'pause' }],
  ['task', { action: 'resume' }], ['task', { action: 'report' }], ['task', { action: 'complete' }],
  ['project_cards', { action: 'read' }], ['context', { op: 'list' }], ['deep_ptc_tools', { action: 'search' }],
  ['deep_ptc_tools', { action: 'skills' }], ['deep_ptc_tools', { action: 'load' }],
  ['board', { action: 'list' }], ['board', { action: 'get', id: 'T1' }], ['board', { action: 'claim', id: 'T1' }],
  ['run_code', { code: 'await tools.read({ file_path: "x" })' }],
]

// The tool pre-execute decision point of the confirmation gate, with a fixed task state.
function gate(state) {
  const listeners = new Map()
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {} } }
  installConfirmGate(ctx, { applies: () => true, tasks: { api: { enabled: () => true, read: () => state } } })
  const pre = listeners.get('tools/pre-execute')
  const allow = () => ({ kind: 'allow' })
  return (name, args = {}) => pre({ name, arguments: args, agent: { session } }, allow)
}

test('the whitelist is one exported table with four classes, and composite tools are judged by action', () => {
  assert.ok(Object.isFrozen(UNCONFIRMED_TOOL_POLICY), 'the policy is exported and frozen')
  assert.deepEqual(toolNamesOf(READ_ONLY).slice(0, 3), ['read', 'glob', 'grep'])
  assert.ok(toolNamesOf(READ_ONLY).includes('run_code'), 'the program entry is allowed')
  assert.equal(unconfirmedAccess('run_code', { code: 'return 1' }), READ_ONLY)
  for (const name of ['read', 'glob', 'grep', 'skill', 'web_search', 'web_fetch', 'timeline_read', 'timeline_pull']) {
    assert.equal(unconfirmedAccess(name, {}), READ_ONLY, name)
  }
  assert.equal(unconfirmedAccess('ui_card', { kind: 'question' }), CARD_ASK)
  for (const [name, args] of [['pwsh', {}], ['write', {}], ['edit', {}], ['apply_patch', {}], ['subagent', {}],
    ['timeline_tree', {}], ['timeline_tasks', {}], ['cua', {}], ['plugin_manager', {}]]) {
    assert.equal(unconfirmedAccess(name, args), REFUSED, name)
  }
  assert.equal(unconfirmedAccess('never_heard_of_it', {}), REFUSED, 'unknown tools are refused by default')
  assert.equal(unconfirmedAccess('toString', {}), REFUSED)
  assert.equal(unconfirmedAccess('task', { action: 'read' }), READ_ONLY)
  assert.equal(unconfirmedAccess('task', { action: 'file' }), CARD_ASK)
  assert.equal(unconfirmedAccess('task', { action: 'complete' }), CARD_ASK)
  assert.equal(unconfirmedAccess('task', { action: 'assign' }), REFUSED)
  assert.equal(unconfirmedAccess('task', { action: 'sleep' }), REFUSED)
  assert.equal(unconfirmedAccess('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }), REFUSED)
  assert.equal(unconfirmedAccess('task', { action: 'make-up' }), REFUSED)
  assert.equal(unconfirmedAccess('project_cards', { action: 'read' }), READ_ONLY)
  for (const action of ['propose', 'write', 'setup', 'suggest', 'clarify', 'made-up']) {
    assert.equal(unconfirmedAccess('project_cards', { action }), REFUSED, `project_cards ${action}`)
  }
  assert.equal(unconfirmedAccess('context', { op: 'list' }), READ_ONLY)
  assert.equal(unconfirmedAccess('context', { op: 'append' }), REFUSED, 'a mixed tool is refused outside its read-only action')
  assert.equal(unconfirmedAccess('deep_ptc_tools', { action: 'search' }), READ_ONLY)
  assert.equal(unconfirmedAccess('deep_ptc_tools', { action: 'nope' }), REFUSED)
  assert.equal(unconfirmedAccess('board', { action: 'list' }), READ_ONLY)
  assert.equal(unconfirmedAccess('board', { action: 'get', id: 'T1' }), READ_ONLY)
  assert.equal(unconfirmedAccess('board', { action: 'claim', id: 'T1' }), PRE_CARD)
  for (const action of ['post', 'update', 'release', 'complete', 'reopen', 'made-up']) {
    assert.equal(unconfirmedAccess('board', { action }), REFUSED, `board ${action}`)
  }
  assert.equal(unconfirmedAccess('board', {}), REFUSED)
})

test('run_code is the allowed program entry; each nested tool call is still judged at pre-execute', () => {
  const at = gate(unconfirmed()[0][1])
  assert.equal(unconfirmedAccess('run_code', { code: 'return 1' }), READ_ONLY)
  assert.equal(isAllowedUnconfirmed('run_code', {}), true)
  assert.equal(at('run_code', { code: 'await tools.read({ file_path: "x" })' }).kind, 'allow', 'the entry itself passes')
  assert.equal(at('read', { file_path: 'x' }).kind, 'allow', 'a nested read-only call passes')
  assert.equal(at('task', { action: 'read' }).kind, 'allow', 'a nested task read passes')
  assert.equal(at('ui_card', { kind: 'question', title: 'Q' }).kind, 'allow', 'a nested card passes')
  const write = at('write', { file_path: 'x', content: 'x' })
  assert.equal(write.kind, 'deny', 'a nested write is still refused')
  assert.equal(write.reason, refusalFor(unconfirmed()[0][1], { name: 'write' }))
  assert.match(write.reason, /^DENIED\[TASK_UNCONFIRMED\]\nblocked_tool: write\nphase: none\n/u)
  assert.equal(at('pwsh', { command: 'Get-ChildItem' }).kind, 'deny', 'a nested shell is still refused')
  assert.equal(at('task', { action: 'assign' }).kind, 'deny', 'a nested delegation is still refused')
})

test('every unconfirmed state refuses work calls at the gate and keeps read-only and card calls open', () => {
  for (const [label, state, reason] of unconfirmed()) {
    assert.equal(refusalFor(state), reason, label)
    const at = gate(state)
    for (const [name, args] of WORK) {
      const decision = at(name, args)
      assert.equal(decision.kind, 'deny', `${label}: ${name} ${JSON.stringify(args)} should be refused`)
      assert.equal(decision.reason, refusalFor(state, { name }), `${label}: ${name} reason`)
    }
    for (const [name, args] of OPEN) {
      assert.equal(at(name, args).kind, 'allow', `${label}: ${name} ${JSON.stringify(args)} stays open`)
    }
  }
})

test('the state fixtures cover the pending, done and dropped reads', () => {
  const cases = unconfirmed()
  assert.deepEqual(cases.map(([label, state]) => [label, taskStatus(state)]), [
    ['a work message that was never filed', 'none'], ['a draft only', 'pending'], ['a pending card', 'pending'],
    ['done', 'done'], ['dropped', 'dropped'],
  ])
})

test('a user message after confirmation keeps the card confirmed and the gate open for work', () => {
  const l = confirmed()
  l.say('顺便把别的也改了。')
  const state = l.state()
  assert.equal(taskStatus(state), 'confirmed')
  assert.equal(refusalFor(state), undefined)
  const at = gate(state)
  assert.equal(at('write', { file_path: 'x.txt', content: 'x' }).kind, 'allow')
  assert.equal(at('pwsh', { command: 'Get-ChildItem' }).kind, 'allow')
})

test('a confirmed task card opens every board action', () => {
  const at = gate(confirmed().state())
  for (const action of ['list', 'get', 'post', 'claim', 'update', 'release', 'complete', 'reopen']) {
    assert.equal(at('board', { action, id: 'T1' }).kind, 'allow', action)
  }
})

test('the refusal uses structured DENIED[TASK_UNCONFIRMED] text with blocked_tool, phase, all shells and next steps', () => {
  const cases = unconfirmed()
  for (const [label, state, reason] of cases) {
    assert.equal(refusalFor(state), reason, `${label}: omitting exec returns PENDING`)
    const status = taskStatus(state)
    const decision = gate(state)('pwsh', { command: 'Get-ChildItem' })
    assert.equal(decision.kind, 'deny', label)
    assert.equal(decision.reason, refusalFor(state, { name: 'pwsh' }))
    assert.match(decision.reason, /^DENIED\[TASK_UNCONFIRMED\]\n/u, label)
    assert.ok(decision.reason.includes('blocked_tool: pwsh'), `${label}: blocked_tool`)
    assert.ok(decision.reason.includes(`phase: ${status}`), `${label}: phase`)
    for (const shell of ['pwsh', 'bash', 'zsh', 'fl_bash']) {
      assert.match(decision.reason, new RegExp(`shells_blocked:.*\\b${shell}\\b`, 'u'), `${label}: ${shell}`)
    }
    assert.match(decision.reason, /even read-only commands/u, label)
    assert.match(decision.reason, /^do_not:.*retry/mu, label)
    for (const next of ['task(action=ask)', 'task(action=file)', 'task(action=propose)', 'task(action=read)', 'ui_card', 'board(list|get|claim)']) {
      assert.ok(decision.reason.includes(`next_allowed_calls:`) && decision.reason.includes(next), `${label}: next ${next}`)
    }
    assert.match(decision.reason, /plan approval.*typed yes/u, label)

    const flBash = refusalFor(state, { name: 'fl_bash' })
    assert.ok(flBash.includes('blocked_tool: fl_bash'), `${label}: fl_bash blocked_tool`)
    assert.ok(flBash.includes(`phase: ${status}`), `${label}: fl_bash phase`)
  }
  assert.match(WAS_CONFIRMED, /^DENIED\[TASK_UNCONFIRMED\]\n/u)
  assert.match(WAS_CONFIRMED, /phase: was-confirmed/u)
  for (const shell of ['pwsh', 'bash', 'zsh', 'fl_bash']) {
    assert.match(WAS_CONFIRMED, new RegExp(`shells_blocked:.*\\b${shell}\\b`, 'u'), `WAS_CONFIRMED: ${shell}`)
  }
  assert.ok(WAS_CONFIRMED.includes('task(action=keep)'))
})

test('an unreadable task state refuses work by default and still lets read-only calls through', () => {
  const at = gate(undefined)
  assert.equal(refusalFor(undefined), UNAVAILABLE)
  assert.match(UNAVAILABLE, /^DENIED\[TASK_UNCONFIRMED\]\n/u)
  assert.ok(UNAVAILABLE.includes('phase: unavailable'))
  assert.ok(UNAVAILABLE.includes('next_allowed_calls: task(action=read)'))
  assert.equal(at('write').kind, 'deny')
  assert.equal(at('write').reason, refusalFor(undefined, { name: 'write' }))
  assert.ok(at('write').reason.includes('blocked_tool: write'))
  assert.ok(at('write').reason.includes('phase: unavailable'))
  assert.ok(at('write').reason.includes('next_allowed_calls: task(action=read)'))
  assert.equal(at('pwsh').kind, 'deny')
  assert.equal(at('no_such_tool').kind, 'deny')
  assert.equal(at('read').kind, 'allow')
  assert.equal(at('ui_card').kind, 'allow')
})

test('refusesWork follows the whitelist by default instead of a list of known work tools', () => {
  for (const [name, args] of [['cua', {}], ['plugin_manager', {}], ['timeline_tree', {}], ['timeline_tasks', {}],
    ['no_such_tool', {}], ['task', { action: 'assign' }], ['task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }]]) {
    assert.equal(refusesWork(name, args), true, name)
  }
  for (const [name, args] of [['read', {}], ['ui_card', {}], ['task', { action: 'read' }], ['project_cards', { action: 'read' }]]) {
    assert.equal(refusesWork(name, args), false, name)
  }
})

// ---- The two older gates keep their own decisions ---------------------------------------------

test('the card wait gate still refuses only what its own isMutating list calls work', () => {
  const listeners = new Map()
  const ctx = { on: (name, fn) => { listeners.set(name, fn) }, effect() {}, logger: { debug() {} } }
  const outbox = createOutbox({ awaiting: () => true })
  installGate(ctx, { awaiting: () => true, busy: () => false, applies: () => true, outbox, pollMs: 100000 })
  const pre = listeners.get('tools/pre-execute')
  const allow = () => ({ kind: 'allow' })
  const at = (name, args = {}) => pre({ name, arguments: args, agent: { id: 'a1', session } }, allow)
  assert.equal(at('bash').kind, 'deny')
  assert.equal(at('bash').reason, CARD_WAITS)
  assert.equal(at('project_cards', { action: 'write' }).kind, 'deny')
  assert.equal(at('project_cards', { action: 'read' }).kind, 'allow')
  assert.equal(at('read').kind, 'allow')
})

test('CARD_WAITS refuses board writes, plugin_manager, job_kill, present and timeline writes while board reads stay open', () => {
  const listeners = new Map()
  const ctx = { on: (name, fn) => { listeners.set(name, fn) }, effect() {}, logger: { debug() {} } }
  const outbox = createOutbox({ awaiting: () => true })
  installGate(ctx, { awaiting: () => true, busy: () => false, applies: () => true, outbox, pollMs: 100000 })
  const pre = listeners.get('tools/pre-execute')
  const allow = () => ({ kind: 'allow' })
  const at = (name, args = {}) => pre({ name, arguments: args, agent: { id: 'a1', session } }, allow)
  const refused = [
    ['board', { action: 'post' }], ['board', { action: 'update' }], ['board', { action: 'release' }],
    ['board', { action: 'complete' }], ['board', { action: 'reopen' }], ['board', { action: 'made-up' }], ['board', {}],
    ['plugin_manager', { action: 'list_plugins' }], ['job_kill', { job_id: 'j1' }], ['present', { files: [] }],
    ['timeline_tree', { action: 'start', title: 'x' }], ['timeline_reply', { id: 'a1', text: 'x' }],
    ['cua', { method: 'click' }], ['change_host', {}],
  ]
  for (const [name, args] of refused) {
    const decision = at(name, args)
    assert.equal(decision.kind, 'deny', `${name} ${JSON.stringify(args)} is refused while a card waits`)
    assert.equal(decision.reason, CARD_WAITS, `${name} ${JSON.stringify(args)} uses the CARD_WAITS denial`)
    assert.equal(isMutating(name, args), true, `${name} ${JSON.stringify(args)} is mutating`)
  }
  const open = [
    ['board', { action: 'list' }], ['board', { action: 'get', id: 'T1' }], ['board', { action: 'claim', id: 'T1' }],
    ['cua', { method: 'getCapabilities' }], ['cua', { method: 'screenshot' }],
    ['send_message', { agent: 'lead', message: 'x' }], ['timeline_tasks', { tasks: [] }],
    ['timeline_read', {}], ['timeline_pull', {}], ['read', {}],
  ]
  for (const [name, args] of open) {
    assert.equal(at(name, args).kind, 'allow', `${name} ${JSON.stringify(args)} stays open while a card waits`)
    assert.equal(isMutating(name, args), false, `${name} ${JSON.stringify(args)} is not mutating`)
  }
})

test('the user pause gate still refuses its own work set and keeps send_message and timeline_tasks hold-only', () => {
  assert.equal(advancesWork('send_message', {}), true)
  assert.equal(advancesWork('timeline_tasks', { tasks: [] }), true)
  assert.equal(advancesWork('read', {}), false)
  const l = confirmed()
  l.record(records.hold({ source: 'panel', reason: 'wait' }))
  const listeners = new Map()
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {} } }
  installExecutionGate(ctx, { applies: () => true, tasks: { api: { enabled: () => true, read: () => l.state() } } })
  const pre = listeners.get('tools/pre-execute')
  const allow = () => ({ kind: 'allow' })
  const at = (name, args = {}) => pre({ name, arguments: args, agent: { session } }, allow)
  assert.equal(at('write').kind, 'deny')
  assert.equal(at('write').reason, HELD)
  assert.equal(at('send_message', {}).kind, 'deny')
  assert.equal(at('timeline_tasks', { tasks: [] }).kind, 'deny')
  assert.equal(at('task', { action: 'sleep' }).kind, 'deny')
  assert.equal(at('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }).kind, 'deny')
  assert.equal(at('read').kind, 'allow')
  assert.equal(at('task', { action: 'read' }).kind, 'allow')
  assert.equal(at('task', { action: 'resume' }).kind, 'allow')
  assert.equal(at('ui_card', { kind: 'question', title: 'Q' }).kind, 'allow')
})
