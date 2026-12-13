import assert from 'node:assert/strict';
import test from 'node:test';
import { taskToolDefinition } from '../lib/tasks/task-tool.mjs';
import { CARD_TOOL_KINDS, cardToolDefinition } from '../lib/cards/card-tools.mjs';
import { projectToolDefinition } from '../lib/project/project-context.mjs';
import { virtualToolDefinition } from '../lib/creative/virtual-dsh.mjs';

// The PTC SDK renders a tool's parameters as TypeScript only when the schema stays inside the host's
// subset (dsh-tools assertSupportedJsonSchema); anything else becomes `unknown`, and the model has
// to guess the arguments. This mirrors that subset.
const KEYWORDS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'description', 'title', 'default', 'examples', 'deprecated']);

function problems(schema, path = 'schema') {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return [`${path}: not a schema object`];
  const found = [];
  for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) found.push(`${path}.${key}: unsupported keyword`);
  if (schema.type !== undefined && typeof schema.type !== 'string') found.push(`${path}.type: use one type string (oneOf for alternatives)`);
  for (const [name, child] of Object.entries(schema.properties ?? {})) found.push(...problems(child, `${path}.properties.${name}`));
  if (schema.items !== undefined) found.push(...problems(schema.items, `${path}.items`));
  for (const [index, child] of (schema.oneOf ?? []).entries()) found.push(...problems(child, `${path}.oneOf.${index}`));
  return found;
}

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
