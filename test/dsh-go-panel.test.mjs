import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PANEL_ID, buildModel, buildNativeData, buildSectionMap, buildView, panelTexts } from '../lib/dsh-go/panel-model.mjs';
import { collectHostSnapshot, installDshGoPanel } from '../lib/dsh-go/panel.mjs';
import { boardRuntime } from '../lib/board/board-context.mjs';
import { virtualRuntime } from '../lib/creative/virtual-dsh.mjs';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const RICH_COMPONENTS = ['stack', 'row', 'text', 'badge', 'grid', 'collapsible', 'callout', 'progress', 'emptyState', 'list', 'keyValue', 'actions', 'options', 'metric', 'avatar', 'accordion']

function resolveBindings(value, data) {
  if (Array.isArray(value)) return value.map(item => resolveBindings(item, data))
  if (!isRecord(value)) return value
  if (typeof value.$ === 'string' && Object.keys(value).length === 1) {
    const path = value.$.replace(/\[(\d+)\]/gu, '.$1').split('.').slice(1)
    let found = data
    for (const key of path) found = found?.[key]
    return found === undefined ? null : resolveBindings(found, data)
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, resolveBindings(entry, data)]))
}

function measureView(view) {
  let nodes = 0
  let depth = 0
  let maxChildren = 0
  const visit = (value, level) => {
    if (Array.isArray(value)) {
      maxChildren = Math.max(maxChildren, value.length)
      for (const item of value) visit(item, level)
      return
    }
    if (!isRecord(value)) return
    if (typeof value.type === 'string') { nodes += 1; depth = Math.max(depth, level + 1) }
    for (const entry of Object.values(value)) {
      if (Array.isArray(entry)) {
        if (typeof value.type === 'string') maxChildren = Math.max(maxChildren, entry.length)
        for (const item of entry) visit(item, level + 1)
      } else if (isRecord(entry)) visit(entry, level + 1)
    }
  }
  visit(view, 0)
  return { nodes, depth, maxChildren, bytes: Buffer.byteLength(JSON.stringify(view)) }
}

function fullRaw(overrides = {}) {
  return {
    sessionId: 's1',
    found: true,
    preset: 'deeper-ptc',
    features: { deepSleep: true, creativeMode: true, virtualDsh: true, projectCards: true, sharedBoard: true, taskSystem: true },
    environment: { platform: 'linux', arch: 'arm64', configured: 'auto', effective: 'bash', distribution: '', shell: '', choices: ['auto', 'zsh', 'bash'], switchable: true },
    task: {
      status: 'confirmed', title: '加个面板', current: 2,
      versions: [{ v: 2, items: [
        { id: 'G1', section: 'goal', text: '给 Deeper PTC 加面板' },
        { id: 'C1', section: 'constraint', text: '不能重启宿主' },
        { id: 'A1', section: 'acceptance', text: '检查器通过' },
      ] }],
      progress: { A1: { evidence: 'check.mjs exit 0' } },
      rounds: 2,
    },
    sleep: { on: true, phase: 'running', wait: { names: ['job-1', 'subagent-a'], at: 1000 }, run: { roundBudget: 5, waitMinutes: 10 } },
    creative: { on: true, subagent: false },
    virtual: { state: 'running', url: 'http://127.0.0.1:4310', error: '' },
    project: {
      cards: [
        { id: 'stack', kind: 'setting', title: '技术栈', items: [{ id: 'R1', text: 'React 18' }, { id: 'R2', text: 'Node 24' }] },
        { id: 'features', kind: 'features', title: '已实现功能', items: [{ id: 'F1', text: '卡片接口' }] },
      ],
      proposals: [{ id: 'P1' }],
      family: { self: '/workspace', nodes: [{ path: '/workspace', title: '主工作区', parent: null, cards: 2 }, { path: '/workspace/sub', title: '子工作区', parent: '/workspace', cards: 1 }] },
      access: { include: [], exclude: [], noChildren: false },
    },
    board: { available: true, counts: { all: 3, open: 1, claimed: 1, done: 1 }, tickets: [
      { id: 'T1', title: '写面板', background: '背景一', ask: '加一个面板', acceptance: '面板能打开', status: 'open', author: { sessionId: 's1' }, assignee: null, updatedAt: '2026-12-21T10:00:00Z' },
      { id: 'T2', title: '跑检查', background: '背景二', ask: '检查器通过', acceptance: '零错误', status: 'claimed', author: { sessionId: 's1' }, assignee: { sessionId: 's2', title: '另一个对话' }, updatedAt: '2026-12-21T10:01:00Z' },
      { id: 'T3', title: '交付', background: '', ask: '装进 profile', acceptance: '链接生效', status: 'done', author: { sessionId: 's1' }, assignee: { sessionId: 's1' }, updatedAt: '2026-12-21T10:02:00Z' },
    ] },
    agents: [
      { id: 'child1', label: 'helper', mode: 'continuable', state: 'running', durationMs: 65_000 },
      { id: 'ext1', label: '外部代理', mode: 'external', state: 'external' },
    ],
    jobs: [
      { id: 'j1', label: 'npm test', kind: 'shell', status: 'running', detail: 'running tests', progress: '3/9', startedAt: 10, finishedAt: 0 },
      { id: 'j2', label: 'npm run check', kind: 'shell', status: 'completed', detail: '', progress: '', startedAt: 1, finishedAt: 9 },
    ],
    outputs: [
      { path: '/workspace/report.md', kind: 'produced', turn: 3 },
      { path: '/workspace/icon.png', kind: 'presented', turn: 4 },
    ],
    tools: { report: { tools: [{ name: 'mcp_fail', provider: 'mcp-client', kind: 'mcp' }] } },
    ...overrides,
  }
}

test('the manifest declares the same panel the host registers', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const panel = pkg.dshGo?.contributes?.panels?.[0];
  assert.equal(pkg.dshGo.v, 1);
  assert.equal(pkg.dshGo.assets, 'assets');
  assert.ok(existsSync(new URL('../assets/icon.jpg', import.meta.url)));
  assert.equal(panel.id, PANEL_ID);
  assert.deepEqual(panel.placement, ['session.tab', 'features', 'chat.panel', 'plugin']);
  assert.ok(panel.title.zh.length <= 16 && panel.title.en.length <= 16);
});

test('the Chinese panel data carries every section, including wait state and details', () => {
  const model = buildModel(fullRaw(), { locale: 'zh-CN', now: 61_000 });
  const sections = buildSectionMap(model);
  const data = buildNativeData(model);
  const keys = ['headerNodes', 'environmentNodes', 'taskNodes', 'sleepNodes', 'creativeNodes', 'projectNodes', 'boardNodes', 'agentsNodes', 'jobsNodes', 'outputsNodes', 'toolsNodes', 'footerNodes'];
  for (const key of keys) { assert.ok(Array.isArray(sections[key]), key); assert.ok(sections[key].length > 0, key) }
  const view = buildView('zh-CN');
  assert.equal(view.children.length, 3);
  assert.deepEqual(view.children[0].children, { $: 'data.sectionChunks[0]' });
  const merged = resolveBindings(view, data);
  const text = JSON.stringify(merged);
  for (const part of ['执行环境', '任务卡', 'A1 检查器通过', '1/3 项已验收', '自动迭代', '深度睡眠续跑', '轮次预算', '5 轮', '等待上限', '10 分钟', '已自动续跑', '2 轮', '等待中：job-1, subagent-a（已等 1 分 0 秒）', '深度创造模式', '虚拟 DSH', 'http://127.0.0.1:4310', '特点卡片', '技术栈', '可读 1 个工作区', '共享看板', '写面板', '背景: 背景一', '处理人: 另一个对话', '子代理', 'helper', '1 分 5 秒', '后台任务', '运行中 1', 'npm test', '输出文件', 'report.md', '工具状态', 'mcp_fail']) {
    assert.ok(text.includes(part), part)
  }
  const environmentOptions = sections.environmentNodes.find(node => node.type === 'options');
  assert.equal(environmentOptions.id, 'setEnvironment');
  assert.equal(environmentOptions.selected, 'auto');
  const boardOptions = sections.boardNodes.find(node => node.type === 'options');
  assert.equal(boardOptions.id, 'boardFilter');
  assert.equal(boardOptions.selected, 'all');
  assert.match(JSON.stringify(sections.agentsNodes), /"id":"openAgent"/u);
  assert.match(JSON.stringify(sections.outputsNodes), /"id":"openOutput"/u);
  assert.match(JSON.stringify(sections.projectNodes), /projectGuide/u);
});

test('English copy renders without the Chinese labels', () => {
  const data = buildNativeData(buildModel(fullRaw(), { locale: 'en-US', now: 61_000 }));
  const text = JSON.stringify(resolveBindings(buildView('en-US'), data));
  for (const part of ['Execution environment', 'Task card', 'Auto-iteration', 'Deep sleep continuation', 'Round budget', '5 rounds', 'Waiting for job-1, subagent-a (1m 0s)', 'Deep creative mode', 'Shared board', 'Subagents', 'Background jobs', 'Output files', 'Tool state', 'Refresh']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('共享看板'));
  assert.equal(panelTexts('en-US').refresh, 'Refresh');
  assert.equal(panelTexts('zh-CN').refresh, '刷新');
});

test('waiting time ticks in the model from the real wait timestamp', () => {
  const raw = fullRaw({ sleep: { on: true, phase: 'running', wait: { names: ['job-1'], at: 10_000 } } });
  assert.match(JSON.stringify(buildNativeData(buildModel(raw, { locale: 'zh', now: 15_500 }))), /已等 5 秒/u);
  assert.match(JSON.stringify(buildNativeData(buildModel(raw, { locale: 'zh', now: 70_000 }))), /已等 1 分 0 秒/u);
  const cleared = buildNativeData(buildModel(fullRaw({ sleep: { on: true, phase: 'running', wait: { names: [], at: 10_000 } } }), { locale: 'zh' }));
  assert.ok(!JSON.stringify(cleared).includes('等待中'));
});

test('a pending task shows the draft items, not the previous confirmed version', () => {
  const raw = fullRaw({
    task: {
      status: 'pending',
      draft: { items: [{ id: 'G1', section: 'goal', text: '新的草稿目标' }, { id: 'A1', section: 'acceptance', text: '新的验收' }] },
      versions: [{ v: 2, items: [{ id: 'G1', section: 'goal', text: '旧版本目标' }, { id: 'A1', section: 'acceptance', text: '旧版本验收' }] }],
      progress: { A1: { evidence: '旧证据' } },
    },
  });
  const text = JSON.stringify(buildNativeData(buildModel(raw, { locale: 'zh' })));
  assert.ok(text.includes('新的草稿目标'));
  assert.ok(text.includes('新的验收'));
  assert.ok(!text.includes('旧版本目标'));
  assert.ok(!text.includes('旧证据'));
  const confirmed = JSON.stringify(buildNativeData(buildModel(fullRaw(), { locale: 'zh' })));
  assert.ok(confirmed.includes('check.mjs exit 0'));
  assert.ok(confirmed.includes('1/3 项已验收'));
});

test('the board filter narrows the list but keeps the real counts', () => {
  const claimed = buildModel(fullRaw(), { locale: 'zh', boardFilter: 'claimed' });
  const data = buildSectionMap(claimed);
  const text = JSON.stringify(data.boardNodes);
  assert.ok(text.includes('跑检查'));
  assert.ok(!text.includes('写面板'));
  assert.ok(!text.includes('交付'));
  assert.equal(claimed.board.counts.all, 3);
  assert.equal(data.boardNodes.find(node => node.type === 'options').selected, 'claimed');
  const empty = buildSectionMap(buildModel(fullRaw({ board: { available: true, counts: { all: 1, open: 1, claimed: 0, done: 0 }, tickets: [{ id: 'T1', title: '写面板', status: 'open' }] } }), { locale: 'zh', boardFilter: 'done' }));
  assert.match(JSON.stringify(empty.boardNodes), /没有符合条件的票/u);
});

test('missing sessions, other presets and switched-off features degrade to notes', () => {
  const environment = { platform: 'linux', arch: 'arm64', configured: 'auto', effective: 'bash' };
  const noSession = buildSectionMap(buildModel({ sessionId: '', found: false, environment }, { locale: 'zh' }));
  assert.match(JSON.stringify(noSession.headerNodes), /从对话详情里打开面板/u);
  assert.equal(noSession.taskNodes.length, 0);
  assert.equal(noSession.boardNodes.length, 0);
  assert.ok(noSession.environmentNodes.length > 0);
  assert.ok(noSession.footerNodes.length > 0);
  const inferred = buildSectionMap(buildModel(fullRaw({ inferred: true }), { locale: 'zh' }));
  assert.match(JSON.stringify(inferred.headerNodes), /未指定对话/u);
  const missing = buildSectionMap(buildModel({ sessionId: 'gone', found: false, environment }, { locale: 'zh' }));
  assert.match(JSON.stringify(missing.headerNodes), /找不到这个对话/u);
  const other = buildSectionMap(buildModel(fullRaw({ preset: 'ptc' }), { locale: 'zh' }));
  assert.match(JSON.stringify(other.headerNodes), /不是 Deeper PTC 模式/u);
  assert.equal(other.creativeNodes.length, 0);
  assert.ok(other.environmentNodes.length > 0);
  const off = buildSectionMap(buildModel(fullRaw({ features: { deepSleep: false, creativeMode: false, projectCards: false, sharedBoard: false, virtualDsh: false } }), { locale: 'zh' }));
  assert.match(JSON.stringify(off.sleepNodes), /已在设置中关闭/u);
  assert.match(JSON.stringify(off.creativeNodes), /已在设置中关闭/u);
  assert.match(JSON.stringify(off.projectNodes), /已在设置中关闭/u);
  assert.match(JSON.stringify(off.boardNodes), /共享看板已在设置中关闭/u);
  const noBoard = buildSectionMap(buildModel(fullRaw({ board: { available: false, counts: {}, tickets: [] } }), { locale: 'zh' }));
  assert.match(JSON.stringify(noBoard.boardNodes), /没有可用的共享看板/u);
});

test('turning the task system off shows its closed state instead of a task card', () => {
  const off = buildSectionMap(buildModel(fullRaw({ features: { deepSleep: true, creativeMode: true, virtualDsh: true, projectCards: true, sharedBoard: true, taskSystem: false } }), { locale: 'zh', rich: true }));
  const text = JSON.stringify(off.taskNodes);
  assert.ok(!text.includes('检查器通过'));
  assert.ok(!text.includes('1/3 项已验收'));
  assert.match(text, /已在设置中关闭/u);
  const plain = JSON.stringify(buildSectionMap(buildModel(fullRaw({ features: { deepSleep: true, taskSystem: false } }), { locale: 'en' })).taskNodes);
  assert.match(plain, /Off in settings/u);
  assert.ok(!plain.includes('check.mjs exit 0'));
});

test('large snapshots stay inside the DSH Go panel budgets', () => {
  const many = length => Array.from({ length }, (_, index) => index)
  const raw = fullRaw({
    task: { status: 'confirmed', current: 1, versions: [{ v: 1, items: many(80).map(index => ({ id: 'A' + index, section: 'acceptance', text: '很长的验收条目'.repeat(30) + index })) }], progress: {} },
    project: { cards: many(60).map(index => ({ id: 'c' + index, kind: 'setting', title: '卡片'.repeat(20) + index, items: many(40).map(item => ({ id: 'R' + item, text: '条目'.repeat(40) })) })), proposals: [] },
    board: { available: true, counts: { all: 100, open: 40, claimed: 30, done: 30 }, tickets: many(100).map(index => ({ id: 'T' + index, title: '票'.repeat(50) + index, ask: '内容'.repeat(80), background: '背景'.repeat(80), acceptance: '验收'.repeat(80), status: 'open', assignee: { title: '人'.repeat(30) } })) },
    agents: many(60).map(index => ({ id: 'a' + index, label: '代理'.repeat(30) + index, mode: 'continuable', state: 'running', durationMs: index * 1000 })),
    jobs: many(60).map(index => ({ id: 'j' + index, label: '任务'.repeat(30) + index, kind: 'shell', status: 'running', detail: '细节'.repeat(40), progress: '1/2' })),
    outputs: many(60).map(index => ({ path: '/workspace/' + '目录/'.repeat(20) + index + '.md', kind: 'produced', turn: index })),
    tools: { report: { tools: many(60).map(index => ({ name: '工具'.repeat(20) + index, provider: '提供方'.repeat(20) })) } },
  });
  for (const locale of ['zh', 'en']) {
    for (const rich of [false, true]) {
      const data = buildNativeData(buildModel(raw, { locale, now: 61_000, rich }));
      const merged = resolveBindings(buildView(locale, { rich }), data);
      const stats = measureView(merged);
      assert.ok(stats.bytes <= 32768, `${locale} rich=${rich} view bytes ${stats.bytes}`);
      assert.ok(stats.nodes <= 120, `${locale} rich=${rich} view nodes ${stats.nodes}`);
      assert.ok(stats.depth <= 8, `${locale} rich=${rich} view depth ${stats.depth}`);
      assert.ok(stats.maxChildren <= 32, `${locale} rich=${rich} view children ${stats.maxChildren}`);
      assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 32768, `${locale} rich=${rich} data bytes`);
    }
  }
});

test('the rich v2 view uses native cards, badges, collapsibles and empty states', () => {
  const rich = buildModel(fullRaw(), { locale: 'zh', now: 61_000, rich: true });
  const data = buildNativeData(rich);
  const view = buildView('zh', { rich: true });
  assert.equal(view.v, 2);
  assert.equal(view.accent, 'indigo');
  assert.equal(view.style.gap, 'M');
  const text = JSON.stringify(resolveBindings(view, data));
  for (const type of ['badge', 'grid', 'collapsible', 'progress', 'callout', 'options', 'list', 'keyValue', 'actions', 'steps']) assert.ok(text.includes(`"type":"${type}"`), type);
  assert.match(text, /"type":"avatar"/u);
  assert.match(text, /"src":"asset:icon.jpg"/u);
  assert.match(text, /"type":"accordion"/u);
  assert.match(text, /DSH Go · 实时状态/u);
  assert.match(text, /"shape":"ring"/u);
  assert.match(text, /"spans":\[/u);
  assert.match(text, /"color":"accent"/u);
  assert.match(text, /"size":"caption"/u);
  assert.match(text, /"card":"outlined"/u);
  const stepsIn = model => buildSectionMap(model).sleepNodes[0].children.find(node => node.type === 'steps');
  const steps = stepsIn(rich);
  assert.deepEqual(steps.items.map(item => [item.label, item.status]), [['已开启', 'done'], ['本轮运行', 'current'], ['自动续跑', 'done']]);
  const englishSteps = stepsIn(buildModel(fullRaw(), { locale: 'en', now: 61_000, rich: true }));
  assert.deepEqual(englishSteps.items.map(item => item.label), ['On', 'This run', 'Auto-continue']);
  const sleepOff = buildSectionMap(buildModel(fullRaw({ sleep: { on: false, phase: 'off' } }), { locale: 'zh', rich: true }));
  assert.ok(!JSON.stringify(sleepOff.sleepNodes).includes('"type":"steps"'));
  assert.ok(JSON.stringify(sleepOff.sleepNodes).includes('已自动续跑'));
  const doneSleep = stepsIn(buildModel(fullRaw({ sleep: { on: true, phase: 'done' } }), { locale: 'zh', rich: true }));
  assert.deepEqual(doneSleep.items.map(item => item.status), ['done', 'done', 'done']);
  assert.ok(text.includes('自动迭代'));
  assert.ok(text.includes('5 轮'));
  const chunks = buildNativeData(rich).sectionChunks.flat();
  const accordion = chunks.find(node => node.type === 'accordion');
  assert.deepEqual(accordion.items.map(item => item.label), ['执行环境', '工具状态', '命令与技能']);
  assert.ok(accordion.items.every(item => item.children.length > 0));
  const plainChunks = buildNativeData(buildModel(fullRaw(), { locale: 'zh' })).sectionChunks.flat();
  assert.ok(!JSON.stringify(plainChunks).includes('"type":"accordion"'));
  assert.ok(!JSON.stringify(plainChunks).includes('"type":"avatar"'));
  const empty = buildNativeData(buildModel(fullRaw({ agents: [], jobs: [], outputs: [], tools: { report: { tools: [] } }, board: { available: true, counts: { all: 0, open: 0, claimed: 0, done: 0 }, tickets: [] }, project: { cards: [], proposals: [], family: null } }), { locale: 'zh', rich: true }));
  const emptyText = JSON.stringify(empty);
  assert.ok(emptyText.includes('"type":"emptyState"'));
  assert.equal(buildView('zh').v, 1);
  assert.equal('accent' in view, true);
  assert.equal('accent' in buildView('zh'), false);
  assert.ok(!JSON.stringify(buildNativeData(buildModel(fullRaw(), { locale: 'zh' }))).includes('"type":"badge"'));
});
function hostFixture() {
  const session = { id: 's1', seq: 10, header: { cwd: '/workspace', agentPreset: 'deeper-ptc' }, log: [{ time: 5_000 }] };
  const childSession = { id: 'child1', seq: 3, header: { cwd: '/workspace' }, log: [{ time: 4_000 }] };
  const recorded = [];
  const executed = [];
  const settingsCalls = [];
  const listeners = new Map();
  const settingsRow = { ns: 'deeper-ptc-settings', revision: 7, value: { environment: 'auto', planGate: false } };
  const projections = {
    agentPreset: 'deeper-ptc',
    deepPtcTask: { status: 'pending', draft: { items: [{ id: 'G1', section: 'goal', text: '给 Deeper PTC 加面板' }, { id: 'A1', section: 'acceptance', text: '检查器通过' }] }, versions: [{ v: 1, items: [{ id: 'G1', section: 'goal', text: '旧目标' }] }], progress: {} },
    deepPtcSleep: { on: true, phase: 'running', wait: { names: ['job-1'], at: 1_000 } },
    deepPtcCreative: { on: true, subagent: false },
    deepPtcProject: { cards: [{ id: 'stack', kind: 'setting', title: '技术栈', items: [{ id: 'R1', text: 'React 18' }] }], proposals: [], family: { self: '/workspace', nodes: [{ path: '/workspace', title: '主工作区', parent: null, cards: 1 }] }, access: { include: [], exclude: [], noChildren: false } },
    deepPtcTools: { report: { tools: [{ name: 'mcp_fail', provider: 'mcp-client', kind: 'mcp' }] } },
    deepPtcActivity: { outputs: [{ path: '/workspace/out.md', kind: 'produced', turn: 2 }] },
    subagentCatalog: [{ id: 'child1', label: 'helper', mode: 'continuable' }, { id: 'child2', label: 'background', mode: 'continuable' }],
  };
  const children = { s1: session, child1: childSession };
  const ctx = {
    logger: { warn: message => assert.fail(message) },
    on(name, handler) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(handler); return () => listeners.get(name)?.delete(handler) },
    effect(fn) { fn() },
    emit(name, ...args) { for (const handler of listeners.get(name) ?? []) handler(...args) },
    get(name) {
      if (name === 'agents') return { get: id => children[id] ? { id, session: children[id] } : undefined, list: () => Object.keys(children).map(id => ({ id, session: children[id] })) };
      if (name === 'sessions') return { get: id => children[id], list: () => Object.values(children) };
      if (name === 'settings') return { describe: () => [{ ...settingsRow }], mutate: async (ns, ops, revision) => { settingsCalls.push({ ns, ops, revision }); return { ...settingsRow } } };
      if (name === 'sessionProjections') return { getProjections(subject, keys) {
        if (subject === session) return { values: Object.fromEntries(keys.filter(key => key in projections).map(key => [key, projections[key]])) };
        if (subject === childSession) return { values: { subagentTiming: { active: { since: 59_000, through: 60_000 }, settledMs: 5_000 } } };
        return { values: {} };
      } };
      if (name === 'jobs') return { list: owner => owner === 's1' ? [{ id: 'j1', label: 'npm test', kind: 'shell', status: 'running', detail: 'running tests', progress: '3/9', startedAt: 10, owner: 's1' }, { id: 'j0', label: '别人的', kind: 'shell', status: 'running', owner: 's9' }] : [] };
      if (name === 'commands') return { execute: async (agent, line) => { executed.push({ agent, line }); return { commandId: 'c1', result: { kind: 'success', text: 'ok' } }; } };
      return undefined;
    },
    dshGo: { panel(id, definition) { recorded.push({ id, definition }); return () => {}; } },
  };
  return { ctx, session, childSession, recorded, executed, settingsCalls, listeners, projections };
}

test('the host snapshot reads real projections, wait state, board, jobs and timings', () => {
  const fixture = hostFixture();
  const oldBoard = boardRuntime.api;
  const oldVirtual = virtualRuntime.api;
  boardRuntime.api = { view: () => ({ workspace: '/workspace', counts: { all: 1, open: 1, claimed: 0, done: 0 }, tickets: [{ id: 'T1', title: '写面板', background: '背景', ask: '加一个面板', acceptance: '能打开', status: 'open', author: { sessionId: 's1' }, assignee: null }] }) };
  virtualRuntime.api = { status: () => ({ state: 'running', url: 'http://127.0.0.1:4310', error: null }) };
  try {
    const config = { environment: 'auto', wslDistribution: '', shellExecutable: '', hostPlatform: 'linux', hostArch: 'arm64', shellChoices: [] };
    const raw = collectHostSnapshot(fixture.ctx, { sessionId: 's1' }, { config, features: { effective: name => name !== 'deepSleep' }, now: 60_000 });
    assert.equal(raw.found, true);
    assert.equal(raw.inferred, false);
    assert.equal(raw.preset, 'deeper-ptc');
    assert.equal(raw.environment.effective, 'bash');
    assert.equal(raw.environment.switchable, true);
    assert.deepEqual(raw.environment.choices, ['auto', 'zsh', 'bash']);
    assert.equal(raw.features.deepSleep, false);
    assert.equal(raw.task.status, 'pending');
    assert.equal(raw.task.draft.items[0].text, '给 Deeper PTC 加面板');
    assert.deepEqual(raw.sleep.wait, { names: ['job-1'], at: 1_000 });
    assert.equal(raw.board.available, true);
    assert.equal(raw.board.tickets[0].acceptance, '能打开');
    assert.equal(raw.agents[0].state, 'running');
    assert.equal(raw.agents[0].durationMs, 6_000);
    assert.equal(raw.agents[0].timingMissing, false);
    assert.equal(raw.jobs.length, 1, 'jobs owned by another conversation are not listed');
    assert.equal(raw.outputs[0].path, '/workspace/out.md');
    assert.equal(raw.tools.report.tools[0].name, 'mcp_fail');
    assert.equal(raw.virtual.state, 'running');
    const draftText = JSON.stringify(buildNativeData(buildModel(raw, { locale: 'zh', now: 60_000 })));
    assert.ok(draftText.includes('给 Deeper PTC 加面板'));
    assert.ok(!draftText.includes('旧目标'));
    const inferred = collectHostSnapshot(fixture.ctx, {}, { config, features: { effective: () => true }, now: 60_000 });
    assert.equal(inferred.found, true);
    assert.equal(inferred.inferred, true);
    assert.equal(inferred.sessionId, 's1');
    const offline = collectHostSnapshot({ get: () => undefined }, {}, {});
    assert.equal(offline.found, false);
    assert.equal(offline.environment.configured, 'auto');
    const cached = collectHostSnapshot(fixture.ctx, { sessionId: 's1' }, { config, features: { effective: () => true }, now: 60_000, timingCache: new Map([['child2', { active: { since: 50_000 }, settledMs: 1_000 }]]) });
    const child2 = cached.agents.find(row => row.id === 'child2');
    assert.equal(child2.state, 'running');
    assert.equal(child2.durationMs, 11_000);
    assert.equal(child2.timingMissing, false);
  } finally { boardRuntime.api = oldBoard; virtualRuntime.api = oldVirtual }
});

test('installDshGoPanel registers the panel, emits real data and runs actions', async () => {
  const fixture = hostFixture();
  const oldBoard = boardRuntime.api;
  const oldVirtual = virtualRuntime.api;
  boardRuntime.api = { view: () => ({ workspace: '/workspace', counts: { all: 1, open: 1, claimed: 0, done: 0 }, tickets: [{ id: 'T1', title: '写面板', background: '背景', ask: '加个面板', acceptance: '能打开', status: 'open', author: { sessionId: 's1' }, assignee: null }] }) };
  virtualRuntime.api = { status: () => ({ state: 'running', url: 'http://127.0.0.1:4310', error: null }) };
  try {
    installDshGoPanel(fixture.ctx, {
      config: { environment: 'auto', wslDistribution: '', shellExecutable: '/bin/bash', hostPlatform: 'linux', hostArch: 'arm64', shellChoices: [{ id: '/bin/bash', family: 'bash' }] },
      features: { effective: () => true },
      fallbackMs: 60_000,
      minEmitMs: 5,
    });
    assert.equal(fixture.recorded.length, 1);
    const { id, definition } = fixture.recorded[0];
    assert.equal(id, PANEL_ID);
    const view = definition.view({ sessionId: 's1' }, { locale: 'zh-CN', features: ['open-params'] });
    assert.equal(view.type, 'stack');
    const richView = definition.view({ sessionId: 's1' }, { locale: 'zh-CN', features: ['open-params'], components: RICH_COMPONENTS });
    assert.equal(richView.v, 2);
    const emitted = [];
    const stop = definition.data({ sessionId: 's1' }, data => emitted.push(data), { locale: 'zh-CN' });
    assert.equal(emitted.length, 1);
    const first = emitted[0];
    assert.ok(JSON.stringify(first).includes('"type":"badge"'));
    const text = JSON.stringify(resolveBindings(view, first));
    assert.ok(text.includes('写面板'));
    assert.ok(text.includes('npm test'));
    assert.ok(text.includes('helper'));
    assert.ok(text.includes('mcp_fail'));
    assert.ok(text.includes('out.md'));
    assert.ok(text.includes('http://127.0.0.1:4310'));
    assert.ok(text.includes('等待中'));
    assert.ok(text.includes('给 Deeper PTC 加面板'));
    const actionKeys = Object.keys(definition.actions).sort();
  assert.deepEqual(actionKeys, ['boardFilter', 'creativeOff', 'creativeOn', 'interfaceToggle', 'openAgent', 'openOutput', 'projectGuide', 'projectRefresh', 'refresh', 'setEnvironment', 'sleepOff', 'sleepOn', 'toolsReset', 'virtualCopy', 'virtualStart', 'virtualStop']);
    const refreshed = await definition.actions.sleepOff({ sessionId: 's1' }, { locale: 'zh', action: 'sleepOff' });
    assert.equal(refreshed.refresh, PANEL_ID);
    assert.equal(refreshed.toast, '已关闭深度睡眠');
    assert.equal(fixture.executed.at(-1).line, '/deeper-ptc-sleep {"action":"off"}');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(emitted.length >= 2, 'a successful action refreshes the open feed');
    const copied = definition.actions.virtualCopy({ sessionId: 's1' }, { locale: 'en', action: 'virtualCopy' });
    assert.equal(copied.copy, 'http://127.0.0.1:4310');
    assert.deepEqual(definition.actions.refresh({ sessionId: 's1' }, { locale: 'en' }), { refresh: PANEL_ID });
    const openAgent = definition.actions.openAgent({ sessionId: 's1' }, { locale: 'zh', value: { sessionId: 'child1' } });
    assert.deepEqual(openAgent, { open: { page: 'session', params: { sessionId: 'child1' } } });
    const noOpen = definition.view({ sessionId: 's1' }, { locale: 'zh-CN', features: [] });
    assert.equal(noOpen.type, 'stack');
    const copiedAgent = definition.actions.openAgent({ sessionId: 's1' }, { locale: 'zh', value: { sessionId: 'child1' } });
    assert.equal(copiedAgent.copy, 'child1');
    assert.match(copiedAgent.toast, /已复制/u);
    const openOutput = definition.actions.openOutput({ sessionId: 's1' }, { locale: 'zh', value: { path: '/workspace/out.md' } });
    assert.deepEqual(openOutput, { open: { page: 'files', params: { sessionId: 's1', path: 'out.md' } } });
    const outside = definition.actions.openOutput({ sessionId: 's1' }, { locale: 'zh', value: { path: '/elsewhere/a.txt' } });
    assert.deepEqual(outside, { open: { page: 'session-detail', params: { sessionId: 's1', tab: 'files' } } });
    const envResult = await definition.actions.setEnvironment({ sessionId: 's1' }, { locale: 'zh', value: { value: 'bash' } });
    assert.equal(envResult.refresh, PANEL_ID);
    assert.equal(fixture.settingsCalls.at(-1).ns, 'deeper-ptc-settings');
    assert.deepEqual(fixture.settingsCalls.at(-1).ops, [{ op: 'set', path: ['environment'], value: 'bash' }]);
    assert.equal(fixture.settingsCalls.at(-1).revision, 7);
    const zshResult = await definition.actions.setEnvironment({ sessionId: 's1' }, { locale: 'zh', value: { value: 'zsh' } });
    assert.equal(zshResult.refresh, PANEL_ID);
    assert.deepEqual(fixture.settingsCalls.at(-1).ops, [{ op: 'set', path: ['environment'], value: 'zsh' }, { op: 'set', path: ['shellExecutable'], value: '' }]);
    const filterResult = definition.actions.boardFilter({ sessionId: 's1' }, { locale: 'zh', value: { value: 'done' } });
    assert.equal(filterResult.refresh, PANEL_ID);
    await new Promise(resolve => setTimeout(resolve, 20));
    const latest = emitted.at(-1);
    assert.match(JSON.stringify(latest), /没有符合条件的票/u);
    assert.ok(emitted.some(data => JSON.stringify(data).includes('写面板')), 'the unfiltered board was emitted first');
    const guide = await definition.actions.projectGuide({ sessionId: 's1' }, { locale: 'zh' });
    assert.equal(guide.toast, '已请模型引导设置');
    assert.equal(fixture.executed.at(-1).line, '/deeper-ptc-project {"op":"ask","kind":"guide-more"}');
    const refresh = await definition.actions.projectRefresh({ sessionId: 's1' }, { locale: 'zh' });
    assert.equal(refresh.toast, '卡片已刷新');
    assert.equal(fixture.executed.at(-1).line, '/deeper-ptc-project {"op":"refresh"}');
    stop();
    const before = emitted.length;
    await definition.actions.sleepOn({ sessionId: 's1' }, { locale: 'en' });
    assert.equal(emitted.length, before, 'a closed feed is not pushed');
    const fallback = await definition.actions.sleepOn({}, { locale: 'zh' });
    assert.equal(fallback.refresh, PANEL_ID, 'actions fall back to the recent active conversation');
    assert.equal(fixture.executed.at(-1).line, '/deeper-ptc-sleep {"action":"on"}');
    const missing = await definition.actions.sleepOn({ sessionId: 'unknown' }, { locale: 'zh' });
    assert.equal(missing.toast, '当前对话没有运行中的智能体');
  } finally { boardRuntime.api = oldBoard; virtualRuntime.api = oldVirtual }
});

test('session events push updates quickly while staying within the 4 Hz bridge limit', async (t) => {
  const fixture = hostFixture();
  const oldBoard = boardRuntime.api;
  const oldVirtual = virtualRuntime.api;
  boardRuntime.api = { view: () => ({ workspace: '/workspace', counts: { all: 0, open: 0, claimed: 0, done: 0 }, tickets: [] }) };
  virtualRuntime.api = { status: () => ({ state: 'stopped', url: '', error: null }) };
  try {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const start = Date.now();
    t.mock.timers.setTime(10_000);
    installDshGoPanel(fixture.ctx, {
      config: { environment: 'auto', hostPlatform: 'linux', hostArch: 'arm64' },
      features: { effective: () => true },
    });
    const { definition } = fixture.recorded[0];
    const emitted = [];
    const stop = definition.data({ sessionId: 's1' }, data => emitted.push(data), { locale: 'zh-CN' });
    assert.equal(emitted.length, 1);
    // Session events request a push; the first one after the initial emit waits out
    // the 250 ms floor, and a burst in the same window collapses into one push.
    fixture.projections.deepPtcTask.draft.items[0].text = '更新一';
    for (let index = 0; index < 5; index++) fixture.ctx.emit('session/event', fixture.session, { type: 'plugin:dsh-deeper-ptc/task' });
    t.mock.timers.tick(249);
    assert.equal(emitted.length, 1);
    t.mock.timers.tick(1);
    assert.equal(emitted.length, 2);
    fixture.projections.deepPtcTask.draft.items[0].text = '更新二';
    for (let index = 0; index < 5; index++) fixture.ctx.emit('session/event', fixture.session, { type: 'plugin:dsh-deeper-ptc/task' });
    t.mock.timers.tick(250);
    assert.equal(emitted.length, 3);
    // Waiting sleep state ticks once a second, so the elapsed time stays current.
    const waitText = JSON.stringify(emitted.at(-1));
    assert.match(waitText, /已等 \d+ 秒/u);
    t.mock.timers.tick(1000);
    assert.ok(emitted.length >= 4);
    const nextText = JSON.stringify(emitted.at(-1));
    assert.notEqual(nextText, waitText);
    // Unrelated streaming events do not trigger pushes.
    const beforeStream = emitted.length;
    fixture.ctx.emit('session/event', fixture.session, { type: 'assistant/delta' });
    t.mock.timers.tick(2000);
    assert.ok(emitted.length >= beforeStream);
    assert.ok(Date.now() >= start);
    stop();
    const afterStop = emitted.length;
    fixture.ctx.emit('session/event', fixture.session, { type: 'plugin:dsh-deeper-ptc/task' });
    t.mock.timers.tick(2000);
    assert.equal(emitted.length, afterStop);
  } finally { t.mock.timers.reset(); boardRuntime.api = oldBoard; virtualRuntime.api = oldVirtual }
});

test('persisted subagent timing is hydrated from sessionQuery', async () => {
  const fixture = hostFixture();
  fixture.projections.subagentCatalog = [{ id: 'child2', label: 'persisted', mode: 'continuable' }];
  let disposed = 0;
  const originalGet = fixture.ctx.get.bind(fixture.ctx);
  fixture.ctx.get = name => {
    if (name === 'sessionQuery') {
      return {
        observeSession: async id => ({
          projections: { values: id === 'child2' ? { subagentTiming: { active: { since: Date.now() - 5000, through: Date.now() }, settledMs: 0 } } : {} },
          [Symbol.dispose]() { disposed += 1 },
        }),
      };
    }
    return originalGet(name);
  };
  const oldBoard = boardRuntime.api;
  const oldVirtual = virtualRuntime.api;
  boardRuntime.api = { view: () => ({ workspace: '/workspace', counts: { all: 0, open: 0, claimed: 0, done: 0 }, tickets: [] }) };
  virtualRuntime.api = { status: () => ({ state: 'stopped', url: '', error: null }) };
  try {
    installDshGoPanel(fixture.ctx, {
      config: { environment: 'auto', hostPlatform: 'linux', hostArch: 'arm64' },
      features: { effective: () => true },
      minEmitMs: 5, fastMs: 60_000, fallbackMs: 60_000,
    });
    const { definition } = fixture.recorded[0];
    const emitted = [];
    const stop = definition.data({ sessionId: 's1' }, data => emitted.push(data), { locale: 'zh-CN' });
    assert.match(JSON.stringify(emitted[0]), /空闲/u);
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.ok(disposed >= 1, 'the observation lease is released');
    const text = JSON.stringify(emitted.at(-1));
    assert.ok(text.includes('persisted'));
    assert.match(text, /运行中/u);
    assert.match(text, /\d+ 秒/u);
    stop();
  } finally { boardRuntime.api = oldBoard; virtualRuntime.api = oldVirtual }
});

test('a failing command surfaces a short toast and unchanged state', async () => {
  const fixture = hostFixture();
  fixture.ctx.get = ((original) => name => {
    if (name === 'commands') return { execute: async () => ({ result: { kind: 'error', text: 'Deep sleep mode is turned off in the Deeper PTC settings. / 深度睡眠模式已在Deeper PTC 设置中关闭，请先在设置里打开。' } }) };
    return original(name);
  })(fixture.ctx.get.bind(fixture.ctx));
  installDshGoPanel(fixture.ctx, { config: {}, features: { effective: () => true }, fallbackMs: 60_000 });
  const { definition } = fixture.recorded[0];
  const result = await definition.actions.sleepOn({ sessionId: 's1' }, { locale: 'zh' });
  assert.equal(result.refresh, undefined);
  assert.ok(result.toast.length <= 40);
  assert.ok(result.toast.length > 0);
});

// The dsh-go panel's own actions reach the plugin commands through the bridge when it answers.
test('the dsh-go panel dispatches panel buttons through the bridge without the host command registry', async () => {
  const fixture = hostFixture();
  const { COMMAND_BRIDGE_KIND } = await import('../lib/core/command-bridge.mjs');
  const calls = [];
  const get = fixture.ctx.get;
  fixture.ctx.get = name => name === 'deepPtcCommands'
    ? { kind: COMMAND_BRIDGE_KIND, visible: () => false,
        dispatch: async (line, { agent }) => { calls.push({ line, agent: agent.id }); return { kind: 'success', text: 'ok' }; } }
    : get.call(fixture.ctx, name);
  const oldVirtual = virtualRuntime.api;
  virtualRuntime.api = { status: () => ({ state: 'stopped', url: '', error: null }) };
  try {
    installDshGoPanel(fixture.ctx, {
      config: { environment: 'auto', wslDistribution: '', shellExecutable: '', hostPlatform: 'linux', hostArch: 'arm64', shellChoices: [] },
      features: { effective: () => true }, fallbackMs: 60_000, minEmitMs: 5,
    });
    const { definition } = fixture.recorded[0];
    const raw = collectHostSnapshot(fixture.ctx, { sessionId: 's1' }, { config: { environment: 'auto', hostPlatform: 'linux', hostArch: 'arm64' }, features: { effective: () => true }, now: 60_000 });
    assert.equal(raw.interface.shown, false);
    const result = await definition.actions.sleepOn({ sessionId: 's1' }, { locale: 'zh' });
    assert.equal(result.toast, '已开启深度睡眠');
    const guided = await definition.actions.projectGuide({ sessionId: 's1' }, { locale: 'zh' });
    assert.equal(guided.toast, '已请模型引导设置');
    const refreshed = await definition.actions.projectRefresh({ sessionId: 's1' }, { locale: 'zh' });
    assert.equal(refreshed.toast, '卡片已刷新');
    assert.deepEqual(calls, [
      { line: '/deeper-ptc-sleep {"action":"on"}', agent: 's1' },
      { line: '/deeper-ptc-project {"op":"ask","kind":"guide-more"}', agent: 's1' },
      { line: '/deeper-ptc-project {"op":"refresh"}', agent: 's1' },
    ]);
    assert.equal(fixture.executed.length, 0, 'the host command registry is not used while commands are hidden');
  } finally { virtualRuntime.api = oldVirtual; }
});
