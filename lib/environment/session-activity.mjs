// What a conversation produced, folded from the session log.
//
// Output files follow the official deliverables rule (lib/client.js of @deepseek-ai/dsh-client-ui-deliverables):
// a successful first-party `write`, `edit` or `str_replace_editor` mutation produces its file, using the
// absolute target the result records when there is one, and `deliverables/presented` delivers files.
// Deeper PTC also counts the same mutations dispatched from run_code (`tool/ptc-dispatch-start` and
// `tool/ptc-dispatch`), because a PTC conversation writes most files that way.

import { registerProjection, startLayer } from '../core/layer.mjs';

export const ACTIVITY_KEY = 'deepPtcActivity';
const MAX_OUTPUTS = 40;
const MAX_PENDING = 64;

export function blankActivity() {
  return { v: 1, turn: 0, pending: [], outputs: [] };
}

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = value => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

function parseArgs(raw) {
  if (isRecord(raw)) return raw;
  if (typeof raw !== 'string') return undefined;
  try { const value = JSON.parse(raw); return isRecord(value) ? value : undefined; } catch { return undefined; }
}

/** The file a first-party mutation call writes, or undefined. */
export function mutationPath(name, args) {
  if (!isRecord(args)) return undefined;
  switch (name) {
    case 'write': return typeof args.content === 'string' ? text(args.file_path) : undefined;
    case 'edit': return typeof args.old_string === 'string' && args.old_string !== '' && typeof args.new_string === 'string'
      && args.old_string !== args.new_string ? text(args.file_path) : undefined;
    case 'str_replace_editor': return ['create', 'str_replace', 'insert'].includes(args.command) ? text(args.path) : undefined;
    default: return undefined;
  }
}

function remember(state, id, entry) {
  if (!id) return state;
  const pending = [...state.pending.filter(item => item.id !== id), { id, ...entry }].slice(-MAX_PENDING);
  return { ...state, pending };
}

function settle(state, id, ok, meta, seq) {
  const entry = state.pending.find(item => item.id === id);
  if (!entry) return state;
  let next = { ...state, pending: state.pending.filter(item => item.id !== id) };
  if (entry.path && ok) {
    const recorded = isRecord(meta) && typeof meta.path === 'string' && meta.path !== '' ? meta.path : entry.path;
    next = addOutput(next, { path: recorded, kind: 'produced', turn: state.turn, seq });
  }
  return next;
}

function addOutput(state, row) {
  const outputs = [row, ...state.outputs.filter(item => item.path !== row.path)].slice(0, MAX_OUTPUTS);
  return { ...state, outputs };
}

function track(state, id, name, rawArgs) {
  const args = parseArgs(rawArgs);
  const path = mutationPath(name, args);
  return path ? remember(state, id, { path }) : state;
}

/** Fold one session event into the activity state. */
export function foldActivity(state, event) {
  const data = event?.data;
  switch (event?.type) {
    case 'turn/start':
      return Number.isSafeInteger(data?.turn) ? { ...state, turn: data.turn } : state;
    case 'tool/call':
      return track(state, String(data?.callId ?? ''), data?.name, data?.arguments);
    case 'tool/ptc-dispatch-start':
      return track(state, `ptc:${data?.subCallId ?? ''}`, data?.name, data?.arguments);
    case 'tool/result': {
      const message = data?.message;
      const id = String(message?.source?.callId ?? data?.callId ?? '');
      return settle(state, id, message?.isError !== true && data?.isError !== true, data?.meta, event.seq);
    }
    case 'tool/ptc-dispatch': {
      const id = `ptc:${data?.subCallId ?? ''}`;
      const failed = data?.isError === true || data?.message?.isError === true || data?.error !== undefined;
      return settle(state, id, !failed, data?.meta, event.seq);
    }
    case 'deliverables/presented': {
      let next = state;
      for (const file of Array.isArray(data?.files) ? data.files : []) {
        const path = text(file?.path);
        if (path) next = addOutput(next, { path, kind: 'presented', turn: state.turn, seq: event.seq });
      }
      return next;
    }
    default:
      return state;
  }
}

export function parseActivity(value) {
  if (!isRecord(value) || value.v !== 1) throw new Error('invalid Deeper PTC activity state');
  const list = item => (Array.isArray(item) ? item.filter(isRecord) : []);
  // Older persisted snapshots may carry an `ssh` field; ignore it so existing sessions still load.
  return { v: 1, turn: Number.isSafeInteger(value.turn) ? value.turn : 0, pending: list(value.pending).slice(-MAX_PENDING),
    outputs: list(value.outputs).filter(row => typeof row.path === 'string').slice(0, MAX_OUTPUTS) };
}

/** What the client reads: no pending calls. */
export function activityView(state) {
  return { v: 1, outputs: state.outputs };
}

export function parseActivityView(value) {
  if (!isRecord(value) || value.v !== 1) throw new Error('invalid Deeper PTC activity view');
  const list = item => (Array.isArray(item) ? item.filter(isRecord) : []);
  return { v: 1, outputs: list(value.outputs).filter(row => typeof row.path === 'string') };
}

/** Root-level registration, like the tool state, so idle conversations show their activity too. */
export function applyActivity(ctx) {
  return startLayer(ctx, { name: 'deeper-ptc-activity', inject: ['sessionProjections'], apply: async child => {
    await registerProjection(child, { key: ACTIVITY_KEY, stateVersion: 1,
      stateSchema: { parse: parseActivity }, init: blankActivity, apply: foldActivity,
      wire: { viewSchema: { parse: parseActivityView }, view: activityView, summary: false } });
  } }, 'Deeper PTC: output activity is off (%s)');
}
