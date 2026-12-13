// A subagent's questions to its parent, as cards (design decision 19).
//
// A subagent the user is not talking to asks its parent, never the user: ui_card with kind 'question'
// posts the question card in the subagent's own conversation, marked `to: 'parent'`, and tells the
// parent with a Deeper PTC notice. The card waits like any other, so the subagent's next step is held at
// its gate until the parent answers it with the same card tool (`answering` + `values`,
// lib/interaction/parent-answers.mjs). The parent's answer settles the card and reaches the subagent
// as information from the parent: it releases the card, but it is not the user's word.
//
// The notice reaches the parent through the outbox, so a parent with a card of its own waiting for the
// user reads it only after the user's decision. Deep sleep never covers subagents: the parent may and
// should answer whenever it runs.
//
// A file of its own: after a live update, modules of the previous version may still be in memory, so
// new names never join an existing file (scripts/check-live-update.mjs).

import { isSubagentSession } from '../core/session-kind.mjs';
import { ledgerRuntime } from './ledger.mjs';
import { latestVersions, isWaiting } from './ledger-state.mjs';
import { outboxRuntime } from './outbox.mjs';
import { buildMessage, steer } from './sources.mjs';
import { QUESTION_KIND } from '../cards/card-questions.mjs';

export const PARENT = 'parent';
/** Who the parent's answer comes from: information for the subagent, never a user decision. */
export const PARENT_SOURCE = 'deeper-ptc-parent';
const NOTICE_CHANNEL = 'subagent';

/** Shared with the tools: the host context, for the agents and subagents services. */
export const parentRuntime = { ctx: undefined };

const service = name => { try { return parentRuntime.ctx?.get?.(name); } catch { return undefined; } };
const agentOf = id => { try { return service('agents')?.get?.(id); } catch { return undefined; } };
const labelOf = session => String(session?.header?.label ?? session?.header?.agentName ?? session?.header?.title ?? '').trim().slice(0, 80);

/** The name the parent gave this child (the host's subagent catalog on the parent), or its own label. */
export async function nameOf(parent, session) {
  try {
    const rows = await service('subagents')?.listDescendants?.(parent.session.id);
    const entry = Array.isArray(rows) ? rows.find(row => row?.kind === 'child' && row.id === session.id) : undefined;
    if (typeof entry?.name === 'string' && entry.name.trim()) return entry.name.trim().slice(0, 80);
  } catch { /* the catalog is unreadable: fall back to the child's own label */ }
  return labelOf(session);
}

/** Whether a card is a subagent's question to its parent. */
export const toParent = version => version?.to === PARENT;

/** The parent's live agent, or undefined when it is not running. */
export function parentAgent(session) {
  const id = session?.header?.parentSession;
  return typeof id === 'string' ? agentOf(id) : undefined;
}

/** What the parent reads: the questions, and how to answer. */
export function questionNotice(child, version, name = labelOf(child.session)) {
  const lines = [`Your subagent ${name ? `«${name}» ` : ''}(${child.session.id}) asks you on card ${version.id}: ${version.title}`];
  if (version.subtitle) lines.push(version.subtitle);
  for (const question of version.questions ?? []) {
    const options = question.options?.length ? ` Options: ${question.options.map(option => `${option.value}${option.label && option.label !== option.value ? ` (${option.label})` : ''}`).join(', ')}.` : '';
    const recommended = question.recommended !== undefined ? ` Recommended: ${[question.recommended].flat().join(', ')}.` : '';
    lines.push(`- ${question.id} [${question.type}]: ${question.prompt}${options}${recommended}`);
  }
  lines.push(`Its next step waits for your answer. Answer with ui_card: answering { agent, card: "${version.id}" } and values keyed by question id. Decide within the user's instructions; ask the user yourself only when their decision is required.`);
  return lines.join('\n');
}

/**
 * Post a question card for the parent and tell the parent. Called by the question kind of ui_card in a
 * subagent the user is not talking to.
 */
export async function askParent(exec, id, card, post) {
  const session = exec.agent?.session;
  const parent = parentAgent(session);
  if (!isSubagentSession(session) || parent === undefined) throw new Error('Your parent is not running; tell it with send_message instead.');
  const { version } = await post(exec, id, card, { extra: { to: PARENT } });
  const notify = outboxRuntime.notify;
  const text = questionNotice(exec.agent, version, await nameOf(parent, session));
  if (typeof notify === 'function') await notify(parent, NOTICE_CHANNEL, text, `子代理提问 · ${version.title}`, { key: `ask:${session.id}:${version.id}` });
  else steer(parent, await buildMessage(`[Deeper PTC · ${NOTICE_CHANNEL}]\n${text}`, { kind: 'deeper-ptc-system', channel: NOTICE_CHANNEL, form: 'notice' }));
  return { id: version.id, rev: version.rev, status: 'posted to your parent, waiting for its answer',
    next: 'The question went to your parent. Finish this program without changing anything; your next step starts with its answer.' };
}

/** A child's open question cards for its parent, newest versions only. */
export function openQuestions(session, runtime = ledgerRuntime) {
  const store = runtime.store;
  if (store === undefined || !session) return [];
  try {
    const state = store.read(session);
    return [...latestVersions(state).values()].filter(version => toParent(version) && isWaiting(version) && version.kind === QUESTION_KIND
      && (!state.delegated || version.posted >= (state.own ?? 0)));
  } catch { return []; }
}
