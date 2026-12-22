// Task tool actions: each action reads and updates the task card through the task runtime.
import { postCard } from '../cards/card-tools.mjs';
import { waitingCards } from '../interaction/ledger.mjs';
import { isSubagentSession } from '../interaction/subagent-interaction.mjs';
import { interventionRuntime } from '../interaction/intervention.mjs';
import { SLEEP_CONFIRM } from '../sleep/sleep-body.mjs';
import { messageContent } from './brief-text.mjs';
import { MAX_MESSAGE, MAX_TEXT, REF, clip, openCoverage } from './task-brief.mjs';
import { ITEM_SECTIONS, TASK_ADJUST, TASK_ASK, TASK_CONFIRM, readAdjustInput, readAskInput, readConfirmInput } from './task-bodies.mjs';
import { currentVersion, liveItems, records, taskStatus, titleOf } from './task-state.mjs';
import { blankCounters, countersOf, nextItemId } from './task-sections.mjs';
import { revisionText } from './task-revision.mjs';
import { draftBase, fileDraft } from './task-draft.mjs';
import { checklist, unfiledText } from './task-text.mjs';
import { recordCompleted } from './task-archive.mjs';

const MAX_EVIDENCE = 400;
const TASK_CARDS = new Set([TASK_ASK, TASK_CONFIRM, TASK_ADJUST, SLEEP_CONFIRM]);

const ready = (runtime, exec) => {
  const api = runtime.api;
  if (api === undefined) throw new Error('The task card is not ready yet; try again in a moment');
  if (!api.enabled()) throw new Error('The task system is turned off in settings');
  const session = exec.agent?.session;
  if (!session) throw new Error('No active conversation');
  return { api, session };
};

/** A task or deep-sleep confirmation card that still waits for the user, if any. */
function waitingTaskCard(session) {
  return waitingCards(session).find(version => TASK_CARDS.has(version.kind));
}

function noCardWaiting(session) {
  const card = waitingTaskCard(session);
  if (card) throw new Error(`The task card «${card.title}» (${card.id}) waits for the user. Finish this program; the next step starts with their answer.`);
}

async function stored(api, session, record, check) {
  await api.append(session, record);
  const state = api.read(session);
  if (!check(state)) throw new Error('The task card could not be stored: the conversation state did not advance. Tell the user in text what you meant to record; do not repeat the call.');
  return state;
}

// ---- Actions ---------------------------------------------------------------------------------

async function ask(api, exec, session, args) {
  noCardWaiting(session);
  const parsed = readAskInput({ title: args.title, subtitle: args.subtitle, questions: args.questions });
  if (parsed.issues) throw new Error(parsed.issues.join('; '));
  const { version, next } = await postCard(exec, undefined, parsed.card);
  return { card: version.id, status: 'posted, waiting for the user', next: next + ' File their answers with task action=file (quote the chosen option or their text).' };
}

async function file(api, session, state, args) {
  noCardWaiting(session);
  const result = fileDraft(state, args);
  let after = state;
  if (result.changed) {
    const before = state.rev;
    after = await stored(api, session, records.draft(result.draft, result.messages), now => now.rev > before && now.draft !== null);
  }
  const missingGoal = !after.draft.items.some(item => item.section === 'goal');
  const missingAcceptance = !after.draft.items.some(item => item.section === 'acceptance');
  const unfiled = unfiledText(after);
  const incomplete = missingGoal || missingAcceptance || unfiled.length || result.rejected.length;
  return { draft: after.draft.rev, changes: result.text || 'none', items: after.draft.items.length,
    ...result.rejected.length ? { rejected: result.rejected } : {},
    ...missingGoal ? { missingGoal: 'Add at least one goal.' } : {},
    ...missingAcceptance ? { missingAcceptance: 'Add the check the result must pass (quote the user or mark it inferred).' } : {},
    ...unfiled.length ? { unfiled } : {},
    next: incomplete
      ? 'Use task action=file to correct rejected items and fill gaps. Get exact quotes with action=source using refs from action=read. Skip only text with no remaining task content. Ask if unclear.'
      : 'Post this draft with task action=propose. Wait for user confirmation.' };
}

// Also works mid-task. Persist the pending draft before posting so that a dismissal,
// interruption or restart cannot silently resume an already confirmed assignment.
async function requestHostRevision(api, exec, session, state, args) {
  noCardWaiting(session);
  const filing = args.action === 'file' ? fileDraft(state, args) : undefined;
  if (filing?.changed || !state.draft?.requiresHostShutdown) {
    const draft = { ...filing?.draft ?? draftBase(state), requiresHostShutdown: true };
    state = await stored(api, session, records.draft(draft, filing?.messages ?? state.messages), now => now.draft?.requiresHostShutdown);
  }
  const draft = state.draft;
  const parsed = readConfirmInput({ title: clip(args.title, 120) || titleOf(draft.items) || 'DSH',
    mode: draft.base ? 'reconfirm' : 'new', draft: draft.rev, items: draft.items,
    requiresHostShutdown: true, note: args.reason || args.note });
  if (parsed.issues) throw new Error(parsed.issues.join('; '));
  const { version } = await postCard(exec, undefined, parsed.card);
  return { card: version.id, draft: draft.rev, status: 'refused: current DSH host shutdown',
    ...filing?.rejected.length ? { rejected: filing.rejected } : {},
    next: 'Stop. I cannot close or restart this DSH host. Wait for changes, file the revised scope and ask for fresh confirmation.' };
}

async function propose(api, exec, session, state, args) {
  noCardWaiting(session);
  const draft = state.draft;
  if (!draft || !draft.items.length) throw new Error('There is no draft. File the items with task action=file first.');
  if (!draft.items.some(item => item.section === 'goal')) throw new Error('The draft needs at least one goal.');
  if (!draft.items.some(item => item.section === 'acceptance')) throw new Error('The draft needs at least one acceptance check: how the user will know the work is done.');
  const unfiled = unfiledText(state);
  if (unfiled.length) throw new Error(`File or skip the remaining text first: ${unfiled.map(row => `${row.ref} ${row.unfiled.join(' / ')}`).join('; ')}`);
  const parsed = readConfirmInput({ title: clip(args.title, 120) || titleOf(draft.items), mode: draft.base ? 'reconfirm' : 'new', draft: draft.rev,
    items: draft.items, note: args.note });
  if (parsed.issues) throw new Error(parsed.issues.join('; '));
  const { version, next } = await postCard(exec, undefined, parsed.card);
  return { card: version.id, draft: draft.rev, status: 'posted, waiting for the user to confirm', next };
}

async function keep(api, exec, session, state, args) {
  noCardWaiting(session);
  const version = currentVersion(state);
  if (taskStatus(state) !== 'was-confirmed' || !version) throw new Error('keep is only for a legacy was-confirmed card. A user message no longer demotes a confirmed card; use the card as it is, or task action=adjust to change its scope.');
  const parsed = readConfirmInput({ title: clip(args.title, 120) || titleOf(version.items), mode: 'keep', draft: version.v, items: version.items, note: args.note });
  if (parsed.issues) throw new Error(parsed.issues.join('; '));
  const { version: card, next } = await postCard(exec, undefined, parsed.card);
  return { card: card.id, status: 'posted, waiting for the user', next };
}

async function adjust(api, exec, session, state, args) {
  noCardWaiting(session);
  if (state.draft) throw new Error('A draft is open: finish it with task action=file then task action=propose instead of adjusting.');
  const version = currentVersion(state);
  if (!version) throw new Error('There is no confirmed task card to adjust. File and propose a draft instead.');
  const rows = (Array.isArray(args.rows) ? args.rows : []).map((row, index) => {
    if (row?.op === 'drop' || row?.op === 'add') return { op: row.op, section: row.section, after: row.op === 'drop' ? undefined : row.text, because: row.because };
    const item = version.items.find(entry => entry.id === row?.id);
    if (item === undefined) throw new Error(`rows.${index}: unknown item ${row?.id}`);
    return { op: row.op, id: item.id, before: item.text, ...row.op === 'edit' ? { after: row.text } : {}, because: row.because };
  });
  const parsed = readAdjustInput({ title: clip(args.title, 120) || titleOf(version.items), base: version.v, reason: args.reason, blocked: args.blocked === true, rows });
  if (parsed.issues) throw new Error(parsed.issues.join('; '));
  const { version: card, next } = await postCard(exec, undefined, parsed.card);
  return { card: card.id, base: version.v, status: 'posted, waiting for the user', next: next + ' The task card stays as it is until they apply it.' };
}

async function progress(api, session, state, args) {
  const version = currentVersion(state);
  if (!version) throw new Error('There is no confirmed task card.');
  const done = (Array.isArray(args.done) ? args.done : []).map((row, index) => {
    const id = typeof row === 'string' ? row : row?.id;
    if (!version.items.some(item => item.id === id)) throw new Error(`done.${index}: unknown item ${id}`);
    const evidence = clip(typeof row === 'string' ? '' : row?.evidence, MAX_EVIDENCE);
    if (!evidence) throw new Error(`done.${index}: give evidence for ${id} before marking it done.`);
    return { id, ...evidence ? { evidence } : {} };
  });
  if (!done.length) throw new Error('done: the items finished, each with its evidence');
  const before = state.rev;
  const after = await stored(api, session, records.progress(done), now => now.rev > before);
  const open = liveItems(after).filter(item => (item.section === 'goal' || item.section === 'acceptance') && !item.done).map(item => item.id);
  return { marked: done.map(row => row.id), open, ...open.length ? {} : { next: 'Every check is marked. Verify the whole result, then call task action=complete for the checklist.' } };
}

async function complete(api, exec, session, state, args) {
  const version = currentVersion(state);
  if (!version) throw new Error('There is no confirmed task card to complete.');
  const list = checklist(state);
  if (!Array.isArray(args.verdicts)) {
    return { checklist: list, next: 'Check every item against the actual result, then call task action=complete with verdicts: one { id, pass, evidence } per item.' };
  }
  const verdicts = new Map(args.verdicts.filter(row => typeof row?.id === 'string').map(row => [row.id, row]));
  const missing = list.filter(item => !verdicts.has(item.id)).map(item => item.id);
  if (missing.length) throw new Error(`Give a verdict for every goal and acceptance item; missing ${missing.join(' ')}.`);
  const failed = list.filter(item => verdicts.get(item.id).pass !== true).map(item => item.id);
  if (failed.length) {
    throw new Error(`Not complete: ${failed.join(' ')} did not pass. Finish them, or post task action=adjust (blocked:true) to tell the user what cannot be met.`);
  }
  const done = list.map(item => ({ id: item.id, evidence: clip(verdicts.get(item.id).evidence, MAX_EVIDENCE) || state.progress[item.id]?.evidence }));
  const unsupported = done.filter(row => !row.evidence);
  if (unsupported.length) throw new Error('Give evidence for ' + unsupported.map(row => row.id).join(' ') + ' before closing the task.');
  await api.append(session, records.progress(done));
  const title = clip(args.title, 60) || titleOf(version.items);
  const summary = clip(args.summary, 200);
  const record = isSubagentSession(session) ? undefined : await recordCompleted(api, exec.agent, { title, summary, status: 'done' });
  const before = state.rev;
  await stored(api, session, records.close({ status: 'done', title, ...summary ? { summary } : {}, v: version.v, at: new Date().toISOString(), ...record ? { record } : {} }),
    now => now.rev > before && taskStatus(now) === 'done');
  return { closed: version.v, status: 'done', title, archived: record ?? 'in this conversation', next: 'The task is closed. Report the result to the user.' };
}

// The user asked the model to wait (#93): a lasting hold. A card answer or a new chat message never
// lifts it; only the user's resume does, through task action=resume or the panel.
async function pause(api, session, state, args) {
  if (!state.hold) {
    const reason = typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim() : 'the user asked to wait';
    await api.append(session, records.hold({ source: 'model', reason }));
  }
  const after = api.read(session);
  if (!after.hold) throw new Error('The pause could not be recorded; tell the user to pause from the panel.');
  return { paused: true, rev: after.rev, next: 'Execution is on hold. Acknowledge in one line and end your turn. Only the user lifts it.' };
}

async function resume(api, session, state, runtime) {
  if (!state.hold && !state.paused) throw new Error('Nothing is paused.');
  await api.append(session, records.release({ rev: state.rev, via: 'model' }));
  const after = api.read(session);
  if (after.hold || after.paused) throw new Error('The resume could not be recorded; the user can resume from the panel.');
  // The user is continuing this conversation themselves: one round, through the same checks as any
  // other continuation. It starts nothing while this turn still runs; turn/end covers that case for
  // an unattended conversation.
  try { await runtime.kick?.(session, 'The user lifted the pause.'); } catch { /* turn/end continues an unattended card */ }
  const status = taskStatus(after);
  return { paused: false, rev: after.rev, ...status === 'confirmed' ? {} : { note: `The card reads ${status}: work goes on only after the user confirms it.` },
    next: 'Execution continues. Pick up the task card.' };
}

function read(state, session, runtime) {
  const version = currentVersion(state);
  return { status: taskStatus(state), ...version ? { version: version.v, items: liveItems(state) } : {},
    ...state.draft ? { draft: { rev: state.draft.rev, items: state.draft.items,
      ...state.draft.requiresHostShutdown ? { requiresHostShutdown: true } : {} } } : {}, unfiled: unfiledText(state),
    messages: state.messages.map(message => ({ ref: message.ref, turn: message.turn, ...message.card ? { card: true } : {}, ...message.condensed ? { condensed: true } : {} })),
    rounds: state.rounds, ...state.tasks.length ? { closed: state.tasks.slice(-5).map(({ title, status, at }) => ({ title, status, at })) } : {},
    ...legacyOf(session, runtime) };
}

// A conversation from before 2.8.2 may hold a task brief: shown read-only, never in force.
function legacyOf(session, runtime) {
  try {
    const brief = runtime?.api?.legacy?.(session);
    const items = brief?.items?.filter(item => item.status !== 'dropped');
    return items?.length ? { legacyBrief: { note: 'A task brief from an earlier release, read-only. File what still applies on the task card.', items: items.map(({ id, section, text, status }) => ({ id, section, text, status })),
      coverage: openCoverage(brief) } } : {};
  } catch { return {}; }
}

function source(state, session, args) {
  if (typeof args.ref !== 'string' || !REF.test(args.ref)) throw new Error('source needs ref, e.g. m42');
  const message = state.messages.find(row => row.ref === args.ref);
  let text = message?.text;
  try {
    const original = session.eventAt(Number(args.ref.slice(1)))?.data;
    if (original !== undefined) text = revisionText(original) ?? (messageContent(original) || text);
  } catch { /* the folded copy */ }
  if (!text) throw new Error(`Unknown message ${args.ref}. Use task action=read for available message refs.`);
  const offset = Number.isSafeInteger(args.offset) && args.offset > 0 ? args.offset : 0;
  const page = text.slice(offset, offset + MAX_MESSAGE);
  const next = offset + page.length < text.length ? offset + page.length : undefined;
  return { ref: args.ref, text: page, offset, total: text.length,
    ...next === undefined ? {} : { nextOffset: next, next: `Read the rest with task action=source ref=${args.ref} offset=${next}.` } };
}

async function assign(api, exec, args) {
  const target = typeof args.child === 'string' ? args.child.trim() : '';
  const title = clip(args.title, 120);
  if (!title || !Array.isArray(args.items) || !args.items.length || args.items.length > 40) throw new Error('assign needs a title and 1–40 items.');
  const counters = blankCounters();
  let goals = 0;
  const lines = args.items.map(item => {
    const text = clip(item?.text, MAX_TEXT);
    if (!text || !ITEM_SECTIONS.includes(item?.section)) throw new Error('Each item needs text and a goal, constraint, acceptance or context section.');
    if (item.section === 'goal') goals += 1;
    return `- ${nextItemId(item.section, counters)} ${item.section}: ${text}`;
  });
  if (!goals) throw new Error('Give the child at least one goal.');
  const text = ['[Deeper PTC task assignment]', title, ...lines, 'This task card is confirmed: work on it, record progress with task action=progress and close it with task action=complete.'].join('\n');
  // Without a child: the card as the start of a new subagent's prompt, confirmed when it arrives.
  if (!target) return { prompt: text, next: 'Start the subagent with this text at the very beginning of its prompt (add anything else after it); the subagent receives it as its confirmed task card.' };
  const host = api.ctx.get('subagents');
  if (typeof host?.sendMessage !== 'function') throw new Error('Subagent message delivery is unavailable.');
  const childId = typeof host.resolveName === 'function' ? await host.resolveName(exec.agent, target, exec.signal) : target;
  const children = typeof host.listChildren === 'function' ? await host.listChildren(exec.agent.id, exec.signal)
    : (await host.listDescendants(exec.agent.id, exec.signal)).filter(row => row.depth === 1);
  if (!children.some(row => row.id === childId && row.mode === 'continuable')) throw new Error('Choose one of your direct continuable subagents from list_agents.');
  const messageId = await host.sendMessage(exec.agent, childId, [{ type: 'text', text }], { signal: exec.signal });
  return { child: childId, messageId, status: 'assigned, confirmed on the child' };
}

async function report(api, exec, args) {
  const session = exec.agent.session;
  if (!isSubagentSession(session)) throw new Error('report is for subagents.');
  if (interventionRuntime.report === undefined) throw new Error('Reports are not ready yet; use send_message to tell the parent');
  const items = (Array.isArray(args.items) ? args.items : []).slice(0, 40).flatMap(item => {
    const text = clip(item?.text, MAX_TEXT);
    return text ? [{ section: ITEM_SECTIONS.includes(item.section) ? item.section : 'context', text }] : [];
  });
  const result = await interventionRuntime.report(session, { title: clip(args.title, 120), items, summary: clip(args.summary, 400) });
  // The user's words take effect at once: they join this subagent's own task card as a new version.
  const filed = items.length ? await fileDirect(api, session, items) : undefined;
  return { ...result, ...filed ? { card: `v${filed}` } : {}, next: 'The parent sees this internal card' + (filed ? ' and your task card has the user’s items' : '') + '. Now do what the user asked, and answer them here.' };
}

/** Add the user's items to a subagent's task card as a confirmed version; returns its number. */
async function fileDirect(api, session, items) {
  const current = currentVersion(api.read(session))?.items ?? [];
  const next = countersOf(current);
  const added = items.map(item => ({ id: nextItemId(item.section, next), section: item.section, text: item.text, quote: item.text }));
  await api.append(session, records.confirm([...current, ...added], 'direct'));
  return currentVersion(api.read(session))?.v;
}

export { ready, noCardWaiting, requestHostRevision, ask, file, propose, keep, adjust, progress, complete, pause, resume, read, source, assign, report };
