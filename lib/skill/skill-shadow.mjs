// Shadow fallback for model invocation.
//
// A local ~/.dsh/skills skill can shadow a model-invocable ~/.agents/skills skill with the same
// frontmatter name. The host resolves one winner per name and ranks the .dsh root first, so the
// model would be refused even though a usable definition exists one root over. This module finds
// that definition; callers decide which surfaces show it.

import { isModelInvocable as defaultInvocable } from './skill-render.mjs';
import { scanAgentsSkills } from './skill-disk.mjs';

/** Only the local user root may be passed over; a project or bundled policy is left alone. */
export const SHADOW_SOURCE = 'user-dsh';

/**
 * Replacements for rows whose user-dsh winner is not model-invocable but whose .agents namesake is.
 * A remote execution host keeps its own root view, so the local fallback is skipped there.
 */
export async function shadowCandidates(rows, options = {}) {
  const invocable = options.isModelInvocable ?? defaultInvocable;
  if (options.lookup?.host) return new Map();
  const targets = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row?.source !== SHADOW_SOURCE || invocable(row)) continue;
    if (typeof row.name === 'string' && row.name !== '') targets.add(row.name);
  }
  if (targets.size === 0) return new Map();
  const scan = options.scan ?? scanAgentsSkills;
  const candidates = await scan(options);
  const replacements = new Map();
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (!targets.has(candidate.name) || replacements.has(candidate.name)) continue;
    if (!invocable(candidate)) continue;
    replacements.set(candidate.name, candidate);
  }
  return replacements;
}

/** The rows with their shadow replacements applied; rows without one are returned untouched. */
export function applyShadow(rows, replacements) {
  if (!replacements || replacements.size === 0) return Array.isArray(rows) ? rows : [];
  return (Array.isArray(rows) ? rows : []).map(row => replacements.has(row?.name) ? replacements.get(row.name) : row);
}
