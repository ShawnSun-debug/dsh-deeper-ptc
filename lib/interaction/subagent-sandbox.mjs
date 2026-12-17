import { userIsElsewhere } from './subagent-direct.mjs';

// Only the host knows the effective mode (including a session override). The RC treats
// an equal or narrower request as a no-op. Never grant, rewrite or replay a call here.
export function sandboxDenial(ctx, exec) {
  const { sandbox_permissions: mode, justification } = exec.arguments ?? {};
  // Other plugins may accept a justification unrelated to sandbox access.
  if (mode === undefined) return;
  const session = exec.agent?.session;
  if (!userIsElsewhere(session)) return;
  const hint = `${exec.name}: omit sandbox_permissions and justification for normal calls (including outer run_code). If wider access is necessary, ask the parent with ask_user to handle that step. Do not repeat the same request.`;
  if (mode !== 'workspace-write' && mode !== 'danger-full-access') return hint;
  if (typeof justification !== 'string' || !justification.trim()) return hint;
  let current;
  try { current = ctx.get?.('sandboxPolicy')?.resolve({ session })?.mode; } catch { /* unknown authority */ }
  if (current === mode || current === 'danger-full-access') return;
  return hint;
}
