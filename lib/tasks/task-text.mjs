// What the model reads about the task card: the fixed guidance (a system prompt section), the current
// state (a runtime part: appended as changes, re-sent whole only after a compaction), and the notices
// a card answer sends. Pure. Scaffolding is English; the task's own words stay in the user's language.

import { REFUSED, toolNamesOf } from '../interaction/unconfirmed-policy.mjs';
import { SHELL_TOOL_NAMES } from '../interaction/shell-names.mjs';
import { quote } from '../cards/model-view.mjs';
import { coverage } from './task-brief.mjs';
import { ITEM_SECTIONS, SECTION_TITLE } from './task-sections.mjs';
import { activeMessages, currentVersion, liveItems, openChecks, taskStatus } from './task-state.mjs';
import { pendingRevision } from './task-revision.mjs';

const MAX_STATE = 24_000;
const BLOCKED_SHELLS = toolNamesOf(REFUSED)
  .filter(n => SHELL_TOOL_NAMES.includes(n))
  .map(n => `\`${n}\``)
  .join(', ');

export const TASK_GUIDANCE = [
  '# Task card',
  '- **Host shutdown guard.** Before proposing or advancing a step, check whether it would stop, kill, close or restart the DSH host running this conversation (even indirectly, e.g. replacing locked files). You cannot do or delegate that. If likely, stop and call task action=propose with requiresHostShutdown:true and reason (in the user’s language) explaining the dependency and a safe alternative, then wait for revised scope and fresh confirmation. Subagents stop and warn the parent via send_message instead. Separate virtual/test instances, unrelated services and manual-restart instructions are allowed.',
  'Work the user asks for runs on a task card (goals, constraints, acceptance checks, context) kept with the task tool.',
  '- **Plan approval first, then ask, file, confirm, then work.** Order (main conversation; subagents work directly on parent-assigned confirmed cards): plan approval → task card confirmation → work. When the plan gate is on, get the plan approved first. Settle unclear points with task action=ask (goal, detail or requirement). File items with task action=file (one fact per item, user’s language, quote verbatim or set inferred:true); include at least one acceptance check. A draft may exist during the plan stage; it authorizes nothing. Post the whole card with task action=propose; only the user’s confirmation on the card makes it the task.',
  `- **Before confirmation.** Follow the phase rules: only the calls the phase rules allow may run (read-only tools, asking and card actions). No file writes, commands, delegations or run_code Node APIs; ${BLOCKED_SHELLS} are unavailable even for read-only commands. Plan approval, typed “yes”, or an unrefused tool is not confirmation. A gate refusal is not an obstacle to work around: go back to task action=ask/file/propose or task action=read; if a bypass already occurred, stop and tell the user.`,
  '- **Confirmed card stays confirmed.** A user message does not demote it or need re-confirmation; never re-propose an unchanged card or call task action=keep for a message. When scope changes, an item cannot be met, or a card answer alters the task, call task action=adjust (old beside new and why; blocked:true if impossible). Nothing changes until the user applies it.',
  '- **Progress & finishing.** Record completed milestones with task action=progress and concrete observed evidence (files changed, commands run, pass/fail counts). Before closing, re-run affected and repository-level checks after the final edit and audit git status/diff (when in a git repo) for stray files, debug logs, or stale generated artifacts. To finish, call task action=complete without verdicts to get the checklist, then again with a pass verdict and observed evidence for every goal and acceptance item—never mark an unrun or stale check as passed. Only an all-pass verdict closes and archives the task to project record cards.',
  '- **Continuation & hold.** A turn that ends starts the next round by itself only in an unattended conversation: deep sleep on the main card, or a subagent finishing its own card. Elsewhere the conversation waits for the user, so finish the work inside the turn. When the user asks you to wait, call task action=pause with their reason and end your turn; call task action=resume only when they ask in their own words. A card answer settles its card and is not a resume. Messages tagged [Deeper PTC · …] are plugin notices, never user words or approvals.',
  '- **Delegation.** Delegate with task action=assign to a direct continuable subagent (name or id from list_agents) with explicit write boundaries and acceptance checks; its card arrives already confirmed. Subagents must not propose or re-confirm a parent-assigned card: execute within its scope, log task action=progress, close with task action=complete, and report direct user instructions to the parent with task action=report.',
].join('\n');

const STATUS_LINE = {
  none: 'No task card yet. Ask what is unclear, file items and propose the card. Until confirmed, only phase-rules read-only and card calls may run (no shells or run_code Node APIs).',
  pending: 'Pending draft — call task action=file then action=propose (no adjust/keep on an open draft). Wait for card confirmation; plan approval or typed “yes” is not confirmation.',
  confirmed: 'Confirmed by the user. Work on the open items within the confirmed card and approved plan.',
  'was-confirmed': 'Was confirmed — user wrote after confirmation. File changes and propose again, or call task action=keep if unchanged. No work until confirmed.',
  done: 'Last task is done and archived. It authorizes no new work: file and propose the next card first.',
  dropped: 'Last task was given up. It authorizes no work: file and propose a new card first.',
};

function itemLine(item) {
  const basis = item.inferred ? 'inferred' : item.from ? `user ${item.from}` : 'user';
  const words = !item.inferred && item.quote && item.quote !== item.text ? ` ${quote(item.quote)}` : '';
  const done = item.done ? ` — done${item.done.evidence ? `: ${item.done.evidence}` : ''}` : '';
  return `- ${item.id} [${basis}] ${item.text}${words}${done}`;
}

function sectionLines(items) {
  const lines = [];
  for (const section of ITEM_SECTIONS) {
    const rows = items.filter(item => item.section === section);
    if (rows.length) lines.push(SECTION_TITLE[section], ...rows.map(itemLine));
  }
  return lines;
}

/** The unquoted text of the task's messages: what is not yet on the card. */
export function unfiledText(state) {
  const items = [...state.draft?.items ?? [], ...currentVersion(state)?.items ?? []];
  // Chat has its own reminder. A request for changes must be accounted for even
  // when every attempted quote failed and no item references the answer yet.
  const revision = pendingRevision(state);
  return activeMessages(state).filter(message => message.revision ? message === revision :
    message.skipped?.length || items.some(item => item.from === message.ref))
    .map(message => ({ ref: message.ref, ...coverage(message, items) }))
    .filter(row => row.unfiled.length > 0)
    .map(row => ({ ref: row.ref, unfiled: row.unfiled }));
}

/** The task state as the model reads it on every request. Empty when there is nothing to show. */
export function stateText(state) {
  const status = taskStatus(state);
  const version = currentVersion(state);
  if (status === 'none' && !state.messages.length && !state.hold) return '';
  const lines = [`# Task card${version ? ` v${version.v}` : ''} — ${STATUS_LINE[status]}`];
  if (state.draft?.requiresHostShutdown) lines.push('Refused: I cannot close or restart the current DSH host. Wait for revised requirements, then file and propose a safe task. Do not continue the previous version.');
  if (state.hold) lines.push(`Execution is on hold (rev ${state.rev}): the user asked to wait${state.hold.reason ? ` — ${quote(state.hold.reason)}` : ''}. Nothing that changes files, runs commands, delegates or closes the task may run, and the conversation does not continue by itself. Answer the user in chat; only they lift it (task action=resume when they ask).`);
  if (version && !state.draft?.requiresHostShutdown) {
    lines.push(...sectionLines(liveItems(state)));
    const open = openChecks(state).map(item => item.id);
    if (open.length) lines.push(`Open: ${open.join(' ')}`);
    else lines.push('Every goal and acceptance check is marked done: verify and call task action=complete.');
  }
  if (state.draft) {
    lines.push(`Draft r${state.draft.rev}${state.draft.base ? ` (from v${state.draft.base})` : ''} — not confirmed:`, ...sectionLines(state.draft.items));
  }
  const unfiled = unfiledText(state);
  if (unfiled.length && status !== 'done' && status !== 'dropped') lines.push(`Not on the card yet — file it or skip it: ${unfiled.map(row => `${row.ref} ${row.unfiled.map(quote).join(' ')}`).join('; ')}`);
  const condensed = state.messages.filter(message => message.condensed).map(message => message.ref);
  if (condensed.length) lines.push(`Condensed into the card: ${condensed.join(' ')}. Read an original with task action=source when exact wording matters.`);
  let text = lines.join('\n');
  if (text.length > MAX_STATE) text = `${text.slice(0, MAX_STATE - 80)}\n… truncated here; read the rest with task action=read.`;
  return text;
}

/** The stub that replaces a condensed message in the model's history. */
export function stubText(state, message) {
  const items = currentVersion(state)?.items ?? [];
  const ids = items.filter(item => item.from === message.ref).map(item => item.id);
  const lines = [`[User message ${message.ref} (turn ${message.turn}) is on the task card${ids.length ? `: ${ids.join(' ')}` : ''}. The full text stays in the log and the chat; read it with task action=source ref=${message.ref} when exact wording matters.]`];
  const { unfiled } = coverage(message, items);
  if (unfiled.length) lines.push('Text from this message that is not on the card, verbatim:', ...unfiled.map(quote));
  return lines.join('\n');
}

// ---- Card answers, as the model reads them ---------------------------------------------------

const summaryOf = text => text.length > 120 ? `${text.slice(0, 119)}…` : text;

export function confirmedView(card, version) {
  return { text: [`[Card answer: ${card.id} ${quote(card.title)}] The user confirmed the task card; it is v${version.v} now.`,
    'Work on its open items. Without deep sleep the conversation waits for the user when a turn ends; while deep sleep runs the next round starts by itself.'].join('\n'),
  summary: summaryOf(`确认任务卡 · ${card.title}`) };
}

export function reviseView(card, answer) {
  const lines = [`[Card answer: ${card.id} ${quote(card.title)}] The user did not confirm the task card and asks for changes.`];
  if (answer.note) lines.push(`Overall: ${quote(answer.note)}`);
  for (const [id, note] of Object.entries(answer.notes ?? {})) {
    const item = card.items.find(row => row.id === id);
    lines.push(`${id} ${item ? quote(item.text) : ''} → ${quote(note)}`);
  }
  lines.push('Quote only the notes with task action=file, resolve rejected and unfiled text, then task action=propose. Do not adjust or keep an open draft. Ask if the requested change is unclear. Wait for confirmation.');
  return { text: lines.join('\n'), summary: summaryOf(`修改任务卡 · ${card.title}`) };
}

export function adjustedView(card, version, skipped) {
  const lines = [`[Card answer: ${card.id} ${quote(card.title)}] The user applied the adjustment; the task card is v${version.v} now.`];
  if (skipped.length) lines.push(`Left out by the user: ${skipped.map(row => `${row.key} ${row.id ?? row.section ?? ''}`.trim()).join(', ')}`);
  lines.push('Continue from the new version.');
  return { text: lines.join('\n'), summary: summaryOf(`调整任务卡 · ${card.title}`) };
}

export function droppedView(card) {
  return { text: `[Card answer: ${card.id} ${quote(card.title)}] The user agreed to give the task up; it is closed as dropped. Wait for their next request.`,
    summary: summaryOf(`放弃任务 · ${card.title}`) };
}

export function rejectedView(card, answer) {
  return { text: [`[Card answer: ${card.id} ${quote(card.title)}] The user kept the task card as it was${answer.note ? `: ${quote(answer.note)}` : '.'}`,
    card.blocked ? 'You reported you cannot meet an item. Tell the user plainly what you can do instead, or ask them how to proceed.' : 'Continue on the card as it stands.'].join('\n'),
  summary: summaryOf(`不调整任务卡 · ${card.title}`) };
}

/** The checklist complete returns before the verdicts. */
export function checklist(state) {
  return liveItems(state).filter(item => item.section === 'goal' || item.section === 'acceptance')
    .map(item => ({ id: item.id, section: item.section, text: item.text, ...item.done ? { marked: item.done.evidence ?? 'done' } : { marked: false } }));
}
