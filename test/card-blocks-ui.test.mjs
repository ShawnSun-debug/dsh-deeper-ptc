import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';

// The display side of the dynamic blocks: local tabs, a scenario slider, and table filtering and
// sorting inside a view. None of it may reach the server.
function fixture() {
  let plugin;
  const slots = new Map();
  const calls = [];
  vm.runInNewContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: definition => { plugin = definition.factory(() => React); } } },
  });
  const ctx = { uiConversation: { events: { register() {} } }, locale: { bind: () => key => key, register() {} }, effect: fn => fn(),
    configForms: { get() {}, whileServed: () => () => {} },
    remote: { commands: { async execute(...args) { calls.push(args); return { ok: true }; } },
      session: { async prompt(request) { calls.push(request); return { ok: true }; } } },
    slots: { inject: (name, callback) => callback(), register: (slot, render) => { slots.set(slot.id ?? slot.key, { slot, render }); } } };
  ctx.inject = (deps, callback) => callback(ctx);
  plugin.apply(ctx);
  return { cards: slots.get('deeper-ptc-cards'), calls };
}

const stateOf = (cards, turn = 1) => ({ v: 2, seq: cards.length, turn,
  versions: cards.map((card, index) => ({ rev: index + 1, turn: 1, anchor: 1, ...card })) });
async function render(f, cards) {
  const injected = f.cards.slot.inject('session-A');
  let view;
  await act(async () => { view = Renderer.create(React.createElement(f.cards.render, { ...injected, node: { data: { anchor: '1' } },
    turn: { turn: 1 }, useProjection: key => key === 'deepPtcCards' ? stateOf(cards) : undefined })); });
  return view;
}
const byClass = (view, className) => view.root.findAll(node => node.props?.className === className);
const card = (blocks, extra = {}) => ({ id: 'x', title: 'X', phase: 'open', blocks, ...extra });
const cellsOf = table => table.findAllByType('td').map(node => node.props.children);

test('a tabs explorer switches views locally and sends nothing', async () => {
  const f = fixture();
  const view = await render(f, [card([{ type: 'explorer', title: '场景', views: [
    { label: '总览', blocks: [{ type: 'stats', items: [{ label: '通过', value: '11' }] }] },
    { label: '明细', blocks: [{ type: 'table', columns: ['样例', '状态'], rows: [['空行', '待核验']] }] }] }])]);
  try {
    assert.equal(byClass(view, 'dpt-explorer').length, 1);
    assert.deepEqual(byClass(view, 'dpt-cc-cap').map(node => node.props.children), ['场景'], 'the explorer title is its caption');
    const tabs = byClass(view, 'dpt-explore-tabs')[0].findAllByType('button');
    assert.deepEqual(tabs.map(node => node.props.children), ['总览', '明细']);
    assert.deepEqual(tabs.map(node => node.props['aria-pressed']), [true, false]);
    assert.equal(byClass(view, 'dpt-cc-stats').length, 1, 'the first view shows');
    await act(async () => tabs[1].props.onClick());
    assert.equal(byClass(view, 'dpt-cc-stats').length, 0, 'only the selected view shows');
    assert.equal(byClass(view, 'dpt-cc-table').length, 1);
    assert.equal(byClass(view, 'dpt-explore-view')[0].props['aria-live'], 'polite');
    assert.deepEqual(f.calls, [], 'browsing never calls the server');
  } finally { await act(async () => view.unmount()); }
});

test('a scenario slider steps through its discrete views', async () => {
  const f = fixture();
  const slider = { type: 'explorer', mode: 'slider', views: [
    { label: '1 路', blocks: [{ type: 'bars', items: [{ label: '读取', value: 60 }] }] },
    { label: '2 路', blocks: [{ type: 'bars', items: [{ label: '读取', value: 40 }] }] },
    { label: '4 路', blocks: [{ type: 'bars', items: [{ label: '读取', value: 20 }] }] }] };
  const view = await render(f, [card([slider])]);
  try {
    const range = () => view.root.find(node => node.type === 'input' && node.props.type === 'range');
    assert.equal(range().props.max, 2);
    assert.equal(range().props.value, 0);
    assert.equal(range().props['aria-valuetext'], '1 路');
    await act(async () => range().props.onChange({ target: { value: '2' } }));
    assert.equal(range().props['aria-valuetext'], '4 路');
    assert.match(JSON.stringify(view.toJSON()), /3 \/ 3/u, 'the position is written out');
    assert.equal(byClass(view, 'dpt-explore-tabs').length, 0, 'a slider has no tabs');
    assert.deepEqual(f.calls, []);
  } finally { await act(async () => view.unmount()); }
});

test('a table inside a view filters and sorts; a plain table does neither', async () => {
  const f = fixture();
  const table = { type: 'table', columns: ['模块', '用例数'], rows: [['a', '9'], ['b', '10'], ['c', '2']] };
  const view = await render(f, [card([{ type: 'explorer', views: [{ label: '明细', blocks: [table] },
    { label: '其它', blocks: [{ type: 'text', text: 'x' }] }] }])]);
  try {
    const search = view.root.find(node => node.type === 'input' && node.props.type === 'search');
    assert.equal(search.props.placeholder, 'exploreFilter');
    assert.equal(search.props['aria-label'], 'exploreFilter');
    const cells = () => cellsOf(byClass(view, 'dpt-cc-table')[0]);
    assert.deepEqual(cells(), ['a', '9', 'b', '10', 'c', '2'], 'unsorted as written');
    const heading = label => view.root.findAll(node => node.type === 'button').find(node => node.props.children?.[0] === label);
    const sortState = () => view.root.findAll(node => node.type === 'th').map(node => node.props['aria-sort']);
    await act(async () => heading('用例数').props.onClick());
    assert.deepEqual(cells(), ['c', '2', 'a', '9', 'b', '10'], 'numbers sort as numbers');
    assert.deepEqual(sortState(), [undefined, 'ascending']);
    await act(async () => heading('用例数').props.onClick());
    assert.deepEqual(cells(), ['b', '10', 'a', '9', 'c', '2'], 'a second click reverses');
    assert.deepEqual(sortState(), [undefined, 'descending']);
    await act(async () => search.props.onChange({ target: { value: '1' } }));
    assert.deepEqual(cells(), ['b', '10'], 'the filter matches any cell');
    await act(async () => search.props.onChange({ target: { value: 'nothing' } }));
    assert.equal(byClass(view, 'dpt-cc-table')[0].findAllByType('td').length, 0);
    assert.equal(view.root.findAll(node => node.props?.role === 'status').length, 1, 'the empty state is announced');
    assert.match(JSON.stringify(view.toJSON()), /exploreEmpty/u);
    assert.deepEqual(f.calls, []);
  } finally { await act(async () => view.unmount()); }
  const plain = await render(f, [card([table])]);
  try {
    assert.equal(plain.root.findAll(node => node.type === 'input' && node.props.type === 'search').length, 0);
    assert.equal(plain.root.findAll(node => node.type === 'th' && node.findAllByType('button').length > 0).length, 0, 'a plain table has no sort buttons');
  } finally { await act(async () => plain.unmount()); }
});

test('corresponding bars keep one scale across views', async () => {
  const f = fixture();
  const bars = value => ({ type: 'bars', unit: 'ms', items: [{ label: '读取', value }] });
  const view = await render(f, [card([{ type: 'explorer', mode: 'slider', views: [
    { label: '1 路', blocks: [bars(60)] }, { label: '4 路', blocks: [bars(120)] }] }])]);
  try {
    const width = () => byClass(view, 'dpt-cc-bar')[0].props.style.width;
    assert.equal(width(), '50%', 'the smaller reading is drawn against the largest one anywhere');
    const range = view.root.find(node => node.type === 'input' && node.props.type === 'range');
    await act(async () => range.props.onChange({ target: { value: '1' } }));
    assert.equal(width(), '100%');
  } finally { await act(async () => view.unmount()); }
});

test('consecutive displays pair, and a decision, buttons or a table take the row', async () => {
  const f = fixture();
  const rowsCard = (id, n) => ({ id, title: id, phase: 'open', blocks: [{ type: 'rows', items: Array.from({ length: n }, (_, i) => ({ label: 'k' + i, value: 'v' })) }] });
  const sizes = async cards => {
    const view = await render(f, cards);
    try {
      return view.root.findAll(node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes('dpt-cc'))
        .map(node => node.props['data-size'] ?? 'full');
    } finally { await act(async () => view.unmount()); }
  };
  assert.deepEqual(await sizes([rowsCard('a', 3), rowsCard('b', 3)]), ['half', 'half'], 'two displays share a row');
  assert.deepEqual(await sizes([rowsCard('a', 3), { ...rowsCard('b', 3), actions: [{ id: 'x', label: 'x', reply: true }] }]), ['full', 'full'],
    'a card with buttons keeps the row to itself');
  assert.deepEqual(await sizes([rowsCard('a', 3),
    { id: 't', title: 't', phase: 'open', blocks: [{ type: 'table', columns: ['a', 'b'], rows: [['1', '2']] }] }, rowsCard('c', 3)]),
  ['full', 'full', 'full'], 'a table takes the row and parts the two displays');
  assert.deepEqual(await sizes([rowsCard('a', 3), rowsCard('b', 7)]), ['full', 'full'], 'long rows are wide content');
  const decision = { id: 'q', kind: 'question', title: 'Q', phase: 'open', questions: [{ id: 'p', prompt: 'p', type: 'single', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] };
  assert.deepEqual(await sizes([decision, rowsCard('b', 3)]), ['full', 'full'], 'a question never pairs');
});
