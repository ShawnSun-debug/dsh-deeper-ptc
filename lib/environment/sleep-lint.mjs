// Static checks for waiting written into commands or run_code programs. Only a real pause counts: text in
// strings, comments and arguments is not one. A pause whose length cannot be read is allowed, because the
// runtime still bounds it: foreground commands move to the background and programs have a deadline.
// This is a heuristic reading of the source, not a parser: when in doubt it allows.
export { MAX_PAUSE_SECONDS } from './sleep-rules.mjs';
export { shellPauseSeconds } from './sleep-shell.mjs';
export { programPauseIssue } from './sleep-program.mjs';
