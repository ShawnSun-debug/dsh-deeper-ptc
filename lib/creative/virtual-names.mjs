// Names the virtual DSH is known by: its command, tool, projection key and record event.
// Split from lib/virtual-dsh.mjs, which still exports them; a file of its own because new names never
// join an existing file (scripts/check-live-update.mjs).


export const VIRTUAL_COMMAND = 'deeper-ptc-virtual-dsh';
export const VIRTUAL_TOOL = 'virtual_dsh';
export const VIRTUAL_KEY = 'deepPtcVirtual';
export const VIRTUAL_EVENT = 'plugin:dsh-deeper-ptc/virtual';
export const APPROVAL_PREFIX = 'virtual-dsh-approval-';
