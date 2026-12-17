// The virtual_dsh action catalogue: one source for the schema enum, the operation labels and the
// approval sets.
export const VIRTUAL_ACTIONS = {
  status: { label: 'status' },
  start: { label: 'start', grant: true },
  stop: { label: 'stop' },
  restart: { label: 'restart', grant: true },
  add_plugin: { label: 'add plugin', grant: true },
  remove_plugin: { label: 'remove plugin', grant: true },
  list_plugins: { label: 'list plugins' },
  read_config: { label: 'read configuration' },
  write_config: { label: 'write configuration', grant: true },
  logs: { label: 'logs' },
  chat: { label: 'chat', grant: true, usesOnly: true },
  answer: { label: 'answer', grant: true, usesOnly: true },
  ui: { label: 'interface step', grant: true, usesOnly: true },
  transcript: { label: 'transcript' },
  sessions: { label: 'sessions' },
  cancel: { label: 'cancel', grant: true, usesOnly: true },
};

export const VIRTUAL_ACTION_NAMES = Object.keys(VIRTUAL_ACTIONS);
export const NEEDS_GRANT = new Set(VIRTUAL_ACTION_NAMES.filter(name => VIRTUAL_ACTIONS[name].grant));
export const USES_ONLY = new Set(VIRTUAL_ACTION_NAMES.filter(name => VIRTUAL_ACTIONS[name].usesOnly));
export const ACTION_LABELS = Object.fromEntries(VIRTUAL_ACTION_NAMES.map(name => [name, VIRTUAL_ACTIONS[name].label]));
