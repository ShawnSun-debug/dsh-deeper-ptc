import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PLUGIN_SKILLS } from '../lib/skill/plugin-skills.mjs';

const directory = new URL('../lib/skill/bundled-skills/', import.meta.url);
const ids = ['grill', 'to-spec', 'to-tickets'];
const read = id => readFileSync(new URL(id + '.md', directory), 'utf8');

test('the kickoff skills ship with the plugin', () => {
  for (const id of ids) {
    const row = PLUGIN_SKILLS.find(([entry]) => entry === id);
    assert.ok(row, id + ' is not registered in PLUGIN_SKILLS');
    assert.ok(row[1].length > 20, id + ' has no model-facing description');
    assert.match(read(id), /^# \S/u);
  }
});

test('grill points at the kickoff handoff and keeps questions on cards', () => {
  const text = read('grill');
  for (const needle of ['设计树', '前沿（frontier）', '`ui_card`', 'deeper-ptc-to-spec', '共享看板']) assert.ok(text.includes(needle), 'grill is missing ' + needle);
  for (const old of ['ask_user_question', 'disable-model-invocation']) assert.equal(text.includes(old), false, 'grill still mentions ' + old);
});

test('to-spec and to-tickets use the chosen output form instead of a missing tracker', () => {
  for (const id of ['to-spec', 'to-tickets']) {
    const text = read(id);
    assert.ok(text.includes('docs/agents/issue-tracker.md'), id + ' never names the tracker doc');
    assert.ok(text.includes('.scratch/<feature-slug>/'), id + ' never names the local ticket location');
    assert.ok(text.includes('shared board'), id + ' never names the workspace shared board');
    assert.ok(text.includes('ui_card'), id + ' never asks through a question card');
    assert.equal(text.includes('/ask-matt'), false, id + ' still points at /ask-matt');
    assert.equal(text.includes('domain-modeling'), false, id + ' still points at domain-modeling');
  }
  const tickets = read('to-tickets');
  for (const needle of ['**Blocked by:**', 'Acceptance criterion', 'ready-for-agent', 'Do NOT implement the tickets']) assert.ok(tickets.includes(needle), 'to-tickets is missing ' + needle);
});

test('to-tickets ends by publishing the approved tickets to the workspace shared board', () => {
  const text = read('to-tickets');
  for (const needle of ['### 6. Publish the tickets to the workspace shared board', '`board` tool', '`action: "list"`', '`action: "post"`', '`title`', '`background`', '`ask`', '`acceptance`', '**Blocked by**', 'confirmed task card', 'dependency order']) {
    assert.ok(text.includes(needle), 'to-tickets is missing ' + needle);
  }
});
