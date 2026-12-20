// T26: while the task card is unconfirmed the confirmation gate statically refuses run_code
// programs that obviously reach for Node directly. The lint guards against mistakes; it is not
// a security boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TASK_EVENT, blankTask, foldTask, records } from '../lib/tasks/task-state.mjs';
import { PENDING, installConfirmGate } from '../lib/tasks/task-gate.mjs';
import { unconfirmedProgramIssue } from '../lib/tasks/run-code-lint.mjs';

const session = { id: 's1', header: { agentPreset: 'deeper-ptc' } };
const GOALS = [
  { id: 'G1', section: 'goal', text: 'Fix the importer' },
  { id: 'A1', section: 'acceptance', text: 'The tests pass' },
];
const NEXT = { G: 2, C: 1, A: 2, K: 1 };

function log() {
  let seq = 0;
  let state = blankTask();
  const push = data => { seq += 1; state = foldTask(state, { ...data, seq }); return seq; };
  return {
    record: record => push({ type: TASK_EVENT, data: record }),
    say: text => push({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: 'r' + seq } } }),
    state: () => state,
  };
}
function pendingState() {
  const l = log();
  l.say('Fix the importer.');
  l.record(records.draft({ items: GOALS, next: NEXT }, []));
  return l.state();
}
function confirmedState() {
  const l = log();
  l.record(records.confirm(GOALS, 'new'));
  return l.state();
}

// The tool pre-execute decision point of the confirmation gate, with a fixed task state.
function gate(state) {
  const listeners = new Map();
  const ctx = { on: (name, fn) => { listeners.set(name, fn); return () => {}; } };
  installConfirmGate(ctx, { applies: () => true, tasks: { api: { enabled: () => true, read: () => state } } });
  const pre = listeners.get('tools/pre-execute');
  return (name, args = {}) => pre({ name, arguments: args, agent: { session } }, () => ({ kind: 'allow' }));
}

test('unconfirmed run_code programs with obvious direct Node access are denied before they run', () => {
  const at = gate(pendingState());
  const cases = [
    ['import fs from "node:fs"; return fs.readFileSync("x", "utf8")', 'node:fs'],
    ['const { readFileSync } = require("fs"); return readFileSync("x", "utf8")', 'require() of the Node built-in module "fs"'],
    ['import { spawn } from "node:child_process"; return spawn("x")', 'node:child_process'],
    ['const { workerData } = require("node:worker_threads"); return workerData', 'node:worker_threads'],
    ['const net = await import("net"); return net', 'dynamic import() of the Node built-in module "net"'],
    ['const anyModule = await import(somewhere); return anyModule', 'dynamic import()'],
    ['return eval("1 + 1")', 'eval()'],
    ['return new Function("return 1")()', 'new Function'],
    ['return process.getBuiltinModule("fs")', 'process.getBuiltinModule'],
    ['return process?.getBuiltinModule("fs")', 'process.getBuiltinModule'],
    ['return process.binding("fs")', 'process.binding'],
    ['return fetch("http://127.0.0.1:1")', 'fetch()'],
    ['export * from "node:os"; return 1', 'node:os'],
  ];
  for (const [code, construct] of cases) {
    const decision = at('run_code', { code, description: 'x' });
    assert.equal(decision.kind, 'deny', code + ' must be denied');
    assert.notEqual(decision.reason, PENDING, 'the reason is the lint refusal, not the generic gate text');
    assert.ok(decision.reason.includes(construct), 'reason names the hit (' + construct + '): ' + decision.reason);
    assert.match(decision.reason, /static lint/u, 'it says this is a static lint');
    assert.match(decision.reason, /not a security boundary/u, 'it does not present the lint as a security boundary');
    assert.match(decision.reason, /tools\.read, tools\.glob or tools\.grep/u, 'it points at permitted tools');
    assert.match(decision.reason, /confirm the task card/u, 'or at confirming the task card');
  }
});

test('permitted tool-only programs pass while the card is unconfirmed', () => {
  const at = gate(pendingState());
  for (const code of [
    'const a = await tools.read({ file_path: "README.md" }); return a',
    'return await tools.glob({ pattern: "lib/**/*.mjs" })',
    'return await tools.grep({ pattern: "node:fs", path: "lib" })',
    'return 1',
    'const results = await Promise.all([tools.read({ file_path: "x" }), tools.grep({ pattern: "y" })]); return results.length',
  ]) assert.equal(at('run_code', { code }).kind, 'allow', code);
  assert.equal(at('run_code', {}).kind, 'allow', 'non-string code goes on to the runtime');
  assert.equal(at('run_code', { code: 42 }).kind, 'allow');
  assert.equal(at('read', { file_path: 'node:fs' }).kind, 'allow', 'other tools are not text-scanned');
});

test('words inside comments, strings, templates and regular expressions do not trigger the lint', () => {
  const at = gate(pendingState());
  for (const code of [
    '// require("node:fs") and eval() are what we avoid\nreturn 1',
    '/* import fs from "node:fs"; new Function("x") */\nreturn 1',
    'const message = "use require(\'node:fs\') or eval() never"; return message',
    'const t = `eval("x") and fetch( and require("fs")`; return t',
    'const r = /eval\\(|fetch\\(/; return r.test("eval(")',
    'const s = "import(\\"node:fs\\")"; return s',
  ]) assert.equal(at('run_code', { code }).kind, 'allow', code);
});

test('the same program is allowed once the task card is confirmed', () => {
  const at = gate(confirmedState());
  for (const code of [
    'import { readFileSync } from "node:fs"; return readFileSync("x", "utf8")',
    'const cp = require("node:child_process"); return cp.execSync("echo hi")',
    'return await import("node:worker_threads")',
    'return eval("1 + 1")',
    'return fetch("http://127.0.0.1:1")',
  ]) assert.equal(at('run_code', { code }).kind, 'allow', code);
  assert.equal(at('write', { file_path: 'x', content: 'x' }).kind, 'allow', 'other tools keep their decisions');
});

test('unconfirmedProgramIssue reports the construct and position, and ignores masked text', () => {
  const issue = unconfirmedProgramIssue('const x = 1;\n  import fs from "node:fs";\nreturn fs');
  assert.deepEqual(issue, { construct: 'an import of the Node built-in module "node:fs"', line: 2, column: 13 });
  const nested = unconfirmedProgramIssue('// harmless\nconst a = "eval(";\nconst b = eval("1")');
  assert.equal(nested.construct, 'eval()');
  assert.equal(nested.line, 3);
  for (const code of ['', '   ', 'const x = 1', 'const s = "require(\\"fs\\")"']) assert.equal(unconfirmedProgramIssue(code), undefined, code);
  assert.equal(unconfirmedProgramIssue(undefined), undefined);
});
