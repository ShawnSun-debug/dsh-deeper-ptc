// T25: the unconfirmed refusal text and both READMEs name the run_code boundary: the entry is
// allowed because every tool call inside it is checked again, Node file/process APIs are not tool
// calls and stay forbidden as a rule for the model, and real enforcement needs host cooperation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PENDING, refusalFor } from '../lib/tasks/task-gate.mjs';
import { TASK_EVENT, blankTask, foldTask, records } from '../lib/tasks/task-state.mjs';
import * as policy from '../lib/interaction/unconfirmed-policy.mjs';

const { CARD_ASK, PRE_CARD, READ_ONLY, REFUSED, toolNamesOf, unconfirmedAccess, isAllowedUnconfirmed } = policy;

function pendingState() {
  let seq = 0;
  let state = blankTask();
  seq += 1;
  state = foldTask(state, { type: TASK_EVENT, seq, data: records.draft({ items: [{ id: 'G1', section: 'goal', text: 'x' }], next: { G: 2, C: 1, A: 2, K: 1 } }, []) });
  return state;
}

test('the exported run_code boundary names the entry, the Node API ban and what the gate cannot see', () => {
  const boundary = policy.RUN_CODE_BOUNDARY;
  assert.equal(typeof boundary, 'string', 'the policy exports the run_code boundary text');
  assert.match(boundary, /`run_code`/u, 'it names run_code');
  assert.match(boundary, /entry that calls tools/u, 'run_code is allowed only as the tool-calling entry');
  assert.match(boundary, /checked again/u, 'every tool call inside the program is checked again');
  assert.match(boundary, /Node file and process APIs/u, 'Node file and process APIs are named');
  assert.match(boundary, /node:fs/u);
  assert.match(boundary, /node:child_process/u);
  assert.match(boundary, /still forbidden/u, 'the Node APIs stay forbidden inside a program');
  assert.match(boundary, /statically rejects/u, 'obvious direct Node access is statically rejected while unconfirmed');
  assert.match(boundary, /static lint of the program text/u, 'that check is a static lint of the program text');
  assert.match(boundary, /not a security boundary/u, 'the lint is not called a security boundary');
  assert.match(boundary, /can still get past it/u, 'the lint can be bypassed');
  assert.match(boundary, /cannot intercept Node calls/u, 'the gate cannot stop Node calls made by a program');
  assert.match(boundary, /rule the model/u, 'that part is kept by the model, not enforced by the plugin');
  assert.match(boundary, /Real enforcement needs the host/u, 'real enforcement needs the host');
  assert.match(boundary, /deny program access to files and processes/u, 'the host must deny program file and process access');
  assert.match(boundary, /not allow `run_code`/u, 'or refuse run_code while the card is unconfirmed');
  const denial = refusalFor(pendingState(), { name: 'write' });
  assert.ok(denial.includes(boundary), 'the refusal for a blocked tool carries the exported boundary text');
  assert.equal(refusalFor(pendingState()), PENDING, 'without a tool name the compact PENDING text is returned');
  assert.ok(PENDING.length <= 600, 'PENDING stays inside the prompt lint budget');
});

test('the unconfirmed whitelist and refusal decisions do not move', () => {
  assert.equal(unconfirmedAccess('run_code', { code: 'return 1' }), READ_ONLY, 'run_code is still the allowed entry');
  assert.equal(isAllowedUnconfirmed('run_code', { code: 'return 1' }), true);
  assert.ok(toolNamesOf(READ_ONLY).includes('run_code'));
  assert.equal(unconfirmedAccess('ui_card', { kind: 'question', title: 'Q' }), CARD_ASK);
  assert.equal(unconfirmedAccess('board', { action: 'list' }), READ_ONLY);
  assert.equal(unconfirmedAccess('board', { action: 'claim', id: 'T1' }), PRE_CARD, 'claim stays available before the card');
  assert.equal(unconfirmedAccess('board', { action: 'post', title: 'T' }), REFUSED);
  assert.equal(unconfirmedAccess('board', { action: 'delete', id: 'T1', rev: 1 }), REFUSED);
  assert.equal(unconfirmedAccess('task', { action: 'file' }), CARD_ASK);
  assert.equal(unconfirmedAccess('task', { action: 'assign' }), REFUSED);
  assert.equal(unconfirmedAccess('task', { action: 'sleep' }), REFUSED);
  assert.equal(unconfirmedAccess('task', { action: 'complete', verdicts: [{ id: 'G1', pass: true }] }), REFUSED);
  for (const name of ['read', 'glob', 'grep', 'skill', 'timeline_read', 'timeline_pull', 'context']) {
    assert.equal(isAllowedUnconfirmed(name, { op: 'list' }), true, name);
  }
  for (const name of ['pwsh', 'bash', 'zsh', 'fl_bash', 'write', 'edit', 'apply_patch', 'subagent', 'timeline_tree', 'present', 'job_kill']) {
    assert.equal(unconfirmedAccess(name, {}), REFUSED, name);
    assert.equal(isAllowedUnconfirmed(name, {}), false, name);
  }
  assert.equal(unconfirmedAccess('never_heard_of_it', {}), REFUSED, 'unknown tools are refused by default');
});

test('both READMEs state the run_code boundary and the host-side enforcement it needs', () => {
  const readme = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const en = readme('README.md');
  assert.match(en, /`run_code`[^\n]*entry that calls tools/u, 'English README: run_code is allowed only as the tool-calling entry');
  assert.match(en, /statically rejects a `run_code` program whose text obviously reaches for Node directly/u, 'English README: obvious direct Node access is statically rejected');
  assert.match(en, /static lint, not a security boundary/u, 'English README: the lint is not a security boundary');
  assert.match(en, /can still get past it/u, 'English README: bypasses are still possible');
  assert.match(en, /Node file and process APIs[^\n]*still forbidden/u, 'English README: Node APIs stay forbidden');
  assert.match(en, /cannot intercept them/u, 'English README: the plugin cannot stop Node calls from a program');
  assert.match(en, /rule for the model, not a lock/u, 'English README: this part rests on the model, not enforcement');
  assert.match(en, /Real enforcement needs the host/u, 'English README: real enforcement needs the host');
  assert.match(en, /deny program access to files and processes/u, 'English README: host denies program file and process access');
  assert.match(en, /not allow `run_code`/u, 'English README: or the host does not allow run_code');
  const zh = readme('README.zh.md');
  assert.match(zh, /`run_code`[^\n]*调用工具的入口/u, '中文 README：run_code 只是调用工具的入口');
  assert.match(zh, /对 `run_code` 的程序文本做静态检查/u, '中文 README：对 run_code 程序文本做静态检查');
  assert.match(zh, /这只是静态 lint，不是安全边界/u, '中文 README：静态检查不是安全边界');
  assert.match(zh, /仍可能绕过/u, '中文 README：绕过仍然可能');
  assert.match(zh, /Node 文件与进程 API[^\n]*仍然禁止/u, '中文 README：Node 文件与进程 API 仍然禁止');
  assert.match(zh, /拦不住它们/u, '中文 README：插件拦不住程序里的 Node 调用');
  assert.match(zh, /靠模型守规则，不是一把锁/u, '中文 README：这一条靠模型守规则');
  assert.match(zh, /真正的强制需要宿主配合/u, '中文 README：真正的强制需要宿主配合');
  assert.match(zh, /禁止程序访问文件与进程/u, '中文 README：宿主禁止程序访问文件与进程');
  assert.match(zh, /不放行 `run_code`/u, '中文 README：或者不放行 run_code');
});
