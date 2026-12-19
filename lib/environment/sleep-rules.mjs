// Rules shared by the sleep checks: what counts as a pause and how long is too long.
export const MAX_PAUSE_SECONDS = 5;

export const UNIT_SECONDS = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };
export const COMMAND_PREFIXES = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', 'time', 'command', 'builtin', 'exec', 'nohup', 'nice', 'sudo', 'env']);
export const HEREDOC = /^<<-?[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([^\s;&|<>()'"]+))/u;
// PowerShell cmdlets whose script block runs as a background job.
export const JOB_STARTERS = new Set(['start-job', 'start-threadjob']);
export const REGEX_FOLLOWS = /(?:^|[=(,;:!&|?{}[+\-*%<>~^\n]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|yield|await))\s*$/u;
export const WATCHDOG_CALLBACK = /\b(?:reject|rej|abort|kill|cancel|fail)\b|\bthrow\b/u;
