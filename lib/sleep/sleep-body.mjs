// The deep sleep confirmation card: the last card before an unattended run. It repeats the confirmed
// task card in a few rows, states the rules the run keeps (decide unasked details, never break what
// was agreed), the round cap, and optionally how many virtual DSH uses the run may spend. Only the
// user's "start" on this card begins the run (lib/sleep/sleep-context.mjs).

import { objects, text } from '../cards/card-blocks.mjs';
import { DEFAULT_USES, MAX_USES, parseUses } from './sleep-uses.mjs';
import { DEFAULT_WAIT_MINUTES, MAX_WAIT_MINUTES } from './sleep-limits.mjs';

export const SLEEP_CONFIRM = 'sleep-confirm';
export const DEFAULT_ROUNDS = 256;
export const MAX_ROUNDS = 512;

const MAX_ROWS = 24;
const MAX_NOTE = 600;

export function readSleepConfirmInput(value) {
  if (!objects(value)) return { issues: ['expected an object'] };
  const issues = [];
  const card = { kind: SLEEP_CONFIRM, title: text(value.title, 120) };
  if (card.title === '') issues.push('title: required');
  if (!Number.isSafeInteger(value.task) || value.task < 1) issues.push('task: the confirmed task card version this run follows');
  else card.task = value.task;
  if (!Array.isArray(value.rows) || value.rows.length === 0 || value.rows.length > MAX_ROWS) issues.push(`rows: 1-${MAX_ROWS} summary rows`);
  else {
    card.rows = [];
    value.rows.forEach((row, index) => {
      const label = text(objects(row) ? row.label : undefined, 40);
      const shown = text(objects(row) ? row.value : undefined, 300);
      if (label === '' || shown === '') issues.push(`rows.${index}: label and value`);
      else card.rows.push({ label, value: shown });
    });
  }
  card.rounds = Number.isSafeInteger(value.rounds) && value.rounds > 0 ? Math.min(value.rounds, MAX_ROUNDS) : DEFAULT_ROUNDS;
  card.waitMinutes = Number.isSafeInteger(value.waitMinutes) && value.waitMinutes > 0 ? Math.min(value.waitMinutes, MAX_WAIT_MINUTES) : DEFAULT_WAIT_MINUTES;
  // The virtual DSH uses the model asks for; the user may change the number on the card.
  if (value.quota !== undefined) {
    const total = parseUses(value.quota);
    if (total === undefined) issues.push(`quota: a number of uses, ${DEFAULT_USES}-${MAX_USES}`);
    else card.quota = total;
  }
  return issues.length ? { issues } : { card };
}

/** start (optionally with the user's own quota), or revise with a note. */
export function readSleepConfirmAnswer(card, raw) {
  if (!objects(raw)) return { error: 'No answer. / 没有收到回答。' };
  if (raw.decision === 'start') {
    const quota = raw.quota === undefined || raw.quota === '' ? undefined : parseUses(raw.quota);
    if (raw.quota !== undefined && raw.quota !== '' && quota === undefined) return { error: `Uses: a number ${DEFAULT_USES}-${MAX_USES}. / 次数请填 ${DEFAULT_USES}-${MAX_USES} 的数字。` };
    let waitMinutes = card.waitMinutes ?? DEFAULT_WAIT_MINUTES;
    if (raw.waitMinutes !== undefined && raw.waitMinutes !== '') {
      const value = typeof raw.waitMinutes === 'number' ? raw.waitMinutes
        : typeof raw.waitMinutes === 'string' && raw.waitMinutes.trim() !== '' ? Number(raw.waitMinutes.trim()) : undefined;
      if (!Number.isSafeInteger(value) || value < 1 || value > MAX_WAIT_MINUTES) {
        return { error: `Wait limit: a whole number of minutes 1-${MAX_WAIT_MINUTES}. / 等待上限请填 1-${MAX_WAIT_MINUTES} 分钟的数字。` };
      }
      waitMinutes = value;
    }
    return { answer: { decision: 'start', waitMinutes, ...quota !== undefined ? { quota } : card.quota !== undefined ? { quota: card.quota } : {} } };
  }
  if (raw.decision !== 'revise') return { error: 'Choose start or revise. / 请选择开始或修改。' };
  const note = text(raw.note, MAX_NOTE);
  return { answer: { decision: 'revise', ...note ? { note } : {} } };
}

export const storedSleepAnswer = (card, value) => readSleepConfirmAnswer(card, value).answer;
