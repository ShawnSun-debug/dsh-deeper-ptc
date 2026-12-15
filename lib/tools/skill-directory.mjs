// The tool directory's skill list: the host service first, the two home roots when it is unusable.

import { isModelInvocable as defaultInvocable } from '../skill/skill-render.mjs';
import { applyShadow, shadowCandidates } from '../skill/skill-shadow.mjs';
import { scanHomeSkills } from '../skill/skill-disk.mjs';

/**
 * Entries for `deep_ptc_tools(action=skills)`. The host service keeps the full view (project and
 * plugin skills included); an unavailable service falls back to the local roots. Hidden names are
 * removed and only model-invocable skills are listed, as the official loader would expose them.
 */
export async function directorySkillEntries({ skills, lookup, hidden = [], scan = scanHomeSkills,
  shadow = shadowCandidates, isModelInvocable = defaultInvocable } = {}) {
  const blocked = new Set(Array.isArray(hidden) ? hidden : []);
  let rows;
  let origin = 'host';
  if (typeof skills?.list === 'function') {
    try { rows = await skills.list(lookup); } catch { rows = undefined; }
    if (!Array.isArray(rows)) rows = undefined;
    if (rows !== undefined) rows = applyShadow(rows, await shadow(rows, { lookup, isModelInvocable }));
  }
  if (rows === undefined) {
    origin = 'disk';
    rows = await scan();
    rows = applyShadow(rows, await shadow(rows, { lookup, isModelInvocable }));
  }
  const entries = (Array.isArray(rows) ? rows : [])
    .filter(row => isModelInvocable(row))
    .filter(row => !blocked.has(row.name))
    .map(row => ({ name: row.name, description: typeof row.description === 'string' ? row.description : '' }));
  return { origin, entries };
}
