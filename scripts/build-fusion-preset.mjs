/**
 * Build `fusion-preset/cordis.patch.yml` — the standalone Deeper PTC × Claude
 * fusion preset bundle — from the persona build product and the adapted
 * deeper-ptc plugin table.
 *
 * Source of truth:
 *   docs/fusion-persona.zh.md      readable persona (hand-edited)
 *   lib/preset/persona-fusion.json built persona ({prefix, suffix})
 *   fusion-preset/preset.plugins.json  plugin table the persona rides on,
 *                                  synced from the shipped ptc preset
 *
 * Output:
 *   fusion-preset/cordis.patch.yml generated, committed, checked by --check
 *
 * Usage: node scripts/build-fusion-preset.mjs [--check]
 * @module build-fusion-preset
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = join(repoRoot, 'fusion-preset', 'cordis.patch.yml');
const presetSourcePath = join(repoRoot, 'fusion-preset', 'preset.plugins.json');
const personaPath = join(repoRoot, 'lib', 'preset', 'persona-fusion.json');

/** Preset identity carried by the generated declaration. */
export const PRESET = {
  id: 'ptc-fusion',
  name: 'Deeper PTC 融合',
  description: 'Deeper PTC 的预算纪律与工具纪律，配上 Claude Code 的做事骨架：中文为主，术语留英文。',
  order: 5,
};

const pad = (indent) => ' '.repeat(indent);
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isJsExpr = (value) => isPlainObject(value)
  && Object.keys(value).length === 1
  && typeof value.__jsExpr === 'string';

/** Quote one single-line scalar so YAML cannot reinterpret it. */
function quote(text) {
  if (/[\u0000-\u001f]/.test(text)) {
    throw new Error(`control character in single-line scalar: ${JSON.stringify(text.slice(0, 40))}`);
  }
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Inline representation of a scalar, or null when the value needs its own block. */
function inlineScalar(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.includes('\n') ? null : quote(value);
  if (isJsExpr(value)) return `!!js ${quote(value.__jsExpr)}`;
  return null;
}

/** Emit `key: |`-style lines for one multi-line string. */
function blockScalar(text, key, indent) {
  if (/\r/.test(text)) throw new Error('CR in block scalar');
  const trailing = /(\n+)$/.exec(text)?.[1].length ?? 0;
  if (trailing > 1) throw new Error(`${trailing} trailing newlines are not representable`);
  if (text.startsWith('\n')) throw new Error('leading newline is not representable');
  const body = trailing === 1 ? text.slice(0, -1) : text;
  const bodyPad = pad(indent + 2);
  return [
    `${pad(indent)}${key}: ${trailing === 1 ? '|' : '|-'}`,
    ...body.split('\n').map((line) => (line === '' ? '' : bodyPad + line)),
  ];
}

/** Serialize a plain object as `key: value` lines at `indent`. */
function emitMapping(value, indent) {
  const lines = [];
  for (const [key, child] of Object.entries(value)) {
    const inline = inlineScalar(child);
    if (inline !== null) {
      lines.push(`${pad(indent)}${key}: ${inline}`);
      continue;
    }
    if (typeof child === 'string') {
      lines.push(...blockScalar(child, key, indent));
      continue;
    }
    if (Array.isArray(child)) {
      if (child.length === 0) {
        lines.push(`${pad(indent)}${key}: []`);
        continue;
      }
      lines.push(`${pad(indent)}${key}:`);
      lines.push(...emitSequence(child, indent + 2));
      continue;
    }
    if (isPlainObject(child)) {
      if (Object.keys(child).length === 0) {
        lines.push(`${pad(indent)}${key}: {}`);
        continue;
      }
      lines.push(`${pad(indent)}${key}:`);
      lines.push(...emitMapping(child, indent + 2));
      continue;
    }
    throw new Error(`cannot serialize ${typeof child} at key ${key}`);
  }
  return lines;
}

/** Serialize an array as `- ...` lines at `indent`. */
function emitSequence(value, indent) {
  const lines = [];
  for (const item of value) {
    const inline = inlineScalar(item);
    if (inline !== null) {
      lines.push(`${pad(indent)}- ${inline}`);
      continue;
    }
    if (typeof item === 'string') {
      const [indicator, ...body] = blockScalar(item, '\u0000', indent);
      // `- |` instead of `- \u0000: |-`
      lines.push(`${pad(indent)}- ${indicator.replace('\u0000: ', '')}`);
      lines.push(...body);
      continue;
    }
    if (Array.isArray(item)) {
      if (item.length === 0) {
        lines.push(`${pad(indent)}- []`);
        continue;
      }
      lines.push(`${pad(indent)}-`);
      lines.push(...emitSequence(item, indent + 2));
      continue;
    }
    if (isPlainObject(item)) {
      const nested = emitMapping(item, indent + 2);
      lines.push(`${pad(indent)}- ${nested[0].slice(indent + 2)}`);
      lines.push(...nested.slice(1));
      continue;
    }
    throw new Error(`cannot serialize ${typeof item}`);
  }
  return lines;
}

/** Build the declaration object the YAML must represent. */
export function buildDeclaration() {
  const preset = JSON.parse(readFileSync(presetSourcePath, 'utf8'));
  const persona = JSON.parse(readFileSync(personaPath, 'utf8'));
  const missing = ['prefix', 'suffix'].filter((key) => typeof persona[key] !== 'string');
  if (missing.length > 0) throw new Error(`persona-fusion.json is missing ${missing.join(', ')}`);

  const plugins = preset.plugins.map((plugin) => (plugin.id === 'persona'
    ? { ...plugin, config: { ...plugin.config, prefix: persona.prefix, suffix: persona.suffix } }
    : plugin));

  return {
    id: PRESET.id,
    name: PRESET.name,
    description: PRESET.description,
    order: PRESET.order,
    plugins,
  };
}

const HEADER = [
  '# Generated by scripts/build-fusion-preset.mjs — do not edit by hand.',
  '#',
  '# Deeper PTC × Claude fusion preset: one @deepseek-ai/dsh-agent-preset',
  '# declaration. The plugin table comes from fusion-preset/preset.plugins.json,',
  '# synced from the shipped ptc preset by scripts/sync-preset-plugins.mjs, so it',
  '# names packages this DSH install actually has. The persona text comes from',
  '# lib/preset/persona-fusion.json, which',
  '# scripts/build-fusion-persona.mjs derives from docs/fusion-persona.zh.md.',
  '#',
  '# This bundle stands alone: it mounts only @deepseek-ai packages, so it',
  '# needs neither dsh-deeper-ptc nor dsh-claude-preset installed.',
].join('\n');

/** Render the complete patch file. */
export function render() {
  const declaration = buildDeclaration();
  const root = [{
    insert: [{
      id: `preset-${PRESET.id}`,
      name: '@deepseek-ai/dsh-agent-preset',
      config: declaration,
    }],
  }];
  return `${HEADER}\n${emitSequence(root, 0).join('\n')}\n`;
}

/** Parse the rendered text back and compare it with the intended declaration. */
function verify(text, declaration) {
  const jsType = new yaml.Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    construct: (data) => ({ __jsExpr: data }),
  });
  const schema = yaml.DEFAULT_SCHEMA.extend([jsType]);
  const parsed = yaml.load(text, { schema });
  const roundTrip = parsed?.[0]?.insert?.[0]?.config;
  const expected = JSON.parse(JSON.stringify(declaration));
  const actual = JSON.parse(JSON.stringify(roundTrip ?? null));
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    const diff = [];
    const expectedPlugins = expected.plugins;
    const actualPlugins = actual?.plugins ?? [];
    if (JSON.stringify({ ...expected, plugins: undefined }) !== JSON.stringify({ ...(actual ?? {}), plugins: undefined })) {
      diff.push(`header fields differ: ${JSON.stringify({ ...actual, plugins: undefined }).slice(0, 300)}`);
    }
    for (let i = 0; i < Math.max(expectedPlugins.length, actualPlugins.length); i += 1) {
      const a = JSON.stringify(expectedPlugins[i]);
      const b = JSON.stringify(actualPlugins[i]);
      if (a !== b) diff.push(`plugins[${i}] (${expectedPlugins[i]?.id ?? '?'}):\n  want ${a?.slice(0, 240)}\n  got  ${b?.slice(0, 240)}`);
    }
    throw new Error(`generated YAML does not round-trip:\n${diff.join('\n') || 'unknown difference'}`);
  }
  return actual;
}

const check = process.argv.includes('--check');
const declaration = buildDeclaration();
const text = render();
const verified = verify(text, declaration);
const suffix = verified.plugins.find((plugin) => plugin.id === 'persona').config.suffix;
const suffixDigest = createHash('sha256').update(suffix).digest('hex').slice(0, 16);
const digestLine = `persona suffix ${suffix.length} chars, sha256 ${suffixDigest}…`;

if (check) {
  if (!existsSync(outputPath)) {
    console.error(`missing ${outputPath}; run node scripts/build-fusion-preset.mjs`);
    process.exit(1);
  }
  if (readFileSync(outputPath, 'utf8') !== text) {
    console.error(`${outputPath} is stale; run node scripts/build-fusion-preset.mjs`);
    process.exit(1);
  }
  console.log(`fusion preset up to date (${declaration.plugins.length} plugins, ${text.length} bytes)`);
  console.log(digestLine);
} else {
  writeFileSync(outputPath, text, 'utf8');
  console.log(`wrote ${outputPath} (${declaration.plugins.length} plugins, ${text.length} bytes)`);
  console.log(digestLine);
}
