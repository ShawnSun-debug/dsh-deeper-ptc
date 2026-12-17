// One path rule for project workspaces: compare resolved paths, case-insensitively on Windows,
// and read the host's workspace registry the same way everywhere.
import { resolve } from 'node:path';

export const foldPath = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);

export const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' && foldPath(a) === foldPath(b);

/** Rows of the host's workspace registry, or [] without a usable registry. */
export function workspaceRows(ctx) {
  try {
    const rows = ctx?.get?.('workspaceRegistry')?.list?.();
    return Array.isArray(rows) ? rows.filter(row => typeof row?.path === 'string' && row.path !== '') : [];
  } catch { return []; }
}
