// The parent's side of a subagent's question card.
//
// A subagent the user is not talking to asks its parent, never the user: the question card is posted in
// the subagent's own conversation marked `to: 'parent'`, and the parent reads a notice naming it
// (parent-questions.mjs). The subagent's next step waits at its gate until the parent answers.
//
// The parent answers with the one card tool — `ui_card({ answering, values })` — because Deeper PTC
// keeps a single card entry point and registers no second answering tool. The ledger behaviour is the
// one the removed answer tool had: the answer reaches the subagent first as information from the
// parent, then the card settles, so the held step wakes on the answer itself.
//
// A file of its own: after a live update, modules of the previous version may still be in memory, so
// new names never join an existing file (scripts/check-live-update.mjs).

import { ledgerRuntime } from './ledger.mjs';
import { ANSWERED, archivedReason, latestVersions, records } from './ledger-state.mjs';
import { buildMessage, steer } from './sources.mjs';
import { PARENT, PARENT_SOURCE, openQuestions, parentRuntime, toParent } from './parent-questions.mjs';
import { QUESTION_KIND, answerMessage, readAnswers } from '../cards/card-questions.mjs';

const service = name => { try { return parentRuntime.ctx?.get?.(name); } catch { return undefined; } };
const agentOf = id => { try { return service('agents')?.get?.(id); } catch { return undefined; } };

// Answers already handed to the subagent whose card the store then failed to settle. The subagent has
// them in its inbox, so a retry records the card without delivering the same answer a second time.
// Keyed by the store: a rebound store (a restarted layer, a test) starts clean.
const delivered = new WeakMap();
const deliveryKey = (child, card, answers) => JSON.stringify([child.session.id, card.id, card.rev, answers]);

/** Resolve the child the parent named, refusing anything that is not its own running subagent. */
async function childOf(parent, name, signal) {
  const host = service('subagents');
  let id = name;
  try { if (typeof host?.resolveName === 'function') id = await host.resolveName(parent, name, signal); } catch { id = name; }
  const child = agentOf(id);
  const parentId = parent.session?.id;
  // Two missing values are not a match: an unowned child (or a parent with no id) must not be answerable.
  if (child === undefined || typeof child.session?.header?.parentSession !== 'string' || child.session.header.parentSession !== parentId) {
    throw new Error('Choose one of your direct subagents that is running (list_agents).');
  }
  return child;
}

/**
 * Answer a subagent's question card. `args` is the card tool's input: `answering` names the subagent and
 * the card, `values` carries the answers by question id.
 * @returns what the parent reads: the child, the card, and that it may continue.
 */
export async function answerParentQuestion(exec, args, runtime = ledgerRuntime) {
  const store = runtime.store;
  if (store === undefined) throw new Error('Cards are not ready yet; try again in a moment');
  if (!store.enabled(QUESTION_KIND)) throw new Error('Question cards are turned off in settings; reply with send_message');
  const answering = args.answering ?? {};
  const child = await childOf(exec.agent, String(answering.agent ?? ''), exec.signal);
  const open = openQuestions(child.session, runtime);
  const card = typeof answering.card === 'string' && answering.card ? latestVersions(store.read(child.session)).get(answering.card) : open.length === 1 ? open[0] : undefined;
  if (card === undefined) throw new Error(open.length ? `Name the card: ${open.map(row => row.id).join(', ')}` : 'This subagent has no open question for you.');
  if (!toParent(card)) throw new Error('That card asks the user, not you.');
  const archived = archivedReason(store.read(child.session), card);
  if (archived === 'unanswered') throw new Error('The user wrote to this subagent directly, which settled the question.');
  if (archived !== undefined) throw new Error('That question is already settled.');
  const checked = readAnswers(card, args.values);
  if (checked.error !== undefined) throw new Error(checked.error);
  const note = typeof answering.note === 'string' && answering.note.trim() ? `\n${answering.note.trim().slice(0, 800)}` : '';
  // The answer first, then the record that settles the card: the held step wakes with the answer in its inbox.
  // A failed append leaves the answer delivered and the card open: the key remembers that, so the retry
  // settles the card and never hands the subagent the same answer twice.
  const key = deliveryKey(child, card, checked.answers);
  if (!delivered.get(store)?.has(key)) {
    const message = await buildMessage(`[Deeper PTC · parent answer] card ${card.id}\n${answerMessage(card, checked.answers)}${note}`,
      { kind: PARENT_SOURCE, form: 'notice', summary: `主代理回答 · ${card.title}` });
    if (!steer(child, message)) throw new Error('The subagent cannot take messages now; use send_message.');
    const pending = delivered.get(store) ?? new Map();
    delivered.set(store, pending);
    pending.set(key, true);
  }
  try {
    await store.append(child.session, records.phase(card, ANSWERED, { answers: checked.answers, at: Date.now(), via: PARENT }));
  } catch (error) {
    throw new Error(`The answer is already in the subagent's inbox, but the card was not recorded as answered (${error?.message ?? error}). Call this again with the same values: the record is retried and the answer is not delivered twice.`);
  }
  delivered.get(store)?.delete(key);
  return { child: child.session.id, card: card.id, status: 'answered; the subagent continues with it' };
}
