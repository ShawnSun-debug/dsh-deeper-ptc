import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BLOCK_TYPES, blockSchema, cardInputs, readBlocks } from '../lib/cards/card-blocks.mjs';
import { readCardInput } from '../lib/cards/cards.mjs';

// The explorer block: several local views over one result, each holding plain display blocks.
const stats = { type: 'stats', items: [{ label: '通过', value: 11, tone: 'success' }, { label: '待核验', value: 1, tone: 'warn' }] };
const table = { type: 'table', columns: ['样例', '状态'], rows: [['空行', '待核验'], ['引号', '通过']] };
const explorer = { type: 'explorer', views: [{ label: '总览', blocks: [stats] }, { label: '明细', blocks: [table] }] };
const read = body => readCardInput({ title: 't', ...body });
const issues = body => read(body).issues?.join(' | ') ?? '';

test('an explorer reads as tabs by default and its views keep their display blocks', () => {
  const { card, issues: reported } = read({ blocks: [explorer] });
  assert.equal(reported, undefined);
  const block = card.blocks[0];
  assert.equal(block.type, 'explorer');
  assert.equal(block.mode, 'tabs', 'tabs when the model names no mode');
  assert.deepEqual(block.views.map(view => view.label), ['总览', '明细']);
  assert.deepEqual(block.views.map(view => view.blocks.map(child => child.type)), [['stats'], ['table']]);
  assert.deepEqual(block.views[0].blocks[0].items, [{ label: '通过', value: '11', tone: 'success' }, { label: '待核验', value: '1', tone: 'warn' }]);
  // Readers are idempotent: what the reader produced reads back unchanged, which is what lets
  // stored state be re-validated on every projection.
  const again = read({ blocks: [block] });
  assert.equal(again.issues, undefined);
  assert.deepEqual(again.card.blocks[0], block);
});

test('a slider keeps its mode, and a title names the whole explorer', () => {
  const slider = { type: 'explorer', mode: 'slider', title: '并发数', views: explorer.views };
  const { card } = read({ blocks: [slider] });
  assert.equal(card.blocks[0].mode, 'slider');
  assert.equal(card.blocks[0].title, '并发数');
  assert.match(issues({ blocks: [{ ...slider, mode: 'carousel' }] }), /blocks\.0\.mode/u);
});

test('explorer views are bounded, named and distinct', () => {
  const view = (label, blocks = [stats]) => ({ label, blocks });
  assert.match(issues({ blocks: [{ type: 'explorer', views: [view('一')] }] }), /blocks\.0\.views: use 2-6 items/u);
  assert.match(issues({ blocks: [{ type: 'explorer', views: Array.from({ length: 7 }, (_, i) => view('视图' + i)) }] }), /use 2-6 items/u);
  assert.match(issues({ blocks: [{ type: 'explorer', views: [view('总览'), view('总览')] }] }), /labels must be distinct/u);
  assert.match(issues({ blocks: [{ type: 'explorer', views: [view(''), view('明细')] }] }), /blocks\.0\.views\.0\.label: required/u);
  assert.match(issues({ blocks: [{ type: 'explorer', views: [view('总览', []), view('明细')] }] }), /blocks\.0\.views\.0\.blocks: use 1-4 items/u);
  assert.match(issues({ blocks: [{ type: 'explorer', views: [view('总览', [stats, stats, stats, stats, stats]), view('明细')] }] }), /use 1-4 items/u);
});

test('a view holds plain display blocks only: no inputs, no nested explorer', () => {
  const bad = type => issues({ blocks: [{ type: 'explorer', views: [{ label: '总览', blocks: [{ type }] }, { label: '明细', blocks: [stats] }] }] });
  for (const type of ['choice', 'field', 'explorer']) assert.match(bad(type), /blocks\.0\.views\.0\.blocks\.0: expected a plain display block/u, type);
  assert.match(issues({ blocks: [{ type: 'explorer', views: [{ label: '总览', blocks: ['no'] }, { label: '明细', blocks: [stats] }] }] }), /expected a plain display block/u);
});

test('a nested issue names the view and the block it came from', () => {
  const broken = { type: 'explorer', views: [
    { label: '总览', blocks: [{ type: 'line', points: [1] }] },
    { label: '明细', blocks: [{ type: 'table', columns: ['a', 'b'], rows: [['1']] }] }] };
  const reported = issues({ blocks: [broken] });
  assert.match(reported, /blocks\.0\.views\.0\.blocks\.0\.points/u);
  assert.match(reported, /blocks\.0\.views\.1\.blocks\.0\.rows\.0: each row needs 2 cells/u);
});

test('browsing is presentation: an explorer takes no input and no value', () => {
  assert.equal(BLOCKS.explorer.interactive, undefined);
  const { card } = read({ blocks: [explorer] });
  assert.equal(cardInputs(card).size, 0);
  const withChoice = read({ blocks: [explorer, { type: 'choice', name: 'plan', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] });
  assert.deepEqual([...cardInputs(withChoice.card).keys()], ['plan'], 'a real input still reports itself');
});

test('the tool schema offers views outside and plain blocks inside', () => {
  const schema = blockSchema();
  assert.ok(schema.properties.type.enum.includes('explorer'));
  assert.deepEqual(schema.properties.mode.enum, ['tabs', 'slider']);
  assert.equal(schema.properties.views.items.required.join(','), 'label,blocks');
  const nested = schema.properties.views.items.properties.blocks.items;
  assert.equal(nested.properties.views, undefined, 'views do not nest');
  assert.equal(nested.properties.mode, undefined, 'only the outer block names its mode');
  assert.equal(nested.properties.type.description, undefined, 'the nested enum does not repeat the block catalogue');
  for (const type of ['explorer', 'choice', 'field']) assert.equal(nested.properties.type.enum.includes(type), false, type);
  for (const type of ['stats', 'table', 'callout']) assert.ok(nested.properties.type.enum.includes(type), type);
  assert.deepEqual([...nested.properties.type.enum].sort(), [...BLOCK_TYPES].filter(type => !['explorer', 'choice', 'field'].includes(type)).sort());
});

test('a card holding an explorer is read like any other card', () => {
  const blocks = readBlocks({ blocks: [{ ...explorer, title: '导入器回归测试' }] }, []);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].title, '导入器回归测试');
});
