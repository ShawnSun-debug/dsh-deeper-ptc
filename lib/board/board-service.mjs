// Workspace and conversation identity for the shared board: the tool and the HTTP view must agree on
// which board a session reads and on the actor recorded in a ticket's timeline.

import { resolve } from 'node:path';
import { workspaceRootOf } from '../project/project-workspace.mjs';

export function boardWorkspaceOf(ctx, session) {
  if (!session) return undefined;
  let root;
  try { root = workspaceRootOf(ctx, session); } catch { root = undefined; }
  if (typeof root === 'string' && root.trim() !== '') return resolve(root);
  const cwd = session?.header?.cwd ?? session?.cwd;
  return typeof cwd === 'string' && cwd.trim() !== '' ? resolve(cwd) : undefined;
}

export function boardActorOf(session) {
  const sessionId = typeof session?.id === 'string' ? session.id.trim() : '';
  if (sessionId === '') return undefined;
  const header = session?.header ?? {};
  const title = String(header.label ?? header.title ?? session?.title ?? '').trim().slice(0, 160);
  return { sessionId, title };
}

export function boardSessionOf(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined;
  try { return ctx.get?.('agents')?.get?.(sessionId)?.session; } catch { return undefined; }
}

export function boardViewFor(ctx, store, session) {
  const root = boardWorkspaceOf(ctx, session);
  return root === undefined ? undefined : store.list(root, { status: 'all' });
}
