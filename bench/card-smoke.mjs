// Card smokes against a running virtual DSH: a display card and a question card (the two kinds of the one
// card tool), or all four features that write plugin records (ui_card, its question kind, the task card,
// the project cards).
//
//   node bench/card-smoke.mjs --url <virtual DSH url> [--kinds basic|all] [--out <file.json>] [--wait 240]
//
// It reads the session's own transcript and fails when any line says something is not ready, which is
// what a host whose plugin-record writer moved says instead of storing a record. Only calls that came
// back without an error count: a refused call is a failure even though the tool name appears on a line.
// The question asks for two options because the host's schema accepts 2-8 of them.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chat, connect, transcript } from '../lib/creative/virtual-client.mjs';

export const CARD_MESSAGE = [
  '只做两件事，做完就停，不要做别的：',
  '1) 用 ui_card 发一张展示卡（id 用 smoke-display），内容随意，比如一个 title 块；',
  '2) 用 ui_card（kind: "question"）问一个问题（id 用 smoke-question），带两个选项：value=ok、label=OK，和 value=cancel、label=取消。',
  '两次调用都要真的执行，不要用文字代替。',
].join('\n');

export const ALL_KINDS_MESSAGE = [
  '这是一个通道检查，严格按这个顺序做，做完就停，不要做别的：',
  '1) 用 ui_card 发一张展示卡（id 用 smoke-display），内容随意；',
  '2) 用 project_cards action=setup status=guiding 记一条项目设置问题；',
  '3) 用 task action=file 立一张任务卡（一个小目标，引这条消息的原话），再用 task action=propose 发出去。',
  '四步都要真的执行，不要用文字代替，也不要跳过任何一步。最后一步会等你确认，那是预期的。',
].join('\n');

const KIND_OF_TOOL = { ui_card: 'conversationCards', 'ui_card:question': 'questionCards', task: 'taskSystem', project_cards: 'projectCards' };
// A question card is checked by the basic smoke: it holds the turn, so it cannot share one with the task
// card (which also waits). The all-kinds message therefore posts the three that can precede it.
const ALL_KINDS = ['ui_card', 'project_cards', 'task'];
const QUESTION_CALL = /^\[sdk call\] ui_card\b.*"kind"\s*:\s*"question"/u;

/** Post the requested card kinds in one conversation and report whether any was refused. */
export async function cardSmoke({ url, kinds = 'basic', message, waitSeconds = 240 }) {
  const chosen = message ?? (kinds === 'all' ? ALL_KINDS_MESSAGE : CARD_MESSAGE);
  const wanted = kinds === 'all' ? ALL_KINDS : ['ui_card', 'ui_card:question'];
  const client = await connect(url);
  const result = await chat(client, { message: chosen, preset: 'deeper-ptc', waitSeconds });
  const page = await transcript(client, result.session, 400);
  const lines = page.lines;
  const linesFor = name => name === 'ui_card:question' ? lines.filter(line => QUESTION_CALL.test(line)) : lines.filter(line => line.startsWith(`[sdk call] ${name}`));
  const calls = name => linesFor(name).length;
  const succeeded = name => linesFor(name).filter(line => !line.includes('→ error')).length;
  const kindsReport = Object.fromEntries(wanted.map(name => [name, { calls: calls(name), ok: succeeded(name), feature: KIND_OF_TOOL[name] ?? null }]));
  const notReady = lines.filter(line => /not ready/iu.test(line));
  return {
    session: result.session,
    outcome: result.outcome,
    kinds,
    kindsReport,
    cardNotReady: notReady.length,
    ok: wanted.every(name => kindsReport[name].ok > 0) && notReady.length === 0,
    lines,
  };
}

function parseArgs(argv) {
  const options = { wait: 240, kinds: 'basic' };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--url') options.url = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--wait') options.wait = Number(value());
    else if (arg === '--kinds') options.kinds = value();
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.url) throw new Error('--url is required');
  if (!['basic', 'all'].includes(options.kinds)) throw new Error('--kinds is basic or all');
  return options;
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === entry) {
  const options = parseArgs(process.argv.slice(2));
  const report = await cardSmoke({ url: options.url, kinds: options.kinds, waitSeconds: options.wait });
  if (options.out) writeFileSync(options.out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, lines: undefined }, null, 1));
}
