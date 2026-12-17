// The one kind table: every ledger card kind and the feature (lib/core/features.mjs) it belongs to.
export const FEATURE_OF_KIND = Object.freeze({
  card: 'conversationCards',
  question: 'questionCards',
  'task-ask': 'taskSystem',
  'task-confirm': 'taskSystem',
  'task-adjust': 'taskSystem',
  'sleep-confirm': 'deepSleep',
});
export const KINDS = Object.keys(FEATURE_OF_KIND);
