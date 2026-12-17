// One batch of step input can carry a job notice in front of the user's chat. The user's message is
// ordered first there too, whether or not a card held the step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';
import { SYSTEM_SOURCE } from '../lib/interaction/sources.mjs';
import { gateHarness, gateMessage as msg } from './harness.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };


test('a job notice in front of the user\'s chat in one batch is moved behind it', async () => {
  const g = gateHarness();
  const decision = await g.step([msg('job', 'job done'), msg('user', 'go on')]);
  assert.deepEqual(g.seen[0], ['go on', 'job done'], 'the host reads the user first');
  assert.deepEqual(decision.messages.map(message => message.id), ['go on', 'job done'], 'and so does the model');
});

test('a batch from one source keeps its own order exactly', async () => {
  const g = gateHarness();
  await g.step([msg(SYSTEM_SOURCE, 'notice one'), msg('job', 'notice two')]);
  assert.deepEqual(g.seen[0], ['notice one', 'notice two'], 'information alone is never reordered');
  await g.step([msg('user', 'first'), msg('user', 'second')]);
  assert.deepEqual(g.seen[1], ['first', 'second'], 'the user\'s own messages keep their order');
});

test('a mixed batch keeps the order inside each source while the user goes first', async () => {
  const g = gateHarness();
  await g.step([msg('job', 'n1'), msg('user', 'u1'), msg(SYSTEM_SOURCE, 'n2'), msg('user', 'u2')]);
  assert.deepEqual(g.seen[0], ['u1', 'u2', 'n1', 'n2']);
  await g.step([msg('user', 'u1'), msg('job', 'n1'), msg('user', 'u2')]);
  assert.deepEqual(g.seen[1], ['u1', 'u2', 'n1'], 'a user message behind a notice is still moved up');
});
