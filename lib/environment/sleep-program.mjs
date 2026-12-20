// Program source analysis: blank comments and literals, then find pauses longer than the rule allows.
import { MAX_PAUSE_SECONDS, REGEX_FOLLOWS, WATCHDOG_CALLBACK } from './sleep-rules.mjs';

// Shared by both maskers: blank [from, to) in `out` while keeping newlines and every offset.
function blanker(code) {
  const out = code.split('');
  const blank = (from, to) => {
    for (let at = from; at < to && at < out.length; at++) if (out[at] !== '\n') out[at] = ' ';
  };
  return { out, blank };
}

// Blank comments and the text of strings, templates and regular expressions, keeping every offset.
function maskTypeScript(code) {
  const { out, blank } = blanker(code);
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

// Blank Python comments and string text, keeping every offset.
function maskPython(code) {
  const { out, blank } = blanker(code);
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '#') {
      const start = i;
      while (i < code.length && code[i] !== '\n') i++;
      blank(start, i);
    } else if (c === '"' || c === "'") {
      const triple = code.startsWith(c.repeat(3), i);
      const quote = triple ? c.repeat(3) : c;
      const start = i + quote.length;
      i = start;
      while (i < code.length && !code.startsWith(quote, i) && (triple || code[i] !== '\n')) i += code[i] === '\\' ? 2 : 1;
      blank(start, i);
      i += quote.length;
    } else i++;
  }
  return out.join('');
}

// The argument list of the call whose opening parenthesis is at `open`, in masked source.
function callArguments(source, open) {
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      depth--;
      if (depth === 0) {
        args.push(source.slice(start, i).trim());
        return { args: args.filter(arg => arg !== ''), end: i };
      }
    } else if (c === ',' && depth === 1) {
      args.push(source.slice(start, i).trim());
      start = i + 1;
    }
  }
  return undefined;
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

// The value of a number, a named constant or a product of those; undefined when it cannot be read.
function constantValue(text, declaration, depth = 0) {
  if (depth > 3 || typeof text !== 'string' || text === '') return undefined;
  let value = 1;
  for (const factor of text.split('*').map(part => part.trim())) {
    let number;
    if (/^[0-9][0-9_]*(?:\.[0-9_]+)?(?:e[0-9]+)?$/iu.test(factor)) number = Number(factor.replaceAll('_', ''));
    else if (/^[A-Za-z_$][\w$]*$/u.test(factor)) number = constantValue(declaration(factor), declaration, depth + 1);
    if (number === undefined) return undefined;
    value *= number;
  }
  return value;
}

function typeScriptPauseIssue(masked) {
  const limitMs = MAX_PAUSE_SECONDS * 1000;
  const declaration = name => new RegExp(`\\b(?:const|let|var)\\s+${escapeRegExp(name)}\\s*(?::[^=\\n]+)?=\\s*([^;,\\n]+)`, 'u').exec(masked)?.[1];
  const value = text => constantValue(text, declaration);
  const promises = [];
  for (const match of masked.matchAll(/\bnew\s+Promise\b(?:<[^(\n]*>)?\s*\(/gu)) {
    const call = callArguments(masked, match.index + match[0].length - 1);
    if (call) promises.push([match.index, call.end]);
  }
  const inPromise = at => promises.some(([from, to]) => at > from && at < to);
  // A helper that hands a parameter to a timer: every literal at its call sites is that timer's delay.
  const helperDelay = (parameter, at) => {
    const helpers = [...masked.matchAll(/\b(?:(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s*)?\(?\s*([A-Za-z_$][\w$]*)[^\n]*?=>|function\s+([A-Za-z_$][\w$]*)\s*(?:<[^(\n]*>)?\(\s*([A-Za-z_$][\w$]*))/gu)];
    const helper = helpers.filter(found => found.index < at && (found[2] ?? found[4]) === parameter).at(-1);
    const name = helper?.[1] ?? helper?.[3];
    if (name === undefined) return undefined;
    let longest;
    for (const call of masked.matchAll(new RegExp(`(?<![\\w$.])${escapeRegExp(name)}\\s*\\(`, 'gu'))) {
      if (call.index === helper.index + helper[0].indexOf(name)) continue;
      const delay = value(callArguments(masked, call.index + call[0].length - 1)?.args[0]);
      if (delay !== undefined) longest = Math.max(longest ?? 0, delay);
    }
    return longest;
  };
  const aliases = [...masked.matchAll(/\bsetTimeout\s*:\s*([A-Za-z_$][\w$]*)/gu)].map(found => found[1]);
  const timers = ['setTimeout', 'setInterval', ...aliases].map(escapeRegExp).join('|');
  for (const match of masked.matchAll(new RegExp(`(?<![\\w$])(${timers})\\s*\\(`, 'gu'))) {
    const call = callArguments(masked, match.index + match[0].length - 1);
    if (call === undefined) continue;
    const [first, second] = call.args;
    // setTimeout(callback, ms) from the global timers, setTimeout(ms, value) from timers/promises.
    const leading = value(first);
    const promised = leading !== undefined || (call.args.length === 1 && /^[A-Za-z_$][\w$]*$/u.test(first ?? '') && aliases.includes(match[1]));
    if (!promised && !(inPromise(match.index) && !WATCHDOG_CALLBACK.test(first ?? ''))) continue;
    const expression = promised ? first : second;
    const delay = value(expression) ?? (/^[A-Za-z_$][\w$]*$/u.test(expression ?? '') ? helperDelay(expression, match.index) : undefined);
    if (delay !== undefined && delay > limitMs) return `a ${delay} ms ${match[1] === 'setInterval' ? 'setInterval' : 'setTimeout'}`;
  }
  for (const match of masked.matchAll(/\bAtomics\.wait\s*\(/gu)) {
    const args = callArguments(masked, match.index + match[0].length - 1)?.args;
    if (args === undefined) continue;
    if (args.length < 4) return 'Atomics.wait without a timeout';
    const delay = value(args[3]);
    if (delay !== undefined && delay > limitMs) return `a ${delay} ms Atomics.wait`;
  }
  return undefined;
}

function pythonPauseIssue(masked) {
  const declaration = name => new RegExp(`^[ \\t]*${escapeRegExp(name)}\\s*=\\s*([^\\n#]+)`, 'mu').exec(masked)?.[1]?.trim();
  const imported = /^[ \t]*from[ \t]+(?:time|asyncio)[ \t]+import\b[^\n]*\bsleep\b/mu.test(masked);
  for (const match of masked.matchAll(/(?<![\w.])(?:(?:time|asyncio)\.)?sleep\s*\(/gu)) {
    if (!match[0].includes('.') && !imported) continue;
    const seconds = constantValue(callArguments(masked, match.index + match[0].length - 1)?.args[0], declaration);
    if (seconds !== undefined && seconds > MAX_PAUSE_SECONDS) return `a ${seconds} s sleep`;
  }
  return undefined;
}

/**
 * A reason when a run_code program really waits longer than allowed.
 * @param code - program source.
 * @param language - the active PTC runtime's language.
 */
export function programPauseIssue(code, language = 'typescript') {
  return language === 'python' ? pythonPauseIssue(maskPython(code)) : typeScriptPauseIssue(maskTypeScript(code));
}
