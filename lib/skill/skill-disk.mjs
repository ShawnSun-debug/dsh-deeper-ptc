// Disk fallback for the skill catalog: the two home roots, parsed with the host's frontmatter rules.
//
// The official skill provider owns these roots. This copy keeps the tool directory usable when its
// module or loader cannot be resolved, and lets a model invocation fall back past a local same-name
// skill. Files are read through their paths, so a junction or symlink entry is followed like the host's
// own discovery does; a glob-based scan would skip those entries.

import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { isSkillName } from './skill-render.mjs';

export const SOURCE_RANKS = Object.freeze({ 'user-dsh': 400, 'user-agents': 500 });
const DSH_HOME_DIR = '.dsh';
const AGENTS_HOME_DIR = '.agents';

/** The two home roots in the host's discovery order (lower rank wins a duplicate). */
export function skillRoots({ home = homedir(), env = process.env } = {}) {
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME !== '' ? env.DSH_HOME : join(home, DSH_HOME_DIR);
  return [
    { source: 'user-dsh', rank: SOURCE_RANKS['user-dsh'], path: join(dshHome, 'skills'), skipSystem: true },
    { source: 'user-agents', rank: SOURCE_RANKS['user-agents'], path: join(home, AGENTS_HOME_DIR, 'skills') },
  ];
}

// Parsed files are keyed by their path and re-read only when the file changes.
const cache = new Map();

function frontmatterOf(raw) {
  const firstLineEnd = raw.indexOf('\n');
  if (firstLineEnd < 0) return undefined;
  if (raw.slice(0, firstLineEnd).replace(/\r$/u, '') !== '---') return undefined;
  const start = firstLineEnd + 1;
  let lineStart = start;
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf('\n', lineStart);
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline;
    if (raw.slice(lineStart, lineEnd).replace(/\r$/u, '') === '---') {
      const bodyStart = nextNewline < 0 ? raw.length : nextNewline + 1;
      let data;
      try { data = yaml.load(raw.slice(start, lineStart)); } catch { return undefined; }
      if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
      return { data, body: raw.slice(bodyStart) };
    }
    if (nextNewline < 0) return undefined;
    lineStart = nextNewline + 1;
  }
  return undefined;
}

function stringField(data, key) {
  const value = data[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function frontmatterBoolean(data, key) {
  if (!Object.hasOwn(data, key)) return undefined;
  const value = data[key];
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  if (typeof value === 'string') switch (value.toLowerCase()) {
    case 'true': case 'yes': case 'on': return true;
    case 'false': case 'no': case 'off': return false;
  }
  throw new TypeError('frontmatter field "' + key + '" must be a boolean');
}

function refuseLegacyKey(data, legacy, canonical) {
  if (Object.hasOwn(data, legacy)) throw new TypeError('frontmatter field "' + legacy + '" is unsupported; use "' + canonical + '"');
}

function invocationOf(data) {
  refuseLegacyKey(data, 'disableModelInvocation', 'disable-model-invocation');
  refuseLegacyKey(data, 'modelInvocable', 'disable-model-invocation');
  refuseLegacyKey(data, 'userInvocable', 'user-invocable');
  const disabled = frontmatterBoolean(data, 'disable-model-invocation');
  const user = frontmatterBoolean(data, 'user-invocable');
  return { modelInvocable: disabled !== true, userInvocable: user !== false };
}

function parseSkill(raw, meta) {
  const front = frontmatterOf(raw);
  if (front === undefined) return undefined;
  const name = stringField(front.data, 'name');
  const description = stringField(front.data, 'description');
  if (name === undefined || description === undefined || !isSkillName(name)) return undefined;
  let invocation;
  try { invocation = invocationOf(front.data); } catch { return undefined; }
  const whenToUse = stringField(front.data, 'whenToUse');
  return {
    name, description,
    ...whenToUse === undefined ? {} : { whenToUse },
    invocation,
    content: front.body.trim(),
    path: meta.path, directory: meta.directory,
    source: meta.source, rank: meta.rank, provider: 'filesystem',
    resourceBase: { kind: 'directory', path: meta.directory },
  };
}

async function readSkillFile(path, meta) {
  let info;
  try { info = await stat(path); } catch { return undefined; }
  if (!info.isFile()) return undefined;
  const stamp = String(info.mtimeMs) + ':' + String(info.size);
  const cached = cache.get(path);
  if (cached !== undefined && cached.stamp === stamp) return cached.skill;
  let raw;
  try { raw = await readFile(path, 'utf8'); } catch { return undefined; }
  const skill = parseSkill(raw, meta);
  cache.set(path, { stamp, skill });
  return skill;
}

async function scanRoot(root) {
  let listed;
  try { listed = await readdir(root.path, { withFileTypes: true }); } catch { return []; }
  const skills = [];
  const entries = listed.slice().sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (root.skipSystem === true && entry.name === '.system') continue;
    const full = join(root.path, entry.name);
    let info;
    try { info = await stat(full); } catch { continue; }
    let locator;
    let directory;
    if (info.isDirectory()) { locator = join(full, 'SKILL.md'); directory = full; }
    else if (info.isFile() && entry.name.endsWith('.md')) { locator = full; directory = root.path; }
    else continue;
    const skill = await readSkillFile(locator, { path: locator, directory, source: root.source, rank: root.rank });
    if (skill !== undefined) skills.push(skill);
  }
  return skills;
}

function dedupe(skills) {
  const byName = new Map();
  for (const skill of skills) if (!byName.has(skill.name)) byName.set(skill.name, skill);
  return [...byName.values()];
}

export async function scanAgentsSkills(options = {}) {
  const root = skillRoots(options).find(item => item.source === 'user-agents');
  return scanRoot(root);
}

/** Every skill in the two home roots, the .dsh root deciding duplicates. */
export async function scanHomeSkills(options = {}) {
  const roots = skillRoots(options).sort((left, right) => left.rank - right.rank);
  const skills = [];
  for (const root of roots) skills.push(...await scanRoot(root));
  return dedupe(skills);
}

/** Parse one skill file; exported so tests can pin the frontmatter rules. */
export function parseSkillContent(raw, meta) {
  return parseSkill(raw, meta);
}
