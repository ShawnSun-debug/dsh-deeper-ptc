// Read task revisions independently of the human-readable card layout.
import { CARD_SOURCE } from '../interaction/sources.mjs';
import { TASK_CONFIRM } from './task-bodies.mjs';
import { messageContent } from './brief-text.mjs';

const RESULT_PREFIX = '[Deep PTC result] ';

/**
 * The receipt is its own host-written content block here (card-result.receiptBlocks), or the second
 * line of the view text when a message carries the upstream inline layout. Never scan user-entered
 * answers for tags: only a block that starts with the tag, or the second line.
 */
function receiptText(data, content) {
  const blocks = Array.isArray(data?.content) ? data.content : [];
  const block = blocks.findLast?.(item => item?.type === 'text' && typeof item.text === 'string' && item.text.startsWith(RESULT_PREFIX));
  if (block) return block.text.slice(RESULT_PREFIX.length);
  const line = content.split('\n', 2)[1];
  return line?.startsWith(RESULT_PREFIX) ? line.slice(RESULT_PREFIX.length) : undefined;
}

function readReceipt(data, content) {
  const raw = receiptText(data, content);
  if (raw === undefined) return undefined;
  try {
    const receipt = JSON.parse(raw);
    return receipt?.v === 1 ? receipt : undefined;
  } catch { return undefined; }
}

// The displayed revision also contains old task text and instructions. Only the
// validated answers from a card-source receipt are the user's own words.
export function revisionText(data, content = messageContent(data)) {
  if (data?.source?.kind !== CARD_SOURCE) return undefined;
  const receipt = readReceipt(data, content);
  if (receipt?.kind !== TASK_CONFIRM || receipt.event !== 'revision-requested' || receipt.answers?.decision !== 'revise') return undefined;
  const { note, notes } = receipt.answers;
  const perItem = notes && typeof notes === 'object' && !Array.isArray(notes) ? Object.values(notes) : [];
  return [note, ...perItem].filter(value => typeof value === 'string' && value.trim()).join('\n');
}

/** The latest request for changes remains actionable until the next confirmation or close. */
export function pendingRevision(state) {
  const since = Math.max(state.since ?? -1, state.versions.at(-1)?.seq ?? -1);
  return state.messages.findLast(message => message.revision && message.seq > since);
}
