// The plugin's own HTTP route for the skill manager: /deeper-ptc/skills/…
//
// The settings page is a web view in the desktop app as well, so it talks to the host here. The list
// prefers a live Deeper PTC conversation, whose view merges the preset layer with the host layer; with
// no conversation open it falls back to the newest list the manager recorded, then to the plugin's
// own built-in skills.

import { createSkillStore } from './skill-store.mjs';
import { PLUGIN_SKILLS } from './plugin-skills.mjs';
import { CARD_EXAMPLES_REGISTRATION, CARD_SKILL_REGISTRATION, PROJECT_SKILL_REGISTRATION } from '../cards/card-skill.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { isModelInvocable } from './skill-render.mjs';
import { applyShadow, shadowCandidates } from './skill-shadow.mjs';
import { readJsonBody as readJson, sendJson as json } from '../core/http-json.mjs';
import { bindFeatureVisibility, managedSkill } from './feature-skills.mjs';
import { lookupOf, usable } from './skill-scope.mjs';

const PREFIX = '/deeper-ptc/skills';
const MAX_JSON = 64 * 1024;



const rowOf = (skill, modelInvocable) => ({ name: skill.name, description: typeof skill.description === 'string' ? skill.description : '',
  ...typeof skill.whenToUse === 'string' && skill.whenToUse !== '' ? { whenToUse: skill.whenToUse } : {},
  source: typeof skill.source === 'string' ? skill.source : 'custom', provider: typeof skill.provider === 'string' ? skill.provider : '',
  modelInvocable });

/** The plugin's own skills, known even before any Deeper PTC conversation has run. */
export function builtinSkills() {
  const rows = [CARD_SKILL_REGISTRATION, CARD_EXAMPLES_REGISTRATION, PROJECT_SKILL_REGISTRATION]
    .map(row => rowOf({ ...row, source: 'plugin', provider: 'dsh-deeper-ptc' }, true));
  for (const [id, description] of PLUGIN_SKILLS) rows.push(rowOf({ name: 'deeper-ptc-' + id, description, source: 'plugin', provider: 'dsh-deeper-ptc' }, true));
  return rows;
}

/** One Deeper PTC conversation's merged view, or undefined when none is live. */
async function liveSkills(ctx) {
  const agents = ctx.get?.('agents');
  const skills = ctx.get?.('skills');
  if (typeof agents?.list !== 'function' || typeof skills?.list !== 'function') return undefined;
  const agent = agents.list().find(candidate => candidate?.session && isDeepPtcSession(ctx, candidate.session));
  if (agent === undefined) return undefined;
  try {
    const lookup = await lookupOf(ctx, agent);
    const rows = (await skills.list(lookup)).filter(row => usable(ctx, lookup, row));
    const replacements = await shadowCandidates(rows, { lookup }).catch(() => new Map());
    return applyShadow(rows, replacements).map(row => rowOf(row, isModelInvocable(row)));
  } catch { return undefined; }
}

function mergeRows(primary, extra) {
  const merged = [...primary];
  const seen = new Set(merged.map(row => row.name));
  for (const row of extra) if (!seen.has(row.name)) { seen.add(row.name); merged.push(row); }
  return merged.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
}

async function listAll(ctx, store) {
  const live = await liveSkills(ctx);
  if (live !== undefined && live.length > 0) return { skills: mergeRows(live, builtinSkills()), origin: 'live' };
  const known = store.known();
  if (known.length > 0) return { skills: mergeRows(known.map(row => rowOf(row, row.modelInvocable === true)), builtinSkills()), origin: 'cache' };
  return { skills: builtinSkills(), origin: 'builtin' };
}

async function serve(ctx, store, req, res, url) {
  const path = url.pathname.slice(PREFIX.length) || '/';
  const unreadable = error => error?.code === 'SKILLS_STORE_UNREADABLE'
    ? { error: 'store-unreadable', message: error.message, ...(typeof store.file === 'string' ? { file: store.file } : {}) } : undefined;
  if (req.method === 'GET' && path === '/list') {
    try {
      const { skills, origin } = await listAll(ctx, store);
      const hidden = store.hidden();
      return json(res, 200, { skills: skills.map(row => ({ ...row, hidden: hidden.includes(row.name), ...managedSkill(row.name) })), hidden, origin });
    } catch (error) {
      const body = unreadable(error);
      if (body) return json(res, 500, body);
      throw error;
    }
  }
  if (req.method === 'POST' && path === '/set') {
    let body;
    try { body = await readJson(req); } catch (error) { return json(res, 400, { error: error.message }); }
    const policy = managedSkill(body?.name);
    if (policy) return json(res, 409, { error: 'feature-managed', ...policy });
    try {
      await (store.setHiddenAsync ?? store.setHidden)(body?.name, body?.hidden === true);
      return json(res, 200, { name: body.name, hidden: store.hidden() });
    } catch (error) {
      const failure = unreadable(error);
      return json(res, failure ? 500 : 400, failure ?? { error: error.message });
    }
  }
  return json(res, 404, { error: 'not found' });
}

export function installSkillRoutes(ctx, { logger = ctx.logger, store = createSkillStore() } = {}) {
  bindFeatureVisibility(ctx);
  const server = ctx.get?.('webServer');
  if (typeof server?.register !== 'function') return () => {};
  const handler = (req, res) => { serve(ctx, store, req, res, new URL(req.url ?? '/', 'http://localhost')).catch(error => {
    logger?.warn?.('Deeper PTC: skill route failed (%s)', error.message);
    if (!res.headersSent) json(res, 500, { error: 'skill route failed' });
    else res.destroy();
  }); };
  return server.register({ kind: 'prefix', path: PREFIX, handler });
}

export { PREFIX as SKILL_ROUTE_PREFIX };
