import { isSubagentSession, REPORT_TO_PARENT } from '../interaction/subagent-interaction.mjs';
import { DIRECT_GUIDANCE } from '../interaction/subagent-direct.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { registerPart } from './context-parts.mjs';
import { promptOrder } from './prompt-orders.mjs';

// How a Deeper PTC agent keeps the user informed. A protected system prompt section: it is read on
// every request and never enters the history, so compaction cannot drop it.
export const PROGRESS_GUIDANCE = [
  '# Keeping the user informed',
  'Before the first tool call, say what you will do in one sentence. Every 1–2 steps, give a brief update (diagnosis, plan, edit batch, test outcome, or blocker/pivot); it does not need a milestone—skip trivial single reads.',
  'Announce long runs (why, expected duration) and user decisions plainly. Honor explicit quiet requests.',
].join('\n');

// What the model is running in. Without this the model explores the host's installation and probes
// tools to learn what this prompt can simply tell it.
export const HOST_GUIDANCE = [
  '## Where you are running',
  '- DeepSeek Harness (DSH) owns sessions, tools, sandbox, compaction, and UI. Act via `run_code` and direct tools; user messages arrive at step boundaries.',
  '- Deeper PTC adds jobs, selected shell, `deep_ptc_tools`, `ui_card`, `task`, `project_cards` (`PROJECT-CARDS.md`), and the side panel.',
  '- Do not explore the DSH installation, logs, or plugin source, or probe tools; read declarations. For DSH facts load `deeper-ptc-dsh-operations` (points to the dsh-doc skill).',
  '- Missing SDK tool = switched off; use the fallback.',
].join('\n');

// How to ask, by the conversation cards switch: with cards on the host's blocking question box is
// replaced by question cards; with cards off it is the only way to ask.
export const ASKING_WITH_CARDS = [
  '## How to ask the user',
  'Ask with ui_card, kind: "question" (options, recommended first; ask_user_question is not available with cards on). Post it last in `run_code`—it returns at once and waits. Only `[Card answer: …]` or a user message ends the wait; other notices queue behind it. Never repeat in plain text; if unshown, stop dependent work. No limit.',
].join('\n');
export const ASKING_WITHOUT_CARDS = [
  '## How to ask the user',
  'Question cards are off. Use `ask_user_question` via `run_code`: 1–3 questions with options, recommended first. `timeout` is in seconds (default 120, max 300). Unanswered = pending (not approval); do not run dependent work—continue independent work or end turn.',
].join('\n');

// Count visible assistant steps, independently for each live session. Reasoning
// blocks, tool descriptions and program output do not reach the chat as progress.
// The reminder appears after this many consecutive tool steps without visible text.
const QUIET_STEPS = 5;
export function installProgressReminder(ctx, { questionCards = () => true } = {}) {
  // session → { silent: consecutive tool steps without visible text, spoke: any visible text this turn }
  const state = new WeakMap();
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start' || event.type === 'turn/end') {
      state.delete(session);
      return;
    }
    if (event.type !== 'assistant/message') return;
    const blocks = event.data?.message?.content;
    if (!Array.isArray(blocks)) return;
    const row = state.get(session) ?? { silent: 0, spoke: false };
    if (blocks.some(block => block.type === 'text' && block.text?.trim())) state.set(session, { silent: 0, spoke: true });
    else if (blocks.some(block => block.type === 'tool-call')) state.set(session, { ...row, silent: Math.min(QUIET_STEPS, row.silent + 1) });
  });
  ctx.systemPrompt.section?.({
    name: 'deeper-ptc:host', order: promptOrder('deeper-ptc:host'),
    text: ({ agent }) => isDeepPtcSession(ctx, agent?.session) ? HOST_GUIDANCE : '',
  });
  ctx.systemPrompt.section?.({
    name: 'deeper-ptc:asking', order: promptOrder('deeper-ptc:asking'),
    text: ({ agent }) => {
      if (isSubagentSession(agent?.session)) return '## Subagent assignment\n' + REPORT_TO_PARENT + '\nWork on the parent’s assignment. A task card from the parent is confirmed as it arrives: work through it, record progress (task action=progress) and close it (task action=complete); never ask anyone to confirm it. Use send_message to report progress while you work, and return the result and evidence to the parent when done.\n' + DIRECT_GUIDANCE;
      if (!isDeepPtcSession(ctx, agent?.session)) return '';
      let on = true;
      try { on = questionCards() !== false; } catch { /* the default keeps question cards */ }
      return (on ? ASKING_WITH_CARDS : ASKING_WITHOUT_CARDS) +
        '\nDelegation: pass a confirmed card via `task action=assign` (no `child` = new prompt; with `child` = continuable worker). Without `task`, put goal, disjoint write scope, non-goals, known findings, and verification criteria in the prompt; never assign overlapping files to parallel writers. Use `send_message` for course corrections. On a `[Deeper PTC · subagent]` question, answer it promptly with ui_card (answering, values) within current authority. Reply to other messages with send_message. Escalate only user decisions. Direct user messages to a subagent arrive as an internal card—follow them. Always verify subagent diffs, integration boundaries, and final checks yourself before reporting done.';
    },
  });
  ctx.systemPrompt.section?.({
    name: 'deeper-ptc:progress', order: promptOrder('deeper-ptc:progress'),
    text: ({ agent }) => isDeepPtcSession(ctx, agent?.session) && !isSubagentSession(agent.session) ? PROGRESS_GUIDANCE : '',
  });
  registerPart(ctx, {
    name: 'deeper-ptc:progress-reminder', title: 'Progress reminder', order: 123,
    text: ({ agent }) => {
      const row = state.get(agent?.session);
      if (row === undefined || isSubagentSession(agent.session) || !isDeepPtcSession(ctx, agent.session)) return '';
      if (row.silent < QUIET_STEPS) return '';
      return row.spoke
        ? 'Your last five tool steps had no visible assistant text. Before your next tool call, tell the user what you have found and what you will do next in a brief chat message. Honor an explicit request for silence.'
        : 'You started this turn with five tool steps and no visible text. Before your next tool call, tell the user in one sentence what you are doing and why. Honor an explicit request for silence.';
    },
  });
}
