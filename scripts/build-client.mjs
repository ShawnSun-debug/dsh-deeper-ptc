// Build lib/client.js from src/client.
//
// src/client/index.js is the plugin factory. Each `// @client <name>` marker line in it is followed by
// src/client/<name>.js, with its `export` keywords dropped and indented to the marker; lines that start
// inside a multi-line template literal (the stylesheets) keep their text exactly. index.js itself
// wires the modules: every module is a factory that receives what it uses as parameters.
//
// --check fails when lib/client.js is stale, and when a module uses a name declared in the factory's
// closure without receiving it: such a dependency works only by accident of where the text is pasted.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n');

/** For each line, whether it starts inside a template literal (rough lexer: strings, comments, `${}`). */
export function templateLines(source) {
  const inside = [false];
  scan(source, { onNewline: (inTemplate) => inside.push(inTemplate) });
  return inside;
}

/** The source with comments, quoted strings and template text blanked; `${}` expressions stay. */
export function codeOnly(source) {
  const out = source.split('');
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '; };
  scan(source, { onBlank: blank });
  return out.join('');
}

// One lexer state machine: reports each line start's template context and the characters to blank.
function scan(source, { onBlank = () => {}, onNewline = () => {} } = {}) {
  const stack = ['code'];
  const depth = [0];
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\n') { onNewline(stack.includes('template')); continue; }
    if (stack.at(-1) === 'template') {
      if (c === '\\') { onBlank(i, i + 2); i++; continue; }
      if (c === '`') { stack.pop(); continue; }
      if (c === '$' && source[i + 1] === '{') { stack.push('code'); depth.push(0); i++; continue; }
      onBlank(i, i + 1);
      continue;
    }
    if (c === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      const stop = end < 0 ? source.length : end;
      onBlank(i, stop);
      i = stop - 1;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      const end = close < 0 ? source.length : close + 2;
      for (let k = i; k < end; k++) if (source[k] === '\n') onNewline(false);
      onBlank(i, end);
      i = end - 1;
      continue;
    }
    if (c === "'" || c === '"') {
      let k = i + 1;
      while (k < source.length && source[k] !== c && source[k] !== '\n') {
        if (source[k] === '\\') k++;
        k++;
      }
      onBlank(i + 1, k);
      i = k;
      continue;
    }
    if (c === '`') { stack.push('template'); continue; }
    if (c === '{') depth[depth.length - 1]++;
    else if (c === '}') {
      if (depth.at(-1) === 0 && stack.length > 1) { stack.pop(); depth.pop(); } else depth[depth.length - 1]--;
    }
  }
}

export function indent(source, prefix) {
  const inside = templateLines(source);
  return source.split('\n').map((line, index) => (line === '' || inside[index] ? line : prefix + line)).join('\n');
}

/** Names declared at the top of the factory (two-space indent), including destructured wiring results. */
export function closureNames(index) {
  const names = new Set([...index.matchAll(/^ {2}(?:async )?(?:function\*?|const|let|class) ([\w$]+)/gmu)].map(m => m[1]));
  for (const [, list] of index.matchAll(/^ {2}const \{([^}]*)\} = /gmu)) for (const part of list.split(',')) { const name = part.trim().split(/\s*:\s*/u).at(-1); if (name) names.add(name); }
  return names;
}

/** Closure names a module uses without declaring or receiving them. */
export function hiddenDependencies(module, closure) {
  const received = new Set([...module.matchAll(/^export function \w+\(\{([^}]*)\}/gmu)]
    .flatMap(([, list]) => list.split(',').map(part => part.trim().split(/\s*[:=]\s*/u)[0]).filter(Boolean)));
  const own = new Set([...module.matchAll(/(?:function\*?|const|let|var|class) ([\w$]+)/gmu)].map(m => m[1]));
  for (const [, list] of module.matchAll(/(?:const|let) \{([^}]*)\} = /gmu)) for (const part of list.split(',')) { const name = part.trim().split(/\s*[:=]\s*/u).at(-1); if (name) own.add(name); }
  const code = codeOnly(module);
  return [...closure].filter(name => !received.has(name) && !own.has(name)
    && new RegExp(`(?:(?<![\\w$.])|(?<=\\.\\.\\.))${name.replace(/[$]/gu, '\\$')}(?![\\w$])(?!\\s*:(?!:))`, 'u').test(code));
}

export function build() {
  const index = read('src/client/index.js');
  const problems = [];
  const closure = closureNames(index);
  const used = new Set();
  const source = index.replace(/^( *)\/\/ @client ([\w/-]+)\n/gmu, (_marker, prefix, name) => {
    used.add(name);
    // Direct module tests use ESM imports. The bundle already includes each factory
    // at its marker, so omit only imports whose declaration exists in the bundle:
    // a function declaration is hoisted to any marker, a binding needs an earlier one.
    const module = read(`src/client/${name}.js`).replace(
      /^import \{ (\w+) \} from '\.\/([\w/-]+)\.js';\n/gmu,
      (_, factory, file) => {
        let declaration;
        try { declaration = read(`src/client/${file}.js`); } catch { declaration = ''; }
        const exported = declaration.match(new RegExp(`^export (function|const|let|class) ${factory}\\b`, 'mu'))?.[1];
        if (!exported || file === name || (exported !== 'function' && !used.has(file))) {
          problems.push(`${name}: missing ${exported === 'function' ? '' : 'preceding '}factory ${factory} in ${file}`);
        }
        return '';
      });

    const hidden = hiddenDependencies(module, closure);
    if (hidden.length) problems.push(`src/client/${name}.js uses ${hidden.join(', ')} from index.js without receiving it`);
    return indent(module.replace(/^export /gmu, '').trimEnd(), prefix) + '\n';
  });
  const walk = (dir, prefix) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name;
    if (entry.isDirectory()) return walk(new URL(entry.name + '/', dir), path + '/');
    return [path];
  });
  for (const file of walk(new URL('src/client/', root), '')) {
    const name = file.replace(/\.js$/u, '');
    if (file.endsWith('.js') && name !== 'index' && !used.has(name)) problems.push(`src/client/${file} has no // @client ${name} marker in index.js`);
  }
  return { bundle: '// Generated by npm run build:client from src/client.\n' + slim(source), problems };
}

// Formatting only: strip leading indentation and blank code lines outside template literals.
function slim(source) {
  const inside = templateLines(source);
  const lines = source.split('\n');
  return lines.map((line, index) => (inside[index] ? line : line.replace(/^[ \t]+/u, '')))
    .filter((line, index) => inside[index] || line !== '').join('\n');
}

if (process.argv[1]?.endsWith('build-client.mjs')) {
  const { bundle, problems } = build();
  if (process.argv.includes('--check')) {
    if (read('lib/client.js') !== bundle) throw new Error('Client bundle is stale. Run npm run build:client.');
    if (problems.length) throw new Error(problems.join('\n'));
  } else {
    writeFileSync(new URL('lib/client.js', root), bundle);
    for (const line of problems) console.warn(line);
  }
}
