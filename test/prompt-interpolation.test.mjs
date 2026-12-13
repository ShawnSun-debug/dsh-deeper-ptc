import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../lib/' + file, import.meta.url), 'utf8');

test('contexts that carry user text opt out of prompt interpolation', () => {
  const contexts = [
    ['tasks/task-context.mjs', 'deeper-ptc:task-state'],
    ['project/project-context.mjs', 'deeper-ptc:project-cards-state'],
    ['interaction/intervention.mjs', 'deeper-ptc:interventions'],
    ['sleep/sleep-context.mjs', 'deeper-ptc:deep-sleep'],
  ];
  for (const [file, name] of contexts) {
    const source = read(file);
    const start = source.indexOf("name: '" + name + "'");
    assert.ok(start >= 0, file + ' registers ' + name);
    assert.match(source.slice(start, start + 600), /interpolate: false/u, file + ' ' + name + ' opts out');
  }
});

test('the two prompt sections that can carry user cards opt out too', () => {
  for (const [file, anchor] of [
    ['tasks/task-context.mjs', 'systemPrompt.section({ name: SECTION_NAME'],
    ['project/project-context.mjs', 'systemPrompt.section({ name: SECTION'],
  ]) {
    const source = read(file);
    const start = source.indexOf(anchor);
    assert.ok(start >= 0, file + ' registers its section');
    assert.match(source.slice(start, start + 300), /interpolate: false/u, file + ' section opts out');
  }
});

// The interruption quotes the message that settled the cards: the user's own words, verbatim.
test('the interruption part carries the user’s words, so it opts out as well', () => {
  const source = read('context/card-interruption.mjs');
  const start = source.indexOf('registerPart(ctx,');
  assert.ok(start >= 0, 'context/card-interruption.mjs registers its part');
  assert.match(source.slice(start, start + 400), /interpolate: false/u);
});
