// Static lint for a run_code program while the task card is unconfirmed: obvious direct Node
// access is refused before the program runs. This is a heuristic reading of the source, not a
// security boundary: indirect or obfuscated code can still get past it, and real isolation
// belongs to the host.

import { isBuiltin } from 'node:module';

const REGEX_FOLLOWS = /(?:^|[=(,;:!&|?{}[+\-*%<>~^\n]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|yield|await))\s*$/u;

// Blank comments and the text of strings, templates and regular expressions, keeping every offset.
function maskSource(code) {
  const out = code.split('');
  const blank = (from, to) => {
    for (let at = from; at < to && at < out.length; at++) if (out[at] !== '\n') out[at] = ' ';
  };
  const templates = [];
  let depth = 0;
  let i = 0;
  const template = () => {
    const start = i;
    while (i < code.length) {
      if (code[i] === '\\') i += 2;
      else if (code[i] === '`') {
        blank(start, i);
        i++;
        return;
      } else if (code[i] === '$' && code[i + 1] === '{') {
        blank(start, i + 2);
        i += 2;
        templates.push(depth);
        depth = 0;
        return;
      } else i++;
    }
    blank(start, i);
  };
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      const start = i;
      while (i < code.length && code[i] !== '\n') i++;
      blank(start, i);
    } else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      const start = ++i;
      while (i < code.length && code[i] !== c && code[i] !== '\n') i += code[i] === '\\' ? 2 : 1;
      blank(start, i);
      i++;
    } else if (c === '`') {
      i++;
      template();
    } else if (c === '/' && REGEX_FOLLOWS.test(out.slice(Math.max(0, i - 12), i).join(''))) {
      const start = ++i;
      let inClass = false;
      while (i < code.length && code[i] !== '\n' && (inClass || code[i] !== '/')) {
        if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
        i += code[i] === '\\' ? 2 : 1;
      }
      blank(start, i);
      i++;
    } else if (c === '{') {
      depth++;
      i++;
    } else if (c === '}') {
      if (depth === 0 && templates.length > 0) {
        depth = templates.pop();
        i++;
        template();
      } else {
        depth--;
        i++;
      }
    } else i++;
  }
  return out.join('');
}

function literalAt(masked, code, quoteIndex) {
  const quote = masked[quoteIndex];
  if (quote !== '"' && quote !== "'") return undefined;
  const end = masked.indexOf(quote, quoteIndex + 1);
  if (end === -1) return undefined;
  return code.slice(quoteIndex + 1, end);
}

function positionOf(code, index) {
  const before = code.slice(0, index);
  let line = 1;
  for (let at = 0; at < before.length; at++) if (before[at] === '\n') line++;
  return { line, column: index - before.lastIndexOf('\n') };
}

/**
 * What obvious direct Node access a run_code program text contains, or undefined.
 * @param code - program source.
 * @returns {{ construct: string, line: number, column: number } | undefined}
 */
export function unconfirmedProgramIssue(code) {
  if (typeof code !== 'string' || code.trim() === '') return undefined;
  const masked = maskSource(code);
  const hits = [];
  const add = (index, construct) => { hits.push({ index, construct }); };
  for (const match of masked.matchAll(/\brequire\s*\(\s*(['"])/gu)) {
    const spec = literalAt(masked, code, match.index + match[0].length - 1);
    if (spec !== undefined && isBuiltin(spec)) add(match.index, 'require() of the Node built-in module "' + spec + '"');
  }
  for (const match of masked.matchAll(/\bfrom\s*(['"])/gu)) {
    const spec = literalAt(masked, code, match.index + match[0].length - 1);
    if (spec !== undefined && isBuiltin(spec)) add(match.index, 'an import of the Node built-in module "' + spec + '"');
  }
  for (const match of masked.matchAll(/\bimport\s*(['"])/gu)) {
    const spec = literalAt(masked, code, match.index + match[0].length - 1);
    if (spec !== undefined && isBuiltin(spec)) add(match.index, 'an import of the Node built-in module "' + spec + '"');
  }
  for (const match of masked.matchAll(/\bimport\s*\(/gu)) {
    let construct = 'a dynamic import()';
    const rest = masked.slice(match.index + match[0].length);
    const gap = rest.length - rest.trimStart().length;
    const quote = rest[gap];
    if (quote === '"' || quote === "'") {
      const spec = literalAt(masked, code, match.index + match[0].length + gap);
      if (spec !== undefined && isBuiltin(spec)) construct = 'a dynamic import() of the Node built-in module "' + spec + '"';
    }
    add(match.index, construct);
  }
  for (const [pattern, construct] of [
    [/(?<![\w$.])eval\s*\(/gu, 'eval()'],
    [/\bnew\s+Function\s*\(/gu, 'new Function'],
    [/(?<![\w$.])Function\s*\(/gu, 'Function()'],
    [/\bprocess\s*(?:\?\.|\.)\s*getBuiltinModule\b/gu, 'process.getBuiltinModule'],
    [/\bprocess\s*(?:\?\.|\.)\s*binding\b/gu, 'process.binding'],
    [/\bfetch\s*\(/gu, 'fetch()'],
  ]) {
    for (const match of masked.matchAll(pattern)) add(match.index, construct);
  }
  if (hits.length === 0) return undefined;
  hits.sort((left, right) => left.index - right.index);
  const first = hits[0];
  return { construct: first.construct, ...positionOf(code, first.index) };
}

/** The refusal reason for a program the lint caught. */
export function runCodeLintRefusal(issue) {
  return 'The task card is not confirmed, so the static lint of the confirmation gate refused this run_code program before it ran: it directly uses '
    + issue.construct + ' at line ' + issue.line + ', column ' + issue.column
    + '. While the card is unconfirmed a run_code program may only call the permitted tools: use tools.read, tools.glob or tools.grep for read-only investigation instead of Node file or process APIs, or ask the user to confirm the task card first. This is a static lint that refuses obvious direct Node access in the program text; it is not a security boundary, indirect or obfuscated code can still get past it, and real enforcement needs the host.';
}
