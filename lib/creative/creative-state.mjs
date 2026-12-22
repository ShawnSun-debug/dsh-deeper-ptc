// Per-conversation deep creative mode.
//
// The creative row lives in every Deeper PTC preset so turning the mode on or off never rebuilds the
// preset tree. This layer owns the conversation flag; the tool catalog hides the row's tools and the
// tool policy refuses them until the conversation opts in.

import { isSubagentSession } from '../interaction/subagent-interaction.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { NO_SESSION, WRONG_MODE } from '../cards/model-view.mjs';
import { sessionRecords, registerProjection } from '../core/layer.mjs';
import { registerPanelCommand } from '../core/command-bridge.mjs';

export const CREATIVE_KEY = 'deepPtcCreative';
export const CREATIVE_EVENT = 'plugin:dsh-deeper-ptc/creative';
export const CREATIVE_COMMAND = 'deeper-ptc-creative';
const ROOT = Symbol.for('dsh-deeper-ptc/creative');
const CREATIVE_TOOL = /^cordis_/u;
const ATTEMPTS = 4;
const BACKOFF_MS = 120;

/** The tool row the creative preset adds; it is the only row Deeper PTC does not already carry. */
export function isCreativeTool(name) {
  return typeof name === 'string' && CREATIVE_TOOL.test(name);
}

export function blankCreative(subagent = false) {
  return { v: 1, on: false, subagent: subagent === true };
}

export function parseCreative(value) {
  if (!value || value.v !== 1 || typeof value.on !== 'boolean') throw new Error('Invalid Deeper PTC creative state');
  return { v: 1, on: value.on, subagent: value.subagent === true };
}

export function foldCreative(state, event) {
  if (event.type !== CREATIVE_EVENT || event.ignorable !== true) return state;
  try {
    const next = parseCreative(event.data);
    // The flag belongs to the conversation and only an explicit on/off event changes it; the
    // subagent marker is set by init and stays put.
    return { ...state, on: next.on };
  } catch { return state; }
}

/** Whether the conversation opted in. A missing layer means off, never an error. */
export function creativeOn(session) {
  const handle = globalThis[ROOT];
  return handle?.read?.(session)?.on === true;
}

/** Whether this conversation is a subagent conversation, where the switch is not offered. */
export function creativeSubagent(session) {
  const handle = globalThis[ROOT];
  return handle?.read?.(session)?.subagent === true;
}

export function creativeReady() {
  return globalThis[ROOT] !== undefined;
}

/**
 * Install the profile-level projection and command. installRoot(ctx, records, options) is the test
 * seam: records appends the event, options tunes the registration retry.
 */
export async function installRoot(ctx, records = sessionRecords, options = {}) {
  const append = await records();
  const projection = await registerWithRetry(ctx, options);
  const handle = { projection, read: session => projection.stateOf(session) ?? blankCreative() };
  globalThis[ROOT] = handle;
  ctx.effect(() => () => {
    projection.dispose();
    if (globalThis[ROOT] === handle) delete globalThis[ROOT];
  });
  registerPanelCommand(ctx, { name: CREATIVE_COMMAND, recordInput: false,
    description: '深度创造模式：on / off / status 直接切换 / Toggle deep creative mode in this conversation',
    handler: request => runCommand(ctx, request, projection, append) });
  return handle;
}

function registerWithRetry(ctx, options) {
  return registerProjection(ctx, {
    key: CREATIVE_KEY, stateVersion: 1,
    stateSchema: { parse: parseCreative },
    init: header => blankCreative(isSubagentSession({ header })),
    apply: foldCreative,
    wire: { viewSchema: { parse: parseCreative }, view: state => state, summary: false },
  }, {
    attempts: Number.isSafeInteger(options.attempts) && options.attempts > 0 ? options.attempts : ATTEMPTS,
    backoffMs: Number.isSafeInteger(options.backoffMs) && options.backoffMs >= 0 ? options.backoffMs : BACKOFF_MS,
    dispose: false,
  });
}

const ACTIONS = new Map([
  ['on', 'on'], ['off', 'off'], ['status', 'status'], ['toggle', 'toggle'],
  ['开', 'on'], ['关', 'off'], ['状态', 'status'], ['切换', 'toggle'],
]);
const USAGE = 'Usage: /deeper-ptc-creative on|off|status|toggle. No argument shows the current state. / 用法：on、off、status、toggle；不写参数则查看当前状态。';

/** Plain words as well as the JSON body the side panel sends. */
function parseAction(rawInput) {
  const raw = String(rawInput ?? '').trim();
  if (raw === '') return 'status';
  if (raw.startsWith('{')) {
    try {
      const body = JSON.parse(raw);
      const action = body?.action;
      if (action === undefined) return 'status';
      if (typeof action !== 'string') return null;
      return ACTIONS.get(action.trim().toLowerCase()) ?? null;
    } catch { return null; }
  }
  const [word] = raw.split(/\s+/u);
  return ACTIONS.get(String(word).toLowerCase()) ?? null;
}

function runCommand(ctx, request, projection, append) {
  const session = request?.agent?.session;
  if (!session) return { kind: 'error', text: NO_SESSION };
  if (isSubagentSession(session)) return { kind: 'error', text: 'Deep creative mode is not available in a subagent conversation.' };
  if (!isDeepPtcSession(ctx, session)) return { kind: 'error', text: WRONG_MODE };
  const action = parseAction(request?.rawInput);
  if (action === null) return { kind: 'error', text: USAGE };
  const current = projection.stateOf(session) ?? blankCreative();
  if (action !== 'status') {
    const on = action === 'toggle' ? !current.on : action === 'on';
    try { void Promise.resolve(append(session, CREATIVE_EVENT, { ...current, on })).catch(() => {}); }
    catch { return { kind: 'error', text: 'Could not save the setting. / 无法保存设置。' }; }
  }
  return { kind: 'success', text: 'Deep creative mode is '
    + (action === 'status' ? (current.on ? 'on' : 'off') : action === 'toggle' ? (current.on ? 'off' : 'on') : action) + ' in this conversation.' };
}
