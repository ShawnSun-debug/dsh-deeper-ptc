import test from 'node:test';
import assert from 'node:assert/strict';
import { firstSentence, trimDocComments } from '../lib/tools/sdk-trim.mjs';

const section = [
  'interface ToolArgsMap {',
  '  /** See and manage the model\'s own context notes in this conversation. list shows every named segment. */',
  '  context: {',
  '    /** Patch text: start with *** Begin Patch and end with *** End Patch. Use *** Add File: path with + lines. */',
  '    input: string;',
  '  } & Record<string, JsonValue>;',
  '}',
].join('\n');

test('every doc comment is shortened, not just the first one', () => {
  const out = trimDocComments(section);
  assert.notEqual(out, section, 'the text must change');
  assert.match(out, /\/\*\* See and manage the model's own context notes in this conversation\. /u, 'the tool description keeps one sentence');
  assert.match(out, /\/\*\* Patch text: start with \*\*\* Begin Patch and end with \*\*\* End Patch\. \*\//u, 'the parameter keeps one sentence and no pointer');
  assert.doesNotMatch(out, /Use \*\*\* Add File/u, 'the rest of the parameter sentence is gone');
  assert.match(out, /input: string;/u, 'structure is untouched');
});

test('a section with nothing to shorten comes back identical', () => {
  const short = 'interface ToolArgsMap {\n  /** One sentence. */\n  x: string;\n}';
  assert.equal(trimDocComments(short), short);
});

test('firstSentence caps a long sentence without splitting a word', () => {
  const long = 'word '.repeat(80) + 'end.';
  const out = firstSentence(long);
  assert.ok(out.length <= 140, 'capped at 140');
  assert.ok(out.endsWith('…'));
});
