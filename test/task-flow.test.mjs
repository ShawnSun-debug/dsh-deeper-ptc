// The task card end to end through the tool and the card command: file → propose → revise → confirm →
// adjust → progress → complete; then continuation, deep sleep and the feature tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANSWERED, LEDGER_EVENT, blankLedger, foldLedger, isWaiting, latestOf, records as ledgerRecords, waiting } from '../lib/interaction/ledger-state.mjs';
import { act, ledgerRuntime } from '../lib/interaction/ledger.mjs';
import { CARD_SOURCE, CHANNELS, SYSTEM_SOURCE } from '../lib/interaction/sources.mjs';
import { TASK_EVENT, blankTask, currentVersion, foldTask, records, taskStatus } from '../lib/tasks/task-state.mjs';
import { taskToolDefinition } from '../lib/tasks/task-tool.mjs';
import { registerTaskHandlers } from '../lib/tasks/task-handlers.mjs';
import { taskRuntime } from '../lib/tasks/task-tool.mjs';
import { installContinuation } from '../lib/tasks/continuation.mjs';
import { continuationPolicy, resumeKick } from '../lib/tasks/task-context.mjs';
import { SLEEP_EVENT, blankSleep, foldSleep, parseSleepState, records as sleepRecords, runCap } from '../lib/sleep/sleep-state.mjs';
import { DEFAULT_WAIT_MINUTES, MAX_WAIT_MINUTES, runWaitCapMs } from '../lib/sleep/sleep-limits.mjs';
import { SLEEP_CONFIRM, readSleepConfirmAnswer, readSleepConfirmInput } from '../lib/sleep/sleep-body.mjs';
import { SLEEP_RULES, apply as applySleep, install as installSleep, sleepRuntime } from '../lib/sleep/sleep-context.mjs';
import { unfiledText } from '../lib/tasks/task-text.mjs';
import { settingsOf } from '../lib/core/settings.mjs';
import { FEATURES, FEATURE_TREE, featureTree } from '../lib/core/features.mjs';
import { cardDecisions } from '../lib/cards/decisions.mjs';
import { memoryLedger } from './harness.mjs';

test('host shutdown is revision-only even through raw commands and mobile decisions, then a changed scope needs confirmation', async () => {
  const c = conversation();
  const restore = installed(c);
  try {
    c.say('更新插件');
    const refused = await c.call({ action: 'file', requiresHostShutdown: true, reason: '需要释放正在使用的文件',
      items: [{ section: 'goal', text: '更新插件', quote: '更新插件' },
        { section: 'acceptance', text: '检查版本', inferred: true }] });
    assert.equal(taskStatus(c.task()), 'pending');
    const card = latestOf(c.cards(), refused.card);
    assert.equal(card.requiresHostShutdown, true);
    assert.equal(card.note, '需要释放正在使用的文件');
    const [mobile] = cardDecisions(c.cards(), 'zh');
    assert.equal(mobile.tone, 'danger');
    assert.deepEqual(mobile.buttons.map(b => b.id), ['revise']);
    assert.equal((await c.answer(card.id, { decision: 'confirm' })).kind, 'error');
    assert.equal(currentVersion(c.task()), undefined);
    const note = '只准备更新包，由我重启';
    const revision = mobile.build('revise', { revision: note }).payload.answers;
    assert.equal((await c.answer(card.id, revision)).kind, 'success');
    await c.call({ action: 'file', items: [{ section: 'context', text: 'Windows', inferred: true }] });
    const retry = await c.call({ action: 'propose' });
    assert.equal(latestOf(c.cards(), retry.card).requiresHostShutdown, true);
    c.say(note);
    await c.unanswerWaiting();
    await c.call({ action: 'file', items: [{ id: 'G1', section: 'goal', text: note, quote: note }] });
    const revised = await c.call({ action: 'propose' });
    assert.equal(taskStatus(c.task()), 'pending');
    assert.equal((await c.answer(revised.card, { decision: 'confirm' })).kind, 'success');
    assert.equal(currentVersion(c.task()).items[0].text, note);
  } finally { restore(); }
});

test('discovering host shutdown mid-task stops continuation even after chat interrupts the warning', async () => {
  const c = conversation();
  const restore = installed(c);
  try {
    await c.call({ action: 'file', items: [{ section: 'goal', text: 'Restart a virtual DSH', inferred: true },
      { section: 'acceptance', text: 'Check the version', inferred: true }] });
    const normal = await c.call({ action: 'propose' });
    assert.equal((await c.answer(normal.card, { decision: 'confirm' })).kind, 'success');
    const refused = await c.call({ action: 'propose', requiresHostShutdown: true, reason: 'Would interrupt the active host' });
    assert.equal((await c.answer(refused.card, { decision: 'confirm' })).kind, 'error');
    c.say('继续');
    assert.equal(taskStatus(c.task()), 'pending');
    assert.equal((await c.call({ action: 'read' })).draft.requiresHostShutdown, true);
    for (const action of ['sleep', 'keep', 'complete', 'assign', 'adjust']) await assert.rejects(c.call({ action }), /revise/);
    assert.equal(currentVersion(c.task()).v, 1);
  } finally { restore(); }
});

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };

// One conversation log: every event goes through both folds, in order.
function conversation() {
  let task = blankTask();
  const delivered = [];
  const store = memoryLedger({ afterEvent: event => { task = foldTask(task, event); } });
  const event = data => store.event(data);
  const api = { enabled: () => true, read: () => task, async append(_s, record) { event({ type: TASK_EVENT, data: record }); },
    ctx: { logger: { warn() {} }, get: () => undefined } };
  const agent = { id: 'a1', session, steer: message => delivered.push(message) };
  const say = text => event({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: 'r' + store.seq } } });
  const tool = taskToolDefinition({ api });
  const call = args => tool.execute(args, { agent, rootCallId: 'root' });
  const answer = async (id, answers, via = 'chat') => {
    const version = latestOf(store.read(), id);
    return act({ logger: { warn() {} } }, { agent, rawInput: JSON.stringify({ id, rev: version.rev, action: 'answer', answers, sessionId: session.id, via }) }, store);
  };
  // What installUnanswered does on session/event in a real conversation: the user's message retires
  // every waiting card before the next tool call.
  const unanswerWaiting = async () => {
    for (const version of waiting(store.read())) {
      await act({ logger: { warn() {} } }, { agent, rawInput: JSON.stringify({ id: version.id, rev: version.rev, action: 'unanswer', sessionId: session.id, via: 'message' }) }, store);
    }
  };
  return { store, api, agent, say, call, answer, unanswerWaiting, delivered, event, task: () => task, cards: () => store.read() };
}

async function requestRevision(c, answers) {
  c.say('检查数据库');
  await c.call({ action: 'file', items: [
    { section: 'goal', text: '检查数据库', quote: '检查数据库' },
    { section: 'acceptance', text: '报告连接结果', inferred: true },
  ] });
  const posted = await c.call({ action: 'propose' });
  assert.equal((await c.answer(posted.card, { decision: 'revise', ...answers })).kind, 'success');
  // Feed the actual command delivery back through the host surface. No extra chat message.
  const data = c.delivered.at(-1);
  const event = c.event({ type: 'user/message', surfaceOp: 'append', data });
  return { ref: 'm' + event.seq, data };
}

test('#105 overall and per-item notes are quotable without the card title, old item or instructions', async () => {
  const c = conversation(), restore = installed(c);
  try {
    const note = '我只是不要报告，没说不要md', detail = '保留 «md» = 原文';
    const { ref, data } = await requestRevision(c, { note, notes: { A1: detail } });
    const original = session.eventAt;
    try {
      session.eventAt = () => ({ data });
      assert.equal((await c.call({ action: 'source', ref })).text, [note, detail].join('\n'));
    } finally { if (original) session.eventAt = original; else delete session.eventAt; }
    const first = await c.call({ action: 'file', items: [
      { id: 'A1', text: '只保留文件', quote: note, from: ref },
      { section: 'context', text: '旧描述', quote: '报告连接结果', from: ref },
    ] });
    assert.equal(first.rejected.length, 1);
    assert.match(first.rejected[0], /items\.1/);
    assert.equal(first.unfiled[0].ref, ref);
    await assert.rejects(c.call({ action: 'propose' }), /File or skip/);
    const second = await c.call({ action: 'file', items: [{ section: 'constraint', text: detail, quote: detail }] });
    assert.equal(second.rejected, undefined);
    assert.match(second.next, /action=propose/);
    await assert.rejects(c.call({ action: 'adjust' }), /draft.*propose/i);
    const revised = await c.call({ action: 'propose' });
    assert.equal((await c.answer(revised.card, { decision: 'confirm' })).kind, 'success');
    assert.deepEqual(currentVersion(c.task()).items.slice(1).map(item => item.from), [ref, ref]);
    assert.deepEqual(unfiledText(c.task()), []);
  } finally { restore(); }
});

test('#105 a later revision supersedes old wording and can be a single complete character', async () => {
  const c = conversation(), restore = installed(c);
  try {
    const { ref } = await requestRevision(c, { notes: { G1: '检查连接', A1: '只给结论' } });
    const first = await c.call({ action: 'file', items: [
      { id: 'G1', text: '检查连接', quote: '检查连接', from: ref },
      { id: 'A1', text: '只给结论', quote: '只给结论', from: ref },
    ] });
    assert.equal(first.rejected, undefined);
    const posted = await c.call({ action: 'propose' });
    await c.answer(posted.card, { decision: 'revise', notes: { A1: '简' } });
    c.event({ type: 'user/message', data: c.delivered.at(-1) });
    const second = await c.call({ action: 'file', items: [{ id: 'A1', text: '简明说明', quote: '简' }] });
    assert.equal(second.rejected, undefined);
    assert.equal(second.unfiled, undefined);
    assert.ok((await c.call({ action: 'propose' })).card);
  } finally { restore(); }
});

test('#105 replay reads prior structured receipts only from card answers', () => {
  const receipt = { v: 1, kind: 'task-confirm', event: 'revision-requested', answers: { decision: 'revise', note: '只跑测试' } };
  const text = '[Card answer: task-confirm-42]\n[Deep PTC result] ' + JSON.stringify(receipt) + '\nOverall: «只跑测试»';
  const replay = (kind, value) => foldTask(blankTask(), { type: 'user/message', seq: 42,
    data: { source: { kind }, content: [{ type: 'text', text: value }] } });
  assert.equal(replay(CARD_SOURCE, text).messages[0].text, '只跑测试');
  assert.equal(replay('user', text).messages[0].text, text);
  assert.equal(replay('user', text).messages[0].revision, undefined);
  assert.deepEqual(replay(CARD_SOURCE, text.replace('{"v"', '{broken')).messages, []);
  assert.equal(replay(CARD_SOURCE, 'Question\nQ1 = «原有答案»').messages[0].text, '原有答案');
});

test('#105 rejected revision cannot silently repost an old draft, an explicit skip can resolve a retry', async () => {
  const c = conversation(), restore = installed(c);
  try {
    const note = '你再试一下';
    const { ref } = await requestRevision(c, { note });
    await assert.rejects(c.call({ action: 'propose' }), /你再试一下/);
    const result = await c.call({ action: 'file', items: [{ id: 'G1', text: '重试', quote: '重新连接' }] });
    assert.match(result.next, /action=file/);
    assert.doesNotMatch(result.next, /action=propose/);
    assert.deepEqual(result.unfiled, [{ ref, unfiled: [note] }]);
    for (let i = 0; i < 20; i++) c.say('消息' + i);
    await assert.rejects(c.call({ action: 'propose' }), /你再试一下/);
    await c.call({ action: 'file', skip: [{ from: ref, quote: note }] });
    const card = await c.call({ action: 'propose' });
    assert.equal(taskStatus(c.task()), 'pending');
    assert.equal((await c.answer(card.card, { decision: 'confirm' })).kind, 'success');
  } finally { restore(); }
});

test('#105 file reports missing fields and keeps rejected item indices aligned', async () => {
  const c = conversation(), restore = installed(c);
  try {
    const result = await c.call({ action: 'file', items: [
      { section: 'unknown', text: 'X' }, { section: 'goal', text: 'Y', quote: '不存在' },
    ] });
    assert.ok(result.missingGoal && result.missingAcceptance);
    assert.match(result.rejected[1], /^items\.1/);
    assert.match(result.next, /action=file/);
    const partial = await c.call({ action: 'file', items: [{ section: 'goal', text: 'Y', inferred: true }] });
    assert.ok(!partial.missingGoal && partial.missingAcceptance);
    assert.doesNotMatch(partial.next, /action=propose/);
  } finally { restore(); }
});

function installed(c) {
  const prior = { store: ledgerRuntime.store, api: taskRuntime.api };
  ledgerRuntime.store = c.store;
  taskRuntime.api = c.api;
  const off = registerTaskHandlers();
  return () => { off(); ledgerRuntime.store = prior.store; taskRuntime.api = prior.api; };
}

test('a task card goes from the user\'s words to a confirmed card, survives a revision, and closes only with every check passed', async () => {
  const c = conversation();
  const restore = installed(c);
  try {
    c.say('把导入器的冒烟测试跑一遍。必须用 fixtures 目录。最后报告行数和退出码。');
    assert.equal(taskStatus(c.task()), 'none');
    const filed = await c.call({ action: 'file', items: [
      { section: 'goal', text: 'Run the importer smoke test', quote: '把导入器的冒烟测试跑一遍' },
      { section: 'constraint', text: 'Use the fixtures directory', quote: '必须用 fixtures 目录' },
      { section: 'acceptance', text: 'Report the row count and exit code', quote: '最后报告行数和退出码' },
      { section: 'goal', text: 'Made up', quote: '这句话用户没说过' }] });
    assert.equal(filed.items, 3);
    assert.match(filed.rejected.join(' '), /not in/u, 'a quote the user never wrote is refused');
    assert.equal(taskStatus(c.task()), 'pending');
    assert.equal(c.task().draft.items[0].from, 'm1', 'every item points at the message it quotes');

    const proposed = await c.call({ action: 'propose' });
    assert.equal(isWaiting(latestOf(c.cards(), proposed.card)), true);
    await assert.rejects(c.call({ action: 'file', items: [{ section: 'context', text: 'x', inferred: true }] }), /waits for the user/u,
      'nothing is filed while the card waits');

    assert.equal((await c.answer(proposed.card, { decision: 'revise', note: '还要检查日志里没有报错。' })).kind, 'success');
    assert.equal(taskStatus(c.task()), 'pending', 'a revision keeps the draft');
    assert.equal(c.delivered.at(-1).source.kind, CARD_SOURCE);
    c.event({ type: 'user/message', data: c.delivered.at(-1) });
    await c.call({ action: 'file', items: [{ section: 'acceptance', text: 'The log has no errors', quote: '还要检查日志里没有报错' }] });
    const again = await c.call({ action: 'propose' });
    assert.equal((await c.answer(again.card, { decision: 'confirm' })).kind, 'success');
    assert.equal(taskStatus(c.task()), 'confirmed');
    const v1 = currentVersion(c.task());
    assert.equal(v1.via, 'new');
    assert.deepEqual(v1.items.map(item => item.id), ['G1', 'C1', 'A1', 'A2']);
    assert.match(c.delivered.at(-1).content[0].text, /confirm/iu);

    // The user writes after confirming: the card stays confirmed; no new confirmation is needed.
    c.say('顺便说一下，今天网络比较慢。');
    assert.equal(taskStatus(c.task()), 'confirmed');

    // Progress survives an adjustment for items it keeps word for word.
    await c.call({ action: 'progress', done: [{ id: 'G1', evidence: 'smoke test ran' }] });
    await assert.rejects(c.call({ action: 'progress', done: ['G9'] }), /unknown item G9/u);
    const adjusted = await c.call({ action: 'adjust', reason: 'The fixtures moved', rows: [{ op: 'edit', id: 'C1', text: 'Use test/fixtures', because: 'moved' }] });
    assert.equal(currentVersion(c.task()).v, 1, 'the card stays as it is until the user applies the change');
    await c.answer(adjusted.card, { decision: 'apply' });
    const adjustedVersion = currentVersion(c.task());
    assert.equal(adjustedVersion.v, 2);
    assert.equal(adjustedVersion.via, 'adjust');
    assert.equal(adjustedVersion.items.find(item => item.id === 'C1').text, 'Use test/fixtures');
    assert.ok(c.task().progress.G1, 'G1 kept its progress');

    const { checklist } = await c.call({ action: 'complete' });
    assert.deepEqual(checklist.map(item => item.id), ['G1', 'A1', 'A2']);
    await assert.rejects(c.call({ action: 'complete', verdicts: [{ id: 'G1', pass: true }] }), /missing A1 A2/u);
    await assert.rejects(c.call({ action: 'complete', verdicts: [{ id: 'G1', pass: true }, { id: 'A1', pass: true }, { id: 'A2', pass: false }] }), /A2 did not pass/u);
    const closed = await c.call({ action: 'complete', summary: '1,204 rows, exit 0', verdicts: ['G1', 'A1', 'A2'].map(id => ({ id, pass: true, evidence: 'checked' })) });
    assert.equal(closed.status, 'done');
    assert.equal(taskStatus(c.task()), 'done');
    assert.equal(c.task().tasks.at(-1).summary, '1,204 rows, exit 0');
  } finally { restore(); }
});

test('an adjustment that drops the task closes it; a stale adjustment is refused and the card stays open', async () => {
  const c = conversation();
  const restore = installed(c);
  try {
    await c.api.append(session, records.confirm([{ id: 'G1', section: 'goal', text: 'Ship it' }, { id: 'A1', section: 'acceptance', text: 'It runs' }], 'new'));
    const stale = await c.call({ action: 'adjust', rows: [{ op: 'edit', id: 'A1', text: 'It runs twice', because: 'x' }] });
    await c.api.append(session, records.confirm([{ id: 'G1', section: 'goal', text: 'Ship it now' }, { id: 'A1', section: 'acceptance', text: 'It runs' }], 'adjust'));
    const result = await c.answer(stale.card, { decision: 'apply' });
    assert.match(result.text, /changed since/u);
    assert.equal(isWaiting(latestOf(c.cards(), stale.card)), true);
    await c.store.append(session, ledgerRecords.dismiss(latestOf(c.cards(), stale.card)));

    const drop = await c.call({ action: 'adjust', blocked: true, reason: 'The server is gone', rows: [{ op: 'drop', because: 'nothing to ship to' }] });
    await c.answer(drop.card, { decision: 'apply' });
    assert.equal(taskStatus(c.task()), 'dropped');
    assert.equal(currentVersion(c.task()), undefined);
    assert.equal(c.task().closed.card, drop.card, 'the close names the card the user decided from');
    const decided = latestOf(c.cards(), drop.card);
    assert.equal(decided.phase, ANSWERED, 'the card the user decided from records its own answer');
    assert.equal(decided.dismissed, undefined, 'the task close leaves no reason beside that answer');
  } finally { restore(); }
});

test('a card answer and the user\'s chat message keep the task card confirmed, and stopping pauses the run', () => {
  let state = blankTask();
  let seq = 0;
  const fold = data => { state = foldTask(state, { ...data, seq: ++seq }); };
  fold({ type: TASK_EVENT, data: records.confirm([{ id: 'G1', section: 'goal', text: 'x' }], 'new') });
  fold({ type: 'user/message', data: { content: [{ type: 'text', text: '[Card answer] ok' }], source: { kind: CARD_SOURCE } } });
  assert.equal(taskStatus(state), 'confirmed');
  fold({ type: 'user/message', data: { content: [{ type: 'text', text: '[Deeper PTC · continue] round' }], source: { kind: SYSTEM_SOURCE, channel: CHANNELS.continue } } });
  assert.equal(state.rounds, 1, 'a continuation round counts against the cap');
  fold({ type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } });
  assert.equal(state.paused, true);
  fold({ type: 'user/message', data: { content: [{ type: 'text', text: 'go on' }], source: { kind: 'user', rpcId: 'r' } } });
  assert.equal(state.paused, false, 'the user\'s next message ends the pause');
  assert.equal(taskStatus(state), 'confirmed');
});

// ---- Continuation -----------------------------------------------------------------------------

function continuationHarness({ status = 'confirmed', ...options } = {}) {
  const sent = [];
  const agent = { status: 'idle', inbox: { hasPending: false }, followup: message => sent.push(message) };
  const ctx = { on() {}, effect() {}, get: () => ({ get: () => agent }) };
  let state = blankTask();
  if (status !== 'none') state = foldTask(state, { type: TASK_EVENT, seq: 1, data: records.confirm([{ id: 'G1', section: 'goal', text: 'x' }, { id: 'A1', section: 'acceptance', text: 'y' }], 'new') });
  // Unattended by default, like a subagent finishing its own card; the main conversation without deep
  // sleep passes unattended: () => false.
  const { maybeContinue } = installContinuation(ctx, { read: () => state, applies: () => true, blocked: () => false, unattended: () => true, ...options });
  return { sent, agent, maybeContinue, set: next => { state = next(state); } };
}

async function until(check, timeoutMs = 1000) {
  const end = performance.now() + timeoutMs;
  while (!check() && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 5));
  return check();
}

test('the main conversation without deep sleep waits for the user; their own resume starts one round', async () => {
  const h = continuationHarness({ unattended: () => false });
  assert.equal(await h.maybeContinue(session), false, 'no round after a turn ends');
  assert.equal(h.sent.length, 0);
  const resumed = continuationHarness({ unattended: () => false });
  assert.equal(await resumed.maybeContinue(session, undefined, 'The user resumed execution from the panel.', true), true, 'the resume starts one round');
  assert.match(resumed.sent[0].content[0].text, /Round 1\/256/u);
});

test('only deep sleep on the main card or a subagent conversation starts a round by itself', () => {
  const main = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
  const child = { id: 's2', header: { agentPreset: 'deeper-ptc', parentSession: 's1' } };
  const asleep = continuationPolicy({ sleeping: () => true });
  assert.equal(asleep.unattended(main), true, 'deep sleep runs on the main card');
  assert.equal(asleep.sleeping(main), true);
  assert.equal(asleep.sleeping(child), false, 'deep sleep never covers a subagent');
  assert.equal(asleep.unattended(child), true, 'the subagent still finishes its own card');
  const awake = continuationPolicy({ sleeping: () => false });
  assert.equal(awake.unattended(main), false, 'the main conversation waits for the user');
  assert.equal(awake.sleeping(main), false);
  assert.equal(awake.unattended(child), true, 'a subagent keeps going on its own card');
  const broken = continuationPolicy({ sleeping: () => { throw new Error('no sleep state'); } });
  assert.deepEqual([broken.sleeping(main), broken.unattended(main)], [false, false], 'an unreadable sleep state never starts a round');
});

test('the resume binding starts one round in a conversation that otherwise waits', async () => {
  const h = continuationHarness({ unattended: () => false });
  assert.equal(await resumeKick(h.maybeContinue)(session, 'The user resumed execution from the panel.'), true, 'the binding passes the manual flag');
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].content[0].text, /The user resumed execution from the panel\.[\s\S]*Round 1\/256/u);
});

test('an unattended conversation continues by itself with a continue notice; deep sleep tells the model to decide', async () => {
  const h = continuationHarness();
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].source.channel, CHANNELS.continue);
  assert.match(h.sent[0].content[0].text, /Round 1\/256[\s\S]*Open: G1 A1[\s\S]*ask the user on a card/u);
  const asleep = continuationHarness({ sleeping: () => true, capOf: () => 5 });
  await asleep.maybeContinue(session);
  const text = asleep.sent[0].content[0].text;
  assert.match(text, /Round 1\/5[\s\S]*Checks: 0\/2 done\. Open: G1 \(x\) · A1 \(y\)[\s\S]*Progress check:[\s\S]*verify it before recording task action=progress[\s\S]*change approach after two failures[\s\S]*Deep sleep: decide/u);
  assert.doesNotMatch(text, /end this turn|Do not redo finished items/u, 'the waiting and dedup rules live once, in the system rules');
  assert.match(SLEEP_RULES, /next round waits for it automatically[\s\S]*duplicate work/u);
  assert.match(SLEEP_RULES, /reviewing the remaining task-card items[\s\S]*do not redo finished items/u);
  assert.match(SLEEP_RULES, /after two failed attempts on the same approach/u);
  asleep.set(state => foldTask(state, { type: TASK_EVENT, seq: 2, data: records.progress([{ id: 'G1', evidence: 'checked' }]) }));
  await asleep.maybeContinue(session);
  assert.match(asleep.sent[1].content[0].text, /Checks: 1\/2 done\. Open: A1 \(y\)/u);
});

test('continuation stops for a waiting card, a pause, the cap, a running agent, an unconfirmed card or the switch', async () => {
  const cases = [
    ['blocked', { blocked: () => true }],
    ['cap', { capOf: () => 0 }],
    ['switch', { enabled: () => false }],
    ['not covered', { applies: () => false }],
    ['unconfirmed', { status: 'none' }],
    ['not unattended', { unattended: () => false }],
  ];
  for (const [name, options] of cases) {
    const h = continuationHarness(options);
    await h.maybeContinue(session);
    assert.equal(h.sent.length, 0, name);
  }
  const paused = continuationHarness();
  paused.set(state => ({ ...state, paused: true }));
  await paused.maybeContinue(session);
  assert.equal(paused.sent.length, 0, 'paused');
  const busy = continuationHarness();
  busy.agent.status = 'running';
  await busy.maybeContinue(session);
  assert.equal(busy.sent.length, 0, 'running');
});

test('a round waits for running background jobs and subagents instead of starting over', async () => {
  let working = true;
  const h = continuationHarness({ sleeping: () => true, capOf: () => 5, pendingWork: async () => working ? ['background job job-1'] : [] });
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 0, 'no round while work runs');
  working = false;
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 1, 'the round starts once the work is done');
  const busy = continuationHarness({ pendingWork: async () => ['background job job-1'], recheckMs: 60_000 });
  await busy.maybeContinue(session);
  assert.equal(busy.sent.length, 0, 'an unattended round waits for the work it started too');
  const broken = continuationHarness({ sleeping: () => true, pendingWork: () => { throw new Error('no jobs'); } });
  await broken.maybeContinue(session);
  assert.equal(broken.sent.length, 1, 'a failing check counts as nothing running');
});

test('deep sleep stops waiting at the cap and names the work still running', async () => {
  const h = continuationHarness({ sleeping: () => true, capOf: () => 5, pendingWork: async () => ['background job job-1', 'subagent worker'], waitCapMs: () => 0 });
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 1, 'the round starts after the wait cap');
  assert.match(h.sent[0].content[0].text, /Waited 1 min for work that is still running: background job job-1, subagent worker\. Do not duplicate it/u);
});

test('deep sleep reports the running work it waits for and clears the wait', async () => {
  const waits = [];
  let work = ['background job job-1', 'subagent worker'];
  const h = continuationHarness({ sleeping: () => true, capOf: () => 5, pendingWork: async () => work, onWait: (_session, names) => waits.push(names) });
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 0, 'waiting while work runs');
  assert.deepEqual(waits.at(-1), work, 'the wait reports what it waits for');
  work = [];
  await h.maybeContinue(session);
  assert.equal(h.sent.length, 1, 'the round starts once the work is done');
  assert.deepEqual(waits.at(-1), [], 'the wait is cleared');
});

test('deep sleep re-checks while waiting and continues after the work settles', async () => {
  const sent = [];
  const agent = { status: 'idle', inbox: { hasPending: false }, followup: message => sent.push(message) };
  let onEvent;
  let working = true;
  let checks = 0;
  const ctx = { on: (name, fn) => { if (name === 'session/event') onEvent = fn; }, effect() {}, get: name => name === 'agents' ? { get: () => agent } : undefined };
  const state = foldTask(blankTask(), { type: TASK_EVENT, seq: 1, data: records.confirm([{ id: 'G1', section: 'goal', text: 'x' }], 'new') });
  installContinuation(ctx, { read: () => state, applies: () => true, blocked: () => false, sleeping: () => true,
    pendingWork: async () => { checks += 1; return working ? ['subagent worker'] : []; }, capOf: () => 5, idleMs: 5, recheckMs: 10 });
  onEvent(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
  assert.equal(await until(() => checks >= 3), true, 'the wait re-checked while work ran');
  assert.equal(sent.length, 0, 'waiting for the job or subagent');
  working = false;
  assert.equal(await until(() => sent.length === 1), true, 'continues after it settles');
});

test('a resume note survives the wait and reaches the round that starts', async () => {
  const sent = [];
  const agent = { status: 'idle', inbox: { hasPending: false }, followup: message => sent.push(message) };
  let working = true;
  const ctx = { on() {}, effect() {}, get: name => name === 'agents' ? { get: () => agent } : undefined };
  const state = foldTask(blankTask(), { type: TASK_EVENT, seq: 1, data: records.confirm([{ id: 'G1', section: 'goal', text: 'x' }], 'new') });
  const { maybeContinue } = installContinuation(ctx, { read: () => state, applies: () => true, blocked: () => false, unattended: () => false,
    pendingWork: async () => working ? ['subagent worker'] : [], capOf: () => 5, recheckMs: 10 });
  assert.equal(await maybeContinue(session, undefined, 'Nothing started yet.'), false, 'a conversation that waits starts nothing on its own');
  await maybeContinue(session, undefined, 'The user resumed execution from the panel.', true);
  assert.equal(sent.length, 0, 'waiting for the subagent');
  working = false;
  assert.equal(await until(() => sent.length === 1), true, 'continues after it settles');
  assert.match(sent[0].content[0].text, /The user resumed execution from the panel\.[\s\S]*Round 1\/5/u);
});

// ---- Deep sleep --------------------------------------------------------------------------------

test('deep sleep: the switch, a run and its cap; the user\'s message voids a run and a closed task ends it', () => {
  let state = blankSleep();
  const fold = event => { state = foldSleep(state, event); };
  fold({ type: SLEEP_EVENT, data: sleepRecords.start({ task: 1, rounds: 10, from: 0, at: 1 }) });
  assert.equal(state.phase, 'off', 'no run without the switch');
  fold({ type: SLEEP_EVENT, data: sleepRecords.toggle(true, 2) });
  assert.equal(state.phase, 'idle');
  fold({ type: SLEEP_EVENT, data: sleepRecords.start({ task: 1, rounds: 10, from: 3, card: 'sleep-1', at: 3 }) });
  assert.equal(state.phase, 'running');
  assert.equal(runCap(state), 13);
  const stopped = foldSleep(state, { type: TASK_EVENT, data: records.draft({ requiresHostShutdown: true, items: [] }, []) });
  assert.equal(stopped.phase, 'idle');
  assert.equal(runCap(stopped), undefined);
  fold({ type: 'user/message', data: { source: { kind: CARD_SOURCE } } });
  assert.equal(state.phase, 'running', 'a card answer does not end the run');
  fold({ type: 'user/message', data: { source: { kind: 'user' } } });
  assert.equal(state.phase, 'idle');
  assert.equal(state.ended, 'void');
  fold({ type: SLEEP_EVENT, data: sleepRecords.start({ task: 2, rounds: 5, at: 4 }) });
  fold({ type: TASK_EVENT, data: records.close({ status: 'done' }) });
  assert.equal(state.phase, 'done');
  assert.equal(state.runs, 2);
  fold({ type: SLEEP_EVENT, data: sleepRecords.toggle(false, 5) });
  assert.deepEqual([state.on, state.phase, state.run], [false, 'off', undefined]);
  fold({ type: SLEEP_EVENT, data: { v: 1, op: 'toggle', on: true } });
  assert.equal(state.on, true, 'a switch written by an earlier release carries over');
});

test('deep sleep wait state records what runs, keeps its start time, and clears with the wait', () => {
  let state = blankSleep();
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.toggle(true, 1) });
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.start({ task: 1, rounds: 5, from: 0, waitMinutes: 30, at: 2 }) });
  assert.equal(state.run.waitMinutes, 30);
  assert.equal(runWaitCapMs(state), 30 * 60000);
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.wait(['background job j1'], 1000) });
  assert.deepEqual(state.wait, { names: ['background job j1'], at: 1000 });
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.wait(['background job j1', 'subagent worker'], 2000) });
  assert.deepEqual(state.wait, { names: ['background job j1', 'subagent worker'], at: 1000 }, 'the start time stays while the same wait goes on');
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.wait(['x'.repeat(200)], 3000) });
  assert.equal(state.wait.names[0].length, 80, 'long names are clipped');
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.wait([], 4000) });
  assert.equal(state.wait, undefined, 'an empty list clears the wait');
  assert.throws(() => parseSleepState({ ...blankSleep(), wait: { names: 'nope', at: 1 } }), /Invalid deep sleep wait/u);
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.wait(['subagent worker'], 5000) });
  assert.equal(state.wait?.names[0], 'subagent worker');
  const ended = foldSleep(state, { type: 'user/message', data: { source: { kind: 'user' } } });
  assert.equal(ended.wait, undefined, 'ending the run clears the wait');
  const off = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.toggle(false, 6000) });
  assert.equal(off.wait, undefined, 'switching deep sleep off clears the wait');
  const oldRun = foldSleep(foldSleep(blankSleep(), { type: SLEEP_EVENT, data: sleepRecords.toggle(true, 1) }),
    { type: SLEEP_EVENT, data: sleepRecords.start({ task: 1, rounds: 5, from: 0, at: 7000 }) });
  assert.equal(runWaitCapMs(oldRun), DEFAULT_WAIT_MINUTES * 60000, 'old runs default to ten minutes');
  assert.equal(runWaitCapMs(blankSleep()), undefined);
});

test('the sleep confirmation accepts a wait limit from 1 to 120 minutes', () => {
  const base = { title: 'Start?', task: 1, rows: [{ label: 'goal', value: 'ship' }] };
  assert.equal(readSleepConfirmInput(base).card.waitMinutes, DEFAULT_WAIT_MINUTES);
  assert.equal(readSleepConfirmInput({ ...base, waitMinutes: 30 }).card.waitMinutes, 30);
  assert.equal(readSleepConfirmInput({ ...base, waitMinutes: 500 }).card.waitMinutes, MAX_WAIT_MINUTES);
  assert.equal(readSleepConfirmInput({ ...base, waitMinutes: 0 }).card.waitMinutes, DEFAULT_WAIT_MINUTES);
  const card = readSleepConfirmInput({ ...base, waitMinutes: 25 }).card;
  assert.equal(readSleepConfirmAnswer(card, { decision: 'start' }).answer.waitMinutes, 25);
  assert.equal(readSleepConfirmAnswer(card, { decision: 'start', waitMinutes: '40' }).answer.waitMinutes, 40);
  assert.match(readSleepConfirmAnswer(card, { decision: 'start', waitMinutes: '0' }).error, /1-120/u);
  assert.match(readSleepConfirmAnswer(card, { decision: 'start', waitMinutes: '3.5' }).error, /1-120/u);
});

// ---- The feature tree --------------------------------------------------------------------------

test('a feature takes effect only while every feature above it is on, and keeps its own value', () => {
  const settings = {};
  const tree = featureTree(name => settings[name]);
  assert.ok(FEATURES.every(name => tree.effective(name)), 'every switch defaults to on');
  settings.questionCards = false;
  assert.deepEqual(['questionCards', 'taskSystem', 'deepSleep'].map(tree.effective), [false, false, false]);
  assert.equal(tree.own('taskSystem'), true, 'the child keeps its own value');
  assert.equal(tree.effective('projectProposals'), true, 'a sibling branch is unaffected');
  settings.questionCards = true;
  assert.equal(tree.effective('deepSleep'), true);
  settings.conversationCards = false;
  assert.equal(tree.effective('notifySound'), false, 'the card sound needs the cards too');
  assert.equal(tree.effective('notifyDone'), true);
  assert.equal(tree.effective('nope'), false);
  const legacy = featureTree(name => ({ taskBrief: false })[name]);
  assert.equal(legacy.effective('taskSystem'), false, 'a profile that turned the task brief off keeps it off');
  const renamed = featureTree(name => ({ taskBrief: false, taskSystem: true })[name]);
  assert.equal(renamed.effective('taskSystem'), true, 'until the new switch is written');
});

test('adjusting a confirmed task skips retired quotes, rejects leaving no goals, and blocks while a sleep card waits', async () => {
  const c = conversation();
  const restore = installed(c);
  try {
    c.say('把导入器修好。另外生成一份 Word 报告。最后跑完所有单测。');
    await c.call({ action: 'file', items: [
      { section: 'goal', text: '修复导入器', quote: '把导入器修好' },
      { section: 'goal', text: '生成 Word 报告', quote: '另外生成一份 Word 报告' },
      { section: 'acceptance', text: '跑完所有单测', quote: '最后跑完所有单测' }] });
    const proposed = await c.call({ action: 'propose' });
    await c.answer(proposed.card, { decision: 'confirm' });

    const adj = await c.call({ action: 'adjust', reason: '不再生成 Word', rows: [{ op: 'remove', id: 'G2', because: '用户取消' }] });
    assert.equal((await c.answer(adj.card, { decision: 'apply' })).kind, 'success');
    assert.deepEqual(unfiledText(c.task()), [], 'retired item quote is skipped and does not return as unfiled text');

    const bad = await c.call({ action: 'adjust', reason: '删掉最后目标', rows: [{ op: 'remove', id: 'G1', because: '测试' }] });
    const refused = await c.answer(bad.card, { decision: 'apply' });
    assert.equal(refused.kind, 'error');
    assert.match(refused.text, /no goals/u);
    assert.equal(isWaiting(latestOf(c.cards(), bad.card)), true, 'a refused adjustment leaves the card open');
    await c.store.append(session, ledgerRecords.dismiss(latestOf(c.cards(), bad.card)));

    await c.store.post(session, 'sleep-1', { kind: SLEEP_CONFIRM, title: '开始深度睡眠？', task: 2, rows: [{ label: '目标', value: '修复导入器' }], rounds: 10 });
    await assert.rejects(c.call({ action: 'file', items: [{ section: 'context', text: 'x', inferred: true }] }), /waits for the user/u,
      'a waiting sleep confirmation card blocks task mutations too');
  } finally { restore(); }
});

test('deep sleep requires fresh approval after adjustment and respects the feature tree switch', async () => {
  let state = blankSleep();
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.toggle(true, 1) });
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.start({ task: 1, rounds: 10, from: 4, at: 2 }) });
  assert.equal(runCap(state), 14);
  state = foldSleep(state, { type: TASK_EVENT, data: records.confirm([{ id: 'G1', section: 'goal', text: 'updated' }], 'adjust') });
  assert.equal(state.phase, 'idle');
  assert.equal(state.ended, 'changed');
  assert.equal(runCap(state), undefined);
  state = foldSleep(state, { type: SLEEP_EVENT, data: sleepRecords.start({ task: 2, rounds: 7, from: 0, at: 3 }) });
  assert.equal(runCap(state), 7);

  let enabled = true;
  const hooks = new Map();
  const sections = [];
  const contexts = [];
  const priorRead = sleepRuntime.read;
  const ctx = {
    on: (name, fn) => { hooks.set(name, fn); return () => {}; },
    effect: fn => fn(),
    plugin: () => ({ await: async () => {} }),
    commands: { register() {} },
    sessionProjections: { async register() { return { stateOf: () => state, dispose() {} }; } },
    systemPrompt: { section: row => { sections.push(row); return () => {}; }, context: row => { contexts.push(row); return () => {}; } },
    logger: { warn() {} },
  };
  applySleep(ctx, { enabled: () => enabled });
  await installSleep(ctx, async () => async () => {}, { enabled: () => enabled, main: () => true });
  try {
    const pre = hooks.get('tools/pre-execute');
    const allow = () => ({ kind: 'allow' });
    assert.equal(pre({ name: 'ui_card', arguments: { kind: 'question', title: 'Q' }, agent: { session } }, allow).kind, 'deny');
    assert.equal(pre({ name: 'ui_card', arguments: { title: '结果', subtitle: '跑完了' }, agent: { session } }, allow).kind, 'allow', 'a display card still reports progress mid-run');
    assert.ok(sections[0].text({ agent: { session } }).length > 0);
    assert.ok(contexts[0].text({ agent: { session } }).length > 0);
    enabled = false;
    assert.equal(pre({ name: 'ui_card', arguments: { kind: 'question', title: 'Q' }, agent: { session } }, allow).kind, 'allow', 'disabling deepSleep immediately stops blocking questions');
    assert.equal(sections[0].text({ agent: { session } }), '', 'disabling deepSleep hides SLEEP_RULES');
    assert.equal(contexts[0].text({ agent: { session } }), '', 'disabling deepSleep hides deep-sleep state');
  } finally {
    sleepRuntime.read = priorRead;
  }
});

test('settingsOf reflects creativeMode so preset-watch refreshes when it is toggled', () => {
  const values = {
    environment: 'auto', wslDistribution: '', shellExecutable: '', foregroundSeconds: 30,
    toolCompatibility: true, toolPreferences: [], compactToolCatalog: true,
    disabledShellTools: [], toolOverrides: [], surface: 'desktop', creativeMode: true,
  };
  const cfg = new Proxy({}, { get: (_t, key) => ({ get: () => values[key] }) });
  const ctx = { logger: { warn() {} } };
  assert.equal(settingsOf(ctx, cfg).pluginLab, true);
  values.creativeMode = false;
  assert.equal(settingsOf(ctx, cfg).pluginLab, false);
  values.creativeMode = true;
  values.surface = 'tui';
  assert.equal(settingsOf(ctx, cfg).pluginLab, false);
});

test('a deep sleep start the log does not apply is reported as a failure, not as a running run', async () => {
  let sleepState = foldSleep(blankSleep(), { type: SLEEP_EVENT, data: sleepRecords.toggle(true, 1) });
  let swallow = true;
  const appendRecord = async (_session, type, data) => {
    if (type === SLEEP_EVENT && data?.op === 'start' && swallow) return;
    sleepState = foldSleep(sleepState, { type, data });
  };
  const ctx = { logger: { warn() {} }, effect: fn => fn(), on: () => () => {}, commands: { register() {} },
    systemPrompt: { section: () => () => {}, context: () => () => {} },
    sessionProjections: { async register() { return { dispose() {}, stateOf: () => sleepState }; } } };
  const prior = taskRuntime.api;
  try {
    await installSleep(ctx, async () => appendRecord, {});
    const task = foldTask(blankTask(), { type: TASK_EVENT, data: records.confirm([
      { id: 'G1', section: 'goal', text: 'ship' }, { id: 'A1', section: 'acceptance', text: 'tests' }], 'confirm') });
    taskRuntime.api = { read: () => task };
    const version = currentVersion(task);
    const handler = ledgerRuntime.handlers.get(SLEEP_CONFIRM);
    const card = { id: 'sleep-1', title: 'Start?', task: version.v, rounds: 5 };
    const session = { id: 'sleep-test', header: { agentPreset: 'deeper-ptc' } };
    await assert.rejects(handler.answer({ session, version: card, answer: { decision: 'start' } }), /could not be started/u);
    assert.equal(sleepState.phase, 'idle', 'the run did not start');
    swallow = false;
    const started = await handler.answer({ session, version: card, answer: { decision: 'start' } });
    assert.equal(started.event, 'started');
    assert.equal(sleepState.phase, 'running');
    assert.equal(sleepState.run.taskVersion, version.v);
    assert.equal(sleepState.run.waitMinutes, 10, 'an old card without a wait limit starts with ten minutes');
  } finally { taskRuntime.api = prior; }
});

test('a feature whose parents include an ancestor and a descendant still takes effect', () => {
  const tree = featureTree(name => ({})[name]);
  const parents = FEATURE_TREE.deepSleep;
  parents.push('conversationCards');
  try {
    assert.equal(tree.effective('deepSleep'), true, 'sharing a visited set across branches must not turn it off');
    const off = featureTree(name => ({ conversationCards: false })[name]);
    assert.equal(off.effective('deepSleep'), false, 'the ancestor switch still disables it');
  } finally {
    parents.pop();
  }
});
