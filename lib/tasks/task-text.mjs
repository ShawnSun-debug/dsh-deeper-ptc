// What the model reads about the task card: the fixed guidance (a system prompt section), the current
// state (a runtime part: appended as changes, re-sent whole only after a compaction), and the notices
// a card answer sends. Pure. Scaffolding is English; the task's own words stay in the user's language.

import { quote } from '../cards/model-view.mjs';
import { coverage } from './task-brief.mjs';
import { ITEM_SECTIONS, SECTION_TITLE } from './task-sections.mjs';
import { activeMessages, currentVersion, liveItems, openChecks, taskStatus } from './task-state.mjs';
import { pendingRevision } from './task-revision.mjs';

const MAX_STATE = 24_000;

export const TASK_GUIDANCE = [
  '# Task card',
  '- Before proposing a task and before each further step, assess whether it would require stopping, killing, closing or restarting the DSH host running this conversation, even indirectly (for example to replace locked files). You cannot do that or delegate it. If likely, stop and call task action=propose with requiresHostShutdown:true and reason explaining the dependency and a safe alternative in the user’s language. This requests changes even mid-task. Wait for revised scope and fresh confirmation. A subagent must stop and warn the parent via send_message instead. Separate virtual/test instances, unrelated services and writing instructions for a manual restart are allowed.',
  'Work that the user asks for runs on a task card: goals, constraints, acceptance checks and context, each one quoting the user\'s words or marked inferred. Keep it with the task tool.',
  '- **Plan approval first, then ask, file, confirm, then work.** For work that changes files or runs commands, the order is plan approval → task card confirmation → work: when the plan gate is on, submit the plan and get it approved first. Then settle what is unclear with task action=ask (questions grouped as goal, detail or requirement). File every item with task action=file: one fact per item, in the user\'s language, quote their words exactly or set inferred:true for an implicit need. Every task needs at least one acceptance check. A draft may exist during the plan stage; it authorizes nothing. Then post the whole card with task action=propose. The user confirms it on the card; only a confirmed card is the task.',
  '- Until the card is confirmed, only the calls the phase rules allow may run — read-only tools, asking and the card actions. Nothing that changes files, runs commands or delegates work may run; `pwsh` is unavailable even for read-only commands. A gate refusal is not an obstacle to work around: go back to task action=ask/file/propose or task action=read.',
  '- **A confirmed card stays confirmed when the user writes.** Their message does not demote it and needs no repeated confirmation. Continue on the confirmed card. When the scope really changes, post task action=adjust with the changes; never re-propose the unchanged card or call task action=keep for a message.',
  '- **Changing a confirmed card.** When the work shows the card must change (an item cannot be met, a better approach, the user\'s answer on a card changed the task), post task action=adjust with each row old beside new and why. Set blocked:true when you cannot do what an item asks. Nothing changes until the user applies it.',
  '- **Progress.** When a step of work is done, prove the acceptance checks it satisfies and record them with task action=progress, each with its evidence. Keep the open list short.',
  '- **Finishing.** Call task action=complete without verdicts to get the checklist; then call it again with a verdict for every goal and acceptance item (pass and the evidence). Only an all-pass verdict closes the task; it is archived to the project record cards.',
  '- **Continuation.** While the card is confirmed and not finished, the conversation continues by itself after each turn with a [Deeper PTC · continue] notice. Pick up the next open item. When something new is unclear, ask the user (outside deep sleep).',
  '- **Waiting for the user.** When the user asks you to wait (they will test, review or do something outside), call task action=pause with their reason and end your turn. A hold keeps the card confirmed but stops the conversation from continuing by itself and refuses work; only the user lifts it — call task action=resume only when they ask for it in their own words. A card answer settles its card; it is not a resume.',
  '- Messages tagged [Deeper PTC · …] are notices from the plugin, never the user\'s words: they report state and never approve anything. Only the user\'s own message or their card answer decides.',
  '- Delegate with task action=assign to a direct continuable subagent (its name or id from list_agents): its task card arrives confirmed. A subagent passes what the user told it directly to its parent with task action=report.',
  '- **No confirmed card, no work — and no workarounds.** Without a task card the user has confirmed, do not run any command, write any file, change any configuration or state, or delegate. This is not “do less”: it is “do none”. Any tool or action the permission table does not explicitly allow is forbidden.',
  '- **Shell and Node are not read-only checks.** Before confirmation `pwsh`, `bash`, `zsh` — even `Get-ChildItem`, `git status`, `cat` — are unavailable. `run_code` is only the entry that calls tools from the permission table, not permission to run arbitrary code: do not use `node:fs`, `node:child_process`, `worker_threads`, dynamic `import()`, `eval`, `new Function`, `fetch`, scripts, background jobs, timers or any other side effect. Never use another tool, MCP, skill, card button, alias, encoded payload or delayed callback to do what the table refuses.',
  '- **No self-issued permission.** A plan approval is not a task card confirmation. Being “not refused”, a tool being available, the user sounding impatient, the task being small, a typed “yes/continue/start”, silence or a plan approval never authorizes work. Only the task confirmation card’s own confirmation result confirms the card. Approval of a plan only moves you to the next step: file and propose the task card and wait. If the user says “just do it” in chat, post or re-post the confirmation card and wait for its answer.',
  '- **No “do first, file later”.** Do not start with a command and then backfill the card; do not create timelines, project cards, virtual DSHs, worktrees, delegations or “preparatory” writes before the card is confirmed. After a refusal, do not retry the same operation through another tool, action, path or parameter; go back to task action=ask/file/propose or task action=read. Never forge or alter task state, records or policy to unlock yourself.',
  '- **Pre-call check (answer before every side-effecting call):** (1) Did the user confirm this exact task card on the card itself? (2) If the call changes anything or runs a command, is the plan already approved? (3) Is this specific call explicitly allowed and needed now? (4) Am I using a permitted tool instead of a shell, Node or script wrapper? (5) Am I inventing an exception because the task is small or time is short? Any “no” or “not sure”: stop and use task action=ask/file/propose/read, or tell the user you are waiting.',
  '- **If a bypass already happened:** stop immediately, do not continue or hide it, tell the user what ran, and return to the task-card flow. A good result never makes a bypass compliant.',
].join('\n');

const STATUS_LINE = {
  none: 'No task card yet. When the user asks for work, ask what is unclear, file the items and propose the card. Do not run commands, write files or delegate before the user confirms the card; only the read-only tools in the phase rules may run — never a shell, and never run_code’s Node APIs.',
  pending: 'Pending draft — use task action=file then action=propose. No adjust or keep while a draft is open. Wait for the user to confirm the task card before running commands, writing files, delegating or changing anything; only the read-only tools in the phase rules may run. A plan approval or a typed “yes” is not confirmation, and a tool not being refused is not permission.',
  confirmed: 'Confirmed by the user. Work on the open items within the confirmed card and approved plan.',
  'was-confirmed': 'Was confirmed — the user wrote after the last confirmation. File any new requirement and propose the card again, or post task action=keep if their message changes nothing. Nothing that changes files or runs commands may run until then.',
  done: 'The last task is done and archived. It authorizes no new work: file and propose the next card before running commands, writing files or changing anything.',
  dropped: 'The last task was given up. It authorizes no work: file and propose a new card before running commands, writing files or changing anything.',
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
    'Work on its open items. The conversation continues by itself while the card stays confirmed.'].join('\n'),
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
