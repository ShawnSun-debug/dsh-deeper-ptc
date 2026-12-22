// The Node capabilities a run_code program uses that change something outside the conversation.
//
// A run_code program is a tool call, but the code inside it is not: nested tool calls pass the task
// gate one by one, while `import('node:fs')` or `spawn(...)` never becomes a tool call. Before the
// task card is confirmed (and while the user's hold or stop lasts) those programs are refused, the
// way a write tool is (lib/interaction/unconfirmed-policy.mjs, lib/tasks/task-gate.mjs).
//
// A heuristic reading of the source, not a parser: a mention in a comment or a string also counts,
// and the model can rewrite the program without the mention. It never refuses a program that only
// calls tools (await tools.read(...)) or computes.

const MODULES = 'fs|fs/promises|child_process|worker_threads|net|http|https|dgram|tls';
// Any of the three ways a module is named: require('fs'), import x from 'fs', import('fs'). The
// quote class is written as escapes so the pattern itself needs no template literal.
const MODULE = new RegExp(`(?:\\bfrom\\s*|\\brequire\\s*\\(\\s*|\\bimport\\s*\\(\\s*)['"\\x60](?:node:)?(?:${MODULES})['"\\x60]`, 'u');

/** Why the program may not run now, or undefined when it changes nothing by itself. */
export function programSideEffectIssue(code) {
  if (typeof code !== 'string' || code === '') return undefined;
  const module = MODULE.exec(code);
  if (module) return `it imports ${module[1]}`;
  if (/\bnew\s+Function\s*\(/u.test(code)) return 'it builds code with new Function';
  if (/\beval\s*\(/u.test(code)) return 'it calls eval';
  if (/\bimport\s*\(/u.test(code)) return 'it loads a module dynamically';
  return undefined;
}
