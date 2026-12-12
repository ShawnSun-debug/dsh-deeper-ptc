// Persona text from outside the plugin: one JSON document a user can edit without touching code.
//
// The bundled snapshot stays the default and the fallback. An unset path, a missing file, invalid
// JSON or a document with neither key leaves the preset on exactly the text it shipped with, so a
// broken file costs a warning and never a mount. Only the keys the file actually names are taken,
// which lets an experiment replace just the suffix (the long behavioural half).
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The fusion persona that ships with the plugin (lib/preset/persona-fusion.json). */
export const FUSION_PERSONA = fileURLToPath(new URL('./persona-fusion.json', import.meta.url));

/**
 * Which document the persona comes from: an explicit file, the shipped fusion, or none (bundled).
 * @param settings - `{ personaSource, personaFusion }` as the preset derivation reads them.
 */
export function personaSourcePath(settings = {}) {
  const configured = typeof settings.personaSource === 'string' ? settings.personaSource.trim() : '';
  if (configured !== '') return configured;
  return settings.personaFusion === false ? '' : FUSION_PERSONA;
}

/** Persona keys a source document may set. */
export const PERSONA_KEYS = ['prefix', 'suffix'];

/** Upper bound for a persona document; the bundled one is ~11 KB. */
export const PERSONA_LIMIT = 200_000;

/**
 * Parse a persona document.
 * @param text - JSON source: `{ prefix?: string, suffix?: string }`.
 * @returns the keys the document names, or throws with a readable reason.
 */
export function parsePersonaSource(text) {
  let document;
  try {
    document = JSON.parse(text);
  } catch (error) {
    throw new Error(`is not valid JSON (${error.message})`);
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('must be a JSON object with "prefix" and/or "suffix"');
  }
  const persona = {};
  for (const key of PERSONA_KEYS) {
    if (!Object.hasOwn(document, key)) continue;
    const value = document[key];
    if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`"${key}" must be a non-empty string`);
    persona[key] = value;
  }
  if (Object.keys(persona).length === 0) throw new Error('declares neither "prefix" nor "suffix"');
  return persona;
}

/**
 * Read a persona document without ever throwing.
 * @param path - configured path; empty means the bundled persona.
 * @returns `{ persona?, warning? }`: the text to use, or the one line to warn with.
 */
export function readPersonaSource(path) {
  const file = typeof path === 'string' ? path.trim() : '';
  if (file.length === 0) return {};
  let text;
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return { warning: `persona source ${file} is not a file; using the bundled persona` };
    if (stat.size > PERSONA_LIMIT) return { warning: `persona source ${file} is larger than ${PERSONA_LIMIT} bytes; using the bundled persona` };
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return { warning: `persona source ${file} cannot be read (${error.code ?? error.message}); using the bundled persona` };
  }
  try {
    return { persona: parsePersonaSource(text) };
  } catch (error) {
    return { warning: `persona source ${file} ${error.message}; using the bundled persona` };
  }
}

/**
 * Digest of one persona file, for the publish signature: an edit must publish a new generation.
 * @returns the digest, or '' when the path is empty or unreadable.
 */
export function personaDigest(path) {
  const file = typeof path === 'string' ? path.trim() : '';
  if (file.length === 0) return '';
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return '';
  }
}
