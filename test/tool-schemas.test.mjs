import assert from 'node:assert/strict';
import test from 'node:test';
import { taskToolDefinition } from '../lib/tasks/task-tool.mjs';
import { CARD_TOOL_KINDS, cardToolDefinition } from '../lib/cards/card-tools.mjs';
import { projectToolDefinition } from '../lib/project/project-context.mjs';
import { virtualToolDefinition } from '../lib/creative/virtual-dsh.mjs';
import { schemaProblems as problems } from './harness.mjs';

// The PTC SDK renders a tool's parameters as TypeScript only when the schema stays inside the host's
// subset (dsh-tools assertSupportedJsonSchema); anything else becomes `unknown`, and the model has
// to guess the arguments. This mirrors that subset.


test('every Deeper PTC tool schema stays inside the SDK subset, so the model sees typed arguments', async () => {
  const tools = [cardToolDefinition(), projectToolDefinition(), taskToolDefinition(), virtualToolDefinition()];
  for (const tool of tools) assert.deepEqual(problems(tool.parameters), [], tool.name);
});

test('one card tool carries both kinds: display cards, and questions with the parent answer', async () => {
  const tool = cardToolDefinition();
  assert.equal(tool.name, 'ui_card');
  assert.deepEqual(tool.parameters.properties.kind.enum, CARD_TOOL_KINDS);
  assert.equal(tool.parameters.properties.kind.enum.includes('display'), true);
  assert.equal(tool.parameters.properties.kind.enum.includes('question'), true);
  assert.ok(tool.parameters.properties.questions, 'the question kind takes the questions the old tool took');
  assert.ok(tool.parameters.properties.answering, 'the parent answers an internal card with the same tool');
  assert.ok(tool.parameters.properties.values, 'answers travel as values');
  assert.equal(tool.parameters.required, undefined, 'no argument is required of both kinds');
});
