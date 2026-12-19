// Shell source analysis: simple commands and the foreground pause each one starts.
import { UNIT_SECONDS, COMMAND_PREFIXES, HEREDOC, JOB_STARTERS } from './sleep-rules.mjs';

function powerShellCommand(words) {
  const first = words[0] ?? '';
  const assignment = /^\$[\w:]+(=.*)?$/u.exec(first);
  if (!assignment) return first;
  const operator = assignment[1] ?? words[1];
  if (!operator?.startsWith('=')) return first;
  return operator.slice(1) || words[assignment[1] === undefined ? 2 : 1] || '';
}

// Split shell source into simple commands, each `{ words, background }`. Quoted text stays inside one word,
// comments and heredoc bodies disappear, and command substitutions become commands of their own.
function shellCommands(source, dialect) {
  const commands = [];
  const posix = dialect === 'posix';
  let words = [];
  let word;
  let heredocs = [];
  let i = 0;
  const append = text => { word = (word ?? '') + text; };
  const endWord = () => {
    if (word !== undefined) words.push(word);
    word = undefined;
  };
  const endCommand = (background = false) => {
    endWord();
    if (words.length > 0) commands.push({ words, background });
    words = [];
  };
  const closing = (open, close) => {
    const opener = { ')': '(', '}': '{' }[close];
    const jobBlock = !posix && close === '}';
    let depth = 1;
    let quote;
    for (let at = open; at < source.length; at++) {
      const c = source[at];
      if (quote !== undefined) {
        if (c === (posix ? '\\' : '`') && quote === '"') at++;
        else if (c === quote) quote = undefined;
      } else if (c === (posix ? '\\' : '`')) at++;
      else if (jobBlock && c === '<' && source[at + 1] === '#') {
        const end = source.indexOf('#>', at + 2);
        if (end === -1) return source.length;
        at = end + 1;
      } else if (jobBlock && c === '#' && /[\s;({)}|&]/u.test(source[at - 1] ?? '')) {
        const end = source.indexOf('\n', at + 1);
        if (end === -1) return source.length;
        at = end;
      } else if (jobBlock && c === '@' && /^["']\r?\n/u.test(source.slice(at + 1, at + 4))) {
        const end = source.indexOf(`\n${source[at + 1]}@`, at + 2);
        if (end === -1) return source.length;
        at = end + 2;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === opener) depth++;
      else if (c === close && --depth === 0) return at;
    }
    return source.length;
  };
  const substitute = (start, end) => commands.push(...shellCommands(source.slice(start, end), dialect));
  const doubleQuoted = () => {
    for (i++; i < source.length && source[i] !== '"'; i++) {
      const c = source[i];
      if (c === (posix ? '\\' : '`') && i + 1 < source.length) append(source[++i]);
      else if (c === '$' && source[i + 1] === '(') {
        const end = closing(i + 2, ')');
        substitute(i + 2, end);
        i = end;
      } else if (c === '`' && posix) {
        const end = closing(i + 1, '`');
        substitute(i + 1, end);
        i = end;
      } else append(c);
    }
    i++;
  };
  while (i < source.length) {
    const c = source[i];
    const rest = source.slice(i, i + 2);
    if (c === '\n') {
      endCommand();
      i++;
      for (const terminator of heredocs) {
        while (i < source.length) {
          let end = source.indexOf('\n', i);
          if (end === -1) end = source.length;
          const line = source.slice(i, end);
          i = end + 1;
          if (line.replace(/^\t+/u, '').trimEnd() === terminator) break;
        }
      }
      heredocs = [];
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
      i++;
    } else if (word === undefined && c === '#') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (!posix && rest === '<#') {
      const end = source.indexOf('#>', i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (!posix && (rest === "@'" || rest === '@"')) {
      const end = source.indexOf(`\n${rest[1]}@`, i + 2);
      append(source.slice(i + 2, end === -1 ? source.length : end));
      i = end === -1 ? source.length : end + 3;
    } else if (posix && rest === '<<' && source[i + 2] !== '<') {
      const match = HEREDOC.exec(source.slice(i));
      if (match) heredocs.push(match[1] ?? match[2] ?? match[3]);
      i += match?.[0].length ?? 2;
    } else if (c === '\\' && posix) {
      append(source[i + 1] ?? '');
      i += 2;
    } else if (c === '`' && !posix) {
      append(source[i + 1] ?? '');
      i += 2;
    } else if (c === '`') {
      const end = closing(i + 1, '`');
      substitute(i + 1, end);
      i = end + 1;
    } else if (c === "'") {
      let end = source.indexOf("'", i + 1);
      while (!posix && end !== -1 && source[end + 1] === "'") end = source.indexOf("'", end + 2);
      append(source.slice(i + 1, end === -1 ? source.length : end));
      i = end === -1 ? source.length : end + 1;
    } else if (c === '"') {
      append('');
      doubleQuoted();
    } else if (rest === '$(') {
      const end = closing(i + 2, ')');
      substitute(i + 2, end);
      append('');
      i = end + 1;
    } else if (c === '&' && (source[i + 1] === '>' || source[i - 1] === '>' || source[i - 1] === '<')) {
      append(c);
      i++;
    } else if (c === '&' && rest !== '&&' && source[i - 1] !== '&') {
      endCommand(true);
      i++;
    } else if (c === ';' || c === '|' || c === '&' || c === '(' || c === ')') {
      endCommand();
      i++;
    } else if (c === '{' && word === undefined && !posix && JOB_STARTERS.has(commandName(powerShellCommand(words)))) {
      // `Start-Job { Start-Sleep 60 }`: the block is the job's body, so nothing in it holds the foreground.
      const end = closing(i + 1, '}');
      if (end === source.length) {
        endCommand();
        i++;
      } else i = end + 1;
    } else if ((c === '{' || c === '}') && word === undefined) {
      endCommand();
      i++;
    } else {
      append(c);
      i++;
    }
  }
  endCommand();
  return commands;
}

// `sleep 2m 30s`, `sleep infinity`, `sleep -s 30`, `Start-Sleep -Milliseconds:500`.
function sleepSeconds(args) {
  let total = 0;
  for (let index = 0; index < args.length; index++) {
    const flag = /^-(\w+)(?::(.*))?$/u.exec(args[index]);
    if (flag) {
      const name = flag[1].toLowerCase();
      if (!/^(?:s|se|sec|seco|secon|second|seconds|m|mi|mil|mill|milli|millis|millise|milliseco|millisecon|millisecond|milliseconds)$/u.test(name)) return total;
      const value = Number(flag[2] ?? args[++index]);
      if (!Number.isNaN(value)) total += name.startsWith('m') ? value / 1000 : value;
      continue;
    }
    if (args[index] === 'infinity') return Infinity;
    const match = /^([0-9]*\.?[0-9]+)([smhd]?)$/u.exec(args[index]);
    if (match) total += Number(match[1]) * UNIT_SECONDS[match[2]];
  }
  return total;
}

function commandName(word) {
  return word.replace(/^.*[\\/]/u, '').replace(/\.exe$/iu, '').toLowerCase();
}

// The longest pause one simple command starts in the foreground, looking through shells and wrappers.
function commandPause(words, dialect) {
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (/^[A-Za-z_]\w*=/u.test(word) || COMMAND_PREFIXES.has(word) || (index > 0 && word.startsWith('-') && COMMAND_PREFIXES.has(words[index - 1]))) index++;
    else break;
  }
  const name = commandName(words[index] ?? '');
  const args = words.slice(index + 1);
  if (name === 'sleep' || name === 'start-sleep') return sleepSeconds(args);
  if (name === 'timeout' && args[0]?.toLowerCase() === '/t') {
    const seconds = Number(args[1]);
    return Number.isNaN(seconds) ? 0 : seconds < 0 ? Infinity : seconds;
  }
  if (['bash', 'sh', 'zsh', 'dash', 'ksh'].includes(name)) {
    const script = args.findIndex(arg => /^-[a-z]*c$/u.test(arg));
    return script === -1 ? 0 : shellPauseSeconds(args[script + 1] ?? '', 'posix');
  }
  if (name === 'pwsh' || name === 'powershell') {
    const script = args.findIndex(arg => /^-c(?:o(?:m(?:m(?:a(?:n(?:d)?)?)?)?)?)?$/iu.test(arg));
    return script === -1 ? 0 : shellPauseSeconds(args.slice(script + 1).join(' '), 'powershell');
  }
  if (name === 'cmd') {
    const script = args.findIndex(arg => /^\/[ck]$/iu.test(arg));
    return script === -1 ? 0 : shellPauseSeconds(args.slice(script + 1).join(' '), 'powershell');
  }
  if (name === 'wsl') {
    let at = 0;
    while (at < args.length && args[at].startsWith('-')) {
      const flag = args[at].toLowerCase();
      if (flag === '--' || flag === '-e' || flag === '--exec') {
        at++;
        break;
      }
      at += ['-d', '--distribution', '-u', '--user', '--cd'].includes(flag) ? 2 : 1;
    }
    return commandPause(args.slice(at), 'posix');
  }
  return 0;
}

/**
 * Longest foreground pause a command starts, in seconds; 0 when there is none.
 * @param command - shell source.
 * @param dialect - `posix` for bash and zsh, `powershell` for PowerShell, whose quoting differs.
 */
export function shellPauseSeconds(command, dialect = 'posix') {
  let longest = 0;
  for (const { words, background } of shellCommands(command, dialect)) {
    if (!background) longest = Math.max(longest, commandPause(words, dialect));
  }
  return longest;
}
