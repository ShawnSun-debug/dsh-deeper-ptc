// The one table of task item sections: key, id prefix, card heading and brief heading.
export const TASK_SECTIONS = [
  { key: 'goal', prefix: 'G', heading: 'Goals', briefTitle: 'Goals' },
  { key: 'constraint', prefix: 'C', heading: 'Constraints', briefTitle: 'Constraints' },
  { key: 'acceptance', prefix: 'A', heading: 'Acceptance', briefTitle: 'Acceptance — verify each item as soon as its work is done and mark it done then, not only at the end' },
  { key: 'context', prefix: 'K', heading: 'Context', briefTitle: 'Context' },
  { key: 'question', prefix: 'O', heading: 'Open questions — settle with the user (ui_card, kind question)', briefTitle: 'Open questions — settle with the user (ui_card, kind question)' },
];

export const SECTIONS = TASK_SECTIONS.map(row => row.key);
export const ITEM_SECTIONS = TASK_SECTIONS.filter(row => row.key !== 'question').map(row => row.key);
export const PREFIX = Object.fromEntries(TASK_SECTIONS.map(row => [row.key, row.prefix]));
export const SECTION_TITLE = Object.fromEntries(TASK_SECTIONS.map(row => [row.key, row.heading]));
export const SECTION_TITLES = Object.fromEntries(TASK_SECTIONS.map(row => [row.key, row.briefTitle]));

const BY_PREFIX = Object.fromEntries(TASK_SECTIONS.map(row => [row.prefix, row.key]));
const idPattern = keys => new RegExp('^[' + keys.map(key => PREFIX[key]).join('') + '][1-9]\\d{0,2}$', 'u');
export const ITEM_ID = idPattern(ITEM_SECTIONS);
const SECTION_ID = idPattern(SECTIONS);
export const sectionOfId = id => SECTION_ID.test(id) ? BY_PREFIX[id[0]] : undefined;

export const blankCounters = () => Object.fromEntries(ITEM_SECTIONS.map(section => [PREFIX[section], 1]));

/** The next free id per section after these items. */
export function countersOf(items) {
  const next = blankCounters();
  for (const item of items) {
    const prefix = item.id?.[0], number = Number(item.id?.slice(1));
    if (next[prefix] !== undefined && Number.isSafeInteger(number) && number >= next[prefix]) next[prefix] = number + 1;
  }
  return next;
}

/** Allocate the next item id in a section and advance its counter. */
export function nextItemId(section, next) {
  const prefix = PREFIX[section];
  return `${prefix}${next[prefix]++}`;
}
