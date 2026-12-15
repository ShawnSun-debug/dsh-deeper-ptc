// The one tool the model posts cards with, writing straight into the interaction ledger:
//
//   kind 'display' (default)  a panel the user reads or operates: header, blocks, a note, up to four
//                             buttons. A card with buttons waits; a plain display card does not.
//   kind 'question'           a question card: each question is a single choice, a multiple one or a
//                             short text answer, with an optional recommendation. It always waits.
//   answering + values        the parent answers a subagent's question card with the same tool
//                             (lib/interaction/parent-answers.mjs).
//
// Question cards used to be posted by a second tool on a preset row of their own, so other modes kept
// their own question tool. They are a kind of the one card ledger, so one entry point, one set of wait
// rules and one render path cover them; the host's ask_user_question stays replaced by them while
// question cards are on (lib/preset/model.mjs).
//
// Posting never waits. A card that asks the user is stored and the call returns at once; the step
// after the program is held by the gate until the user answers or writes (lib/interaction/gate.mjs).
// The model therefore never sits inside run_code for a human, and a long decision cannot time out.

import { REPORT_TO_PARENT } from '../interaction/subagent-interaction.mjs';
import { userIsElsewhere } from '../interaction/subagent-direct.mjs';
import { ledgerRuntime } from '../interaction/ledger.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { CARD_KIND } from '../interaction/bodies.mjs';
import { DISMISSED, MAX_ID, isWaiting, latestOf, records } from '../interaction/ledger-state.mjs';
import { ledgerDigestWithClosed } from '../interaction/dismissed-digest.mjs';
import { blockSchema, ICONS, TONES } from './card-blocks.mjs';
import { CARD_SIZES, CARD_TOOL, readCardInput } from './cards.mjs';
import { QUESTION_KIND, QUESTION_TYPES, readQuestionInput } from './card-questions.mjs';
import { cardView } from './card-text.mjs';
import { hostLanguage } from './decisions.mjs';
import { noteMobileView } from '../notify/mobile-view.mjs';
import { askParent, parentRuntime } from '../interaction/parent-questions.mjs';
import { answerParentQuestion } from '../interaction/parent-answers.mjs';

/** The `kind` values the card tool takes; the display kind is the ledger's plain card. */
export const CARD_TOOL_KINDS = ['display', QUESTION_KIND];

/** What the model reads after posting a card that waits. */
export const WAITS_NEXT = 'The user sees the card now and the conversation waits for them. Finish this program without changing anything; the next step starts with their decision. Do not ask the same thing again in text.';

// ui_card is registered for the whole profile, so a conversation on another preset (safe mode, the
// official ptc preset) has it too. Only a Deeper PTC conversation is covered by the gate that holds the
// step after a card (lib/interaction/interaction.mjs), so only there may a card claim to wait: elsewhere
// the model would read "the conversation waits for them" and keep changing files in the same program.
const QUESTION_ELSEWHERE = toParent => `Question cards wait only in a Deeper PTC conversation, and this one is on another preset, so the card would not hold the step. ${toParent
  ? 'Report to your parent with send_message instead.'
  : 'Ask with ask_user_question instead.'}`;
const ANSWER_ELSEWHERE = 'Answering a subagent card works only in a Deeper PTC conversation, and this one is on another preset. Answer the subagent with send_message instead.';

/** Whether this conversation is one the interaction core covers: only there does a card hold the next step. */
function holdsStep(exec) {
  const session = exec.agent?.session;
  if (!session) return false;
  try { return isDeepPtcSession(parentRuntime.ctx ?? {}, session); } catch { return session.header?.agentPreset === 'deeper-ptc'; }
}

export const cardId = (args, fallback) => typeof args.id === 'string' && args.id.trim() !== '' ? args.id.trim().slice(0, MAX_ID) : fallback;

/**
 * The chat node a new card joins. Display cards posted back to back in one turn, with no reply text
 * between them, share the previous card's node, so the grid can pair them even when the model posted
 * them from separate calls. Cards that wait keep their own node at their own place.
 */
export function cardGroup(state, card, fallback) {
  const display = (card.kind ?? CARD_KIND) === CARD_KIND && !card.actions?.length;
  const prev = state.versions.at(-1);
  if (!display || prev === undefined || prev.turn !== state.turn) return fallback;
  if (prev.kind !== CARD_KIND || prev.actions?.length || prev.phase === DISMISSED) return fallback;
  if (!Number.isSafeInteger(prev.posted) || (state.textSeq ?? -1) > prev.posted) return fallback;
  return prev.anchor ?? fallback;
}

// DSH Go shows the card, as it stands when the call's result is written, as a native tool card.
function noteCard(store, exec, session, version) {
  noteMobileView(exec, 'card:' + version.id, () => {
    const now = store.read(session).versions.find(row => row.id === version.id && row.rev === version.rev);
    return now && cardView(now, hostLanguage());
  });
}

/** The ledger, ready for this call: the conversation, its store, and whether the kind may be posted. */
function ready(exec, kind, runtime, { toParent = false } = {}) {
  const store = runtime.store;
  if (store === undefined) throw new Error('Cards are not ready yet; try again in a moment');
  if (kind === QUESTION_KIND && !holdsStep(exec)) throw new Error(QUESTION_ELSEWHERE(toParent));
  // The question kind has a fallback the other kinds do not: the host's timed question box for the
  // user, a message to the parent for a subagent whose question card would go there.
  if (!store.enabled(kind)) throw new Error(kind === QUESTION_KIND
    ? (toParent ? 'Question cards are turned off in settings; report to your parent with send_message instead' : 'Question cards are turned off in settings; ask with ask_user_question instead')
    : 'This card kind is turned off in settings');
  const session = exec.agent?.session;
  if (!session) throw new Error('No active conversation');
  if (userIsElsewhere(session) && !toParent) throw new Error(REPORT_TO_PARENT);
  return { store, session };
}

/**
 * Post one card of any kind and note it for DSH Go. Other domains (tasks, deep sleep, project) post
 * their cards through this too.
 * @returns the stored version and what the model should do next.
 */
export async function postCard(exec, id, body, { runtime = ledgerRuntime, extra = {} } = {}) {
  const kind = body.kind ?? CARD_KIND;
  const { store, session } = ready(exec, kind, runtime, { toParent: extra.to === 'parent' });
  const before = store.read(session);
  const group = cardGroup(before, body, exec.rootCallId);
  const { state, version } = await store.post(session, id ?? `${kind}-${before.seq + 1}`, body, { ...group ? { group } : {}, ...extra });
  noteCard(store, exec, session, version);
  const waits = isWaiting(version);
  return { state, version, waits, next: waits ? WAITS_NEXT : 'A display card: continue your work.' };
}

export const questionSchema = { type: 'array', description: 'One or more questions, with no upper limit.', items: { type: 'object', additionalProperties: false, required: ['prompt'], properties: {
  id: { type: 'string', description: 'Short id, e.g. plan.' },
  prompt: { type: 'string', description: 'The question.' },
  type: { type: 'string', enum: QUESTION_TYPES, description: 'single (default with options), multi, or text (default without options).' },
  options: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label'], properties: {
    value: { type: 'string' }, label: { type: 'string' }, hint: { type: 'string', description: 'Why or when to pick it.' },
    effect: { type: 'string', enum: ['pause'], description: 'pause: choosing it means "wait for me" — execution stays on hold until the user resumes it.' } } } },
  recommended: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'Option value to preselect; a list for multi.' },
  placeholder: { type: 'string', description: 'text questions: example answer.' },
  optional: { type: 'boolean', description: 'The user may leave it blank.' },
} } };

/**
 * A question card that prepares a draft for review (a project card proposal): the answer view tells
 * the model to turn the answers into the draft, which the user then approves on its own.
 */
export async function postClarification(exec, review, args, runtime = ledgerRuntime) {
  if (userIsElsewhere(exec.agent?.session)) throw new Error(REPORT_TO_PARENT);
  const parsed = readQuestionInput({ title: args.title || args.questions?.[0]?.prompt, subtitle: args.reason, questions: args.questions, review });
  if (parsed.issues !== undefined) throw new Error(parsed.issues.join('; '));
  const { version, next } = await postCard(exec, undefined, parsed.card, { runtime });
  return { id: version.id, status: 'Awaiting clarification. Use the user’s answer to prepare the draft for review.', next };
}

/**
 * Post a question card: the user answers it in the chat, or a subagent posts it for its parent.
 * @returns the stored version and what the model should do next.
 */
async function postQuestion(exec, args, runtime) {
  // A subagent the user is not talking to asks its parent (lib/interaction/parent-questions.mjs).
  const toParent = userIsElsewhere(exec.agent?.session);
  ready(exec, QUESTION_KIND, runtime, { toParent });
  const parsed = readQuestionInput(args);
  if (parsed.issues !== undefined) throw new Error(parsed.issues.join('; '));
  if (toParent) return askParent(exec, cardId(args, undefined), parsed.card, (call, id, body, options) => postCard(call, id, body, { runtime, ...options }));
  const { version, next } = await postCard(exec, cardId(args, undefined), parsed.card, { runtime });
  return { id: version.id, rev: version.rev, status: 'posted, waiting for the user', next };
}

/** The ui_card tool: display cards, question cards, and the parent's answer to a subagent's card. */
export function cardToolDefinition(runtime = ledgerRuntime) {
  return {
    name: CARD_TOOL,
    // Deeper PTC's own tool: its full schema stays in the run_code SDK instead of the compact catalog.
    resident: true,
    description: 'Post or update a card in the conversation. kind display (default): a header, up to 6 blocks (display: stats, rows, progress, bars, line, donut, steps, table, tags, text, callout, explorer for local tabs/slider and sortable tables; interactive: choice, field), a note and up to 4 buttons that run on the host and/or send the user\'s choice back to you; a card with buttons waits for the user like a question, a card without buttons does not wait. kind question: ask the user — title, subtitle and questions, each a single choice, a multiple choice or a short text answer with an optional recommended option; it always waits. answering + values: answer a question card one of your subagents sent you. Cards stay in the chat history; showing the same id again posts its new state. Load the deeper-ptc-cards skill for rules and sample layouts.',
    parameters: { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: CARD_TOOL_KINDS, description: 'display (default) shows a card; question asks the user and waits for the answer.' },
      action: { type: 'string', enum: ['show', 'remove'], description: 'show (default) posts a card (a new version for an existing id); remove closes a display card by id.' },
      id: { type: 'string', description: 'Stable id; reuse it to post the same card\'s new state.' },
      title: { type: 'string', description: 'Card title.' },
      subtitle: { type: 'string', description: 'One line under the title.' },
      icon: { type: 'string', enum: ICONS },
      size: { type: 'string', enum: CARD_SIZES, description: 'Width in the card grid: full (default), half or third. Pair related compact cards side by side.' },
      tone: { type: 'string', enum: TONES, description: 'Overall state of the card.' },
      blocks: { type: 'array', items: blockSchema(), description: 'Card body, top to bottom.' },
      lines: { type: 'array', description: 'Shorthand for a leading rows block.', items: { type: 'object', additionalProperties: false,
        properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } },
      note: { type: 'string', description: 'Footnote, up to 400 characters.' },
      actions: { type: 'array', description: 'Up to 4 buttons. Each needs run, reply or both.', items: {
        type: 'object', additionalProperties: false, required: ['label'], properties: {
          id: { type: 'string', description: 'Stable button id.' },
          label: { type: 'string', description: 'Verb label, e.g. 推迟 10 分钟.' },
          style: { type: 'string', enum: ['primary', 'default', 'danger'] },
          run: { type: 'object', additionalProperties: false, description: 'Runs on the host when pressed.', properties: {
            command: { type: 'string', description: 'Run through the conversation’s active Harness shell tool and permissions. The foreground wait is at most 30 s. {name} is replaced by that choice/field value.' },
            schedules: { type: 'array', items: { type: 'string' }, description: 'Scheduled task ids to delete.' },
          } },
          reply: { oneOf: [{ type: 'boolean' }, { type: 'string' }], description: 'Send the choice back to you as the user\'s message: true for a default summary, or a template with {name} placeholders.' },
          effect: { type: 'string', enum: ['pause'], description: 'Reply buttons only: pressing it means "wait for me" — execution stays on hold until the user resumes it.' },
          keep: { type: 'boolean', description: 'Deprecated and ignored: every button settles the card after one press. Post a new card when the action may be needed again.' },
        } } },
      stop: { type: 'object', additionalProperties: false, description: 'Legacy single button; prefer actions.',
        properties: { label: { type: 'string' }, command: { type: 'string' }, schedules: { type: 'array', items: { type: 'string' } } } },
      questions: { ...questionSchema, description: 'kind question: the questions to ask. Each is a single choice, a multiple choice or a short text answer.' },
      answering: { type: 'object', additionalProperties: false, required: ['agent'], description: 'Answer a question card one of your subagents sent you; its next step waits for this answer.', properties: {
        agent: { type: 'string', description: 'The subagent\'s name or id.' },
        card: { type: 'string', description: 'The card id from the notice; may be left out when the subagent has one open question card.' },
        note: { type: 'string', description: 'Optional context for the subagent.' },
      } },
      values: { type: 'object', description: 'With answering: answers keyed by question id — an option value (single), a list of values (multi), text (text), or {custom:"..."} for an answer outside the options.' },
    } },
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      // A questions array without the question kind would fall through to the display branch, whose error
      // ("a card needs a subtitle, blocks or a note") hides the real mistake.
      if (args.questions !== undefined && args.kind !== QUESTION_KIND) {
        throw new Error('questions belong to a question card: add kind: "question" (ui_card({ kind: "question", title, questions }))');
      }
      // The parent's side of a subagent's card is the same tool; it never posts a card of its own.
      if (args.answering !== undefined) {
        if (!holdsStep(exec)) throw new Error(ANSWER_ELSEWHERE);
        return answerParentQuestion(exec, args, runtime);
      }
      if (args.kind !== undefined && !CARD_TOOL_KINDS.includes(args.kind)) throw new Error('kind: use display or question');
      if (args.kind === QUESTION_KIND) return postQuestion(exec, args, runtime);
      const { store, session } = ready(exec, CARD_KIND, runtime);
      if (args.action === 'remove') {
        const version = latestOf(store.read(session), typeof args.id === 'string' ? args.id : '');
        if (version === undefined) throw new Error('Unknown card id');
        // A card that waits for the user is theirs to settle: the model may replace it, not close it.
        if (isWaiting(version)) throw new Error('This card waits for the user; only the user can close it. Post a new version with the same id to change it.');
        await store.append(session, records.dismiss(version));
        return { removed: version.id, cards: ledgerDigestWithClosed(store.read(session)) };
      }
      const parsed = readCardInput(args);
      if (parsed.issues !== undefined) throw new Error(parsed.issues.join('; '));
      const { state, version, next } = await postCard(exec, cardId(args, undefined), parsed.card, { runtime });
      return { id: version.id, rev: version.rev, turn: version.turn, phase: version.phase, shown: 'the user sees this card now', next, cards: ledgerDigestWithClosed(state) };
    },
  };
}
