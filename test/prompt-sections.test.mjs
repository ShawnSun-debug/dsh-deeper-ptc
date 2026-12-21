import assert from 'node:assert/strict';
import test from 'node:test';
import { ASKING_WITH_CARDS, ASKING_WITHOUT_CARDS, HOST_GUIDANCE, installProgressReminder } from '../lib/context/progress.mjs';
import { reachabilityText } from '../lib/environment/rules.mjs';
import { personaFrom } from '../lib/preset/model.mjs';

function sections(questionCards) {
  const rows = new Map();
  const ctx = {
    on() {}, get: name => name === 'agentPresets' ? { presetForSession: session => session.preset } : undefined,
    systemPrompt: { section: row => { rows.set(row.name, row); }, context: () => {} },
  };
  installProgressReminder(ctx, { questionCards });
  return (name, preset = 'deeper-ptc', parentSession) => rows.get(name).text({ agent: { session: { id: 's', preset, header: { agentPreset: preset, parentSession } } } });
}

test('the asking section follows the conversation cards switch, so the model never looks for a missing tool', () => {
  let on = true;
  const text = sections(() => on);
  assert.ok(text('deeper-ptc:asking').startsWith(ASKING_WITH_CARDS));
  assert.match(ASKING_WITH_CARDS, /ask_user_question is not available/u);
  assert.match(ASKING_WITH_CARDS, /Ask with ui_card, kind: "question"/u);
  on = false;
  assert.ok(text('deeper-ptc:asking').startsWith(ASKING_WITHOUT_CARDS));
  assert.match(ASKING_WITHOUT_CARDS, /Question cards are off/u);
  assert.match(text('deeper-ptc:asking'), /answer it promptly with ui_card \(answering, values\).*Reply to other messages with send_message/u);
  const child = text('deeper-ptc:asking', 'deeper-ptc', 'parent');
  assert.match(child, /small, reversible uncertainties/u);
  assert.match(child, /write to you directly.*task action=report/u);
  assert.match(child, /never ask the user to fill in or confirm/u);
  assert.equal(text('deeper-ptc:asking', 'ptc'), '', 'other modes keep their own question tool');
});

test('the host section tells the model what DSH and Deeper PTC are, so it does not explore the host', () => {
  const text = sections(() => true);
  assert.equal(text('deeper-ptc:host'), HOST_GUIDANCE);
  assert.match(HOST_GUIDANCE, /Do not explore the DSH installation/u);
  assert.match(HOST_GUIDANCE, /dsh-doc skill/u);
  assert.equal(text('deeper-ptc:host', 'ptc'), '');
});

test('the task-card guidance stays out of the base persona', () => {
  const persona = personaFrom().suffix;
  assert.doesNotMatch(persona, /File before acting/u);
  assert.doesNotMatch(persona, /one-line task is still a task/u);
});

test('the persona names no question tool of its own; reachability names the one in use', () => {
  const persona = personaFrom().suffix;
  assert.doesNotMatch(persona, /ask_user_question/u);
  assert.match(persona, /## Understand what the user really wants/u);
  assert.match(persona, /Never silently assume a detail that changes the result/u);
  // The two constraints that stay as they were.
  assert.match(persona, /## Spend an unlimited budget on the work/u);
  assert.match(persona, /## Work visibly/u);
  assert.match(reachabilityText({ foregroundSeconds: 30, maxQuestionSeconds: 300, maxPollsPerProgram: 3, questionCards: true }), /returns at once. The conversation then waits/u);
  assert.match(reachabilityText({ foregroundSeconds: 30, maxQuestionSeconds: 300, maxPollsPerProgram: 3 }), /ask_user_question waits at most 300 s/u);
});

test('the bundled English fallback persona aligns with plan/task gates and engineering discipline', () => {
  const persona = personaFrom().suffix;
  assert.doesNotMatch(persona, /start immediately without waiting for approval/u);
  assert.doesNotMatch(persona, /Do not write a plan message/u);
  assert.match(persona, /## Engineering investigation and reading discipline/u);
  assert.match(persona, /## Systematic debugging and root-cause analysis/u);
  assert.match(persona, /## Code quality, design and patch discipline/u);
  assert.match(persona, /Never rationalize away an explicit user requirement/u);
  assert.match(persona, /Check repository baseline and remote freshness/u);
  assert.match(persona, /Diagnose CI vs local divergence/u);
  assert.match(persona, /Pre-completion self-audit/u);
});
