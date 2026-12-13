// Shorten the descriptions inside a rendered tool SDK section, in place.
//
// Re-rendering that section and replacing it only when the text matched never matched: this layer cannot
// enumerate the tool set the registry binds for a step (a scope-local `getAll` sees 41 of the 54 tools
// the section carries), so the two renderings always diverged. Rewriting the doc comments touches
// nothing else, so a shorter sentence can never change which tools exist or how they are called.
//
// The section is machine-generated TypeScript: a tool's own description is a `/** … */` line indented two
// spaces above its declaration, and a parameter's is one indented four or more.
import { trimDescription } from './mcp-mask.mjs';

const DOC_COMMENT = /^(\s{2,})\/\*\* (.*) \*\/$/gmu;
const CAP = 140;

/** The first sentence of a paragraph, capped. A pointer at the directory would only cost the caller here. */
export function firstSentence(text, cap = CAP) {
  const flat = String(text ?? '').replaceAll(/\s+/gu, ' ').trim();
  const at = flat.search(/[.!?](?=\s|$)|[。！？]/u);
  let first = at < 0 ? flat : flat.slice(0, at + 1);
  if (first.length > cap) first = `${first.slice(0, cap - 1).trimEnd()}…`;
  return first;
}

/**
 * Shorten every doc comment in a rendered section. A tool-level description keeps the directory pointer
 * that `trimDescription` adds; a parameter's does not, because the caller is already looking at the tool.
 */
export function trimDocComments(text, { tool = trimDescription, parameter = firstSentence } = {}) {
  return text.replace(DOC_COMMENT, (whole, indent, body) => {
    const next = (indent.length === 2 ? tool : parameter)(body);
    return next === body ? whole : `${indent}/** ${next} */`;
  });
}
