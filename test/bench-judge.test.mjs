import test from 'node:test';
import assert from 'node:assert/strict';
import { compareRuns, featuresOf, signatureOf } from '../bench/judge.mjs';

const writeTurn = [
  '[user] 改一下 greet',
  '[assistant] 我先读文件。',
  '[tool call] run_code {"code":"..."}',
  '[sdk call] read {"file_path":"probe.js"}',
  '[sdk call] write {"file_path":"probe.js"}',
  '[sdk call] pwsh {"command":"node probe.js"}',
  '[assistant] 改好了。',
];

test('a run is summarized by its structure, not its wording', () => {
  const features = featuresOf(writeTurn);
  assert.equal(features.uniqueEntry, true);
  assert.equal(features.firstTool, 'read');
  assert.equal(features.wrote, true);
  assert.equal(features.verified, true, 'a check after the write counts as verification');
  assert.equal(features.asked, false);
});

test('two runs of the same shape match even when the words differ', () => {
  const other = [
    '[user] 改一下 greet',
    '[assistant] 好的，先看看。',
    '[tool call] run_code {"code":"..."}',
    '[sdk call] read {}',
    '[sdk call] edit {}',
    '[sdk call] pwsh {}',
  ];
  assert.equal(compareRuns(writeTurn, other).same, true);
});

test('a different shape is reported field by field', () => {
  const asked = ['[tool call] run_code {}', '[sdk call] ui_card {"kind":"question","title":"Q"}'];
  const result = compareRuns(writeTurn, asked);
  assert.equal(result.same, false);
  assert.deepEqual(result.differences.map(d => d.field).sort(), ['asked', 'firstTool', 'verified', 'wrote']);
  // The contract core only counts the mandatory shapes, so the differences above collapse to the ones it names.
  assert.deepEqual(result.coreDifferences.map(d => d.field).sort(), ['verified', 'wrote']);
  assert.equal(result.coreSame, false);
});

test('a tool called outside run_code breaks the single-entry rule', () => {
  const direct = ['[tool call] write {}', '[sdk call] write {}'];
  assert.equal(featuresOf(direct).uniqueEntry, false);
  assert.equal(signatureOf(featuresOf(direct)).uniqueEntry, false);
});
