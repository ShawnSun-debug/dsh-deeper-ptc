// The shared board's runtime: profile-level prompt layer, the bridge its preset tool row reads, and
// the web view route. Workspace tickets live in board-store; this file wires them to a conversation.

import { runtimeBridge } from '../core/runtime-bridge.mjs';
import { bindRuntime, startLayer } from '../core/layer.mjs';
import { gated } from '../core/gate.mjs';
import { isDeepPtcSession } from '../core/session-preset.mjs';
import { isSubagentSession } from '../interaction/subagent-interaction.mjs';
import { createBoardStore } from './board-store.mjs';
import { boardActorOf, boardSessionOf, boardWorkspaceOf } from './board-service.mjs';
import { installBoardRoutes } from './board-routes.mjs';

export const BOARD_TOOL = 'board';
export const BOARD_SECTION = 'deeper-ptc:shared-board';
export const BOARD_SECTION_ORDER = 10195.5;

export const BOARD_RULES = [
  '# Shared board',
  'This workspace has a shared board for work that leaves a conversation. The task card stays inside this conversation; a board ticket is a self-contained item that other conversations in this workspace (and the user) can read. Use it when work must be handed off, especially when this conversation is running out of context. Do not write handoff documents or handoff notes on disk: publish or update a board ticket instead.',
  'Use the board tool:',
  '- post a ticket (only after the task card is confirmed) before the context is lost: title, background (what happened and what is known), ask (what should be done) and acceptance (how to check it). Write it so a fresh conversation needs nothing from this transcript.',
  '- list and get read the board. When an unclaimed ticket could be taken here, ask the user whether you should claim it or leave it with its author. Do not claim without their agreement. If the user says to do a ticket, claim it first; then work on it under this conversation\u2019s normal task-card and plan rules. A ticket is not a confirmed task card.',
  '- While working on a claimed ticket (only after the task card is confirmed), use update to record progress. Use complete with a result when it is done, release when you cannot finish, and reopen when a done ticket needs more work. Pass the rev from the latest get or list; if the ticket changed, read it again.',
  '- delete removes a done ticket for good when its author or assignee no longer needs it, which frees a slot on a full board. Only done tickets can be deleted; open or claimed tickets stay on the board.',
  '- Do not claim tickets automatically just because they are open. Do not put secrets or private conversation content on the board.',
].join('\n');

export const boardRuntime = runtimeBridge('board', { api: undefined });

export function boardSectionText(ctx, context) {
  try {
    const session = context?.agent?.session;
    if (!session || !isDeepPtcSession(ctx, session) || isSubagentSession(session)) return '';
    return boardWorkspaceOf(ctx, session) === undefined ? '' : BOARD_RULES;
  } catch { return ''; }
}

function createBoardApi(ctx, store, options) {
  const enabled = () => { try { return options.enabled?.() !== false; } catch { return true; } };
  const rootOf = session => {
    const root = boardWorkspaceOf(ctx, session);
    if (root === undefined) throw new Error('This conversation has no workspace folder, so it has no shared board');
    return root;
  };
  const actorOf = session => {
    const actor = boardActorOf(session);
    if (actor === undefined) throw new Error('No active conversation');
    return actor;
  };
  return {
    enabled,
    view(session) {
      if (!enabled()) return undefined;
      const root = boardWorkspaceOf(ctx, session);
      return root === undefined ? undefined : store.list(root, { status: 'all' });
    },
    list(session, status, limit = 20, offset = 0) { return store.list(rootOf(session), { status, summary: true, limit, offset }); },
    get(session, id) { return store.get(rootOf(session), id); },
    post(session, input) { return store.post(rootOf(session), input, actorOf(session)); },
    claim(session, id, input) { return store.claim(rootOf(session), id, actorOf(session), input); },
    update(session, id, input) { return store.update(rootOf(session), id, actorOf(session), input); },
    release(session, id, input) { return store.release(rootOf(session), id, actorOf(session), input); },
    complete(session, id, input) { return store.complete(rootOf(session), id, actorOf(session), input); },
    reopen(session, id, input) { return store.reopen(rootOf(session), id, actorOf(session), input); },
    delete(session, id, input) { return store.delete(rootOf(session), id, actorOf(session), input); },
  };
}

export function boardToolDefinition(runtime = boardRuntime) {
  const definition = toolDefinition(new Proxy({}, { get: (_target, key) => {
    if (runtime.api === undefined) throw new Error('The shared board is not ready yet; try again in a moment');
    return runtime.api[key];
  } }));
  const execute = definition.execute;
  return { ...definition, async execute(args, exec) {
    if (runtime.api === undefined) throw new Error('The shared board is not ready yet; try again in a moment');
    if (!runtime.api.enabled()) throw new Error('Shared board is turned off in settings');
    return execute(args, exec);
  } };
}

function toolDefinition(api) {
  return {
    name: BOARD_TOOL,
    resident: true,
    description: 'Shared board tickets: work a conversation publishes for other conversations in this workspace. list pages through ticket summaries (limit 1–100, default 20; offset default 0; status filters before paging; the result carries total, limit, offset and hasMore, while counts cover the whole board) and get reads one full ticket; list/get/claim are available before task card confirmation (ask the user before claiming); post, update, release, complete, reopen and delete require a confirmed task card. Delete removes a done ticket for good and frees a slot, which needs its current rev. Never write handoff documents.',
    parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
      action: { type: 'string', enum: ['list', 'get', 'post', 'claim', 'update', 'release', 'complete', 'reopen', 'delete'] },
      id: { type: 'string', description: 'Ticket id (T1…) for get, claim, update, release, complete, reopen or delete.' },
      status: { type: 'string', enum: ['all', 'open', 'claimed', 'done'], description: 'list filter; default all.' },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'list: how many tickets to return (1–100, default 20).' },
      offset: { type: 'integer', minimum: 0, description: 'list: how many filtered tickets to skip (default 0); use total and hasMore to page.' },
      title: { type: 'string', description: 'post: short ticket title. update: replacement title.' },
      background: { type: 'string', description: 'post or update: what happened and what is known, self-contained.' },
      ask: { type: 'string', description: 'post or update: what another conversation should do.' },
      acceptance: { type: 'string', description: 'post or update: how to check the work is done.' },
      note: { type: 'string', description: 'Progress or result text for claim, update, release, complete or reopen.' },
      rev: { type: 'integer', description: 'Required for claim, update, release, complete, reopen and delete: the current ticket rev from get or list. A missing rev is rejected (TICKET_INVALID); a stale rev is rejected (TICKET_CHANGED) with the current rev.' },
    } },
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const session = exec.agent?.session;
      if (!session) throw new Error('No active conversation');
      if (isSubagentSession(session)) throw new Error('Only the conversation itself can use the shared board; report to the parent conversation instead.');
      switch (args.action) {
        case 'list': return api.list(session, args.status ?? 'all', args.limit, args.offset);
        case 'get': return api.get(session, args.id);
        case 'post': return api.post(session, { title: args.title, background: args.background, ask: args.ask, acceptance: args.acceptance });
        case 'claim': return api.claim(session, args.id, { note: args.note, rev: args.rev });
        case 'update': return api.update(session, args.id, { title: args.title, background: args.background, ask: args.ask, acceptance: args.acceptance, note: args.note, rev: args.rev });
        case 'release': return api.release(session, args.id, { note: args.note, rev: args.rev });
        case 'complete': return api.complete(session, args.id, { note: args.note, rev: args.rev });
        case 'reopen': return api.reopen(session, args.id, { note: args.note, rev: args.rev });
        case 'delete': return api.delete(session, args.id, { rev: args.rev });
        default: throw new Error(`Unknown shared board action: ${String(args.action)}`);
      }
    },
  };
}

/** Install the shared board's prompt, tool bridge and HTTP view. */
export function apply(ctx, options = {}) {
  const store = options.store ?? createBoardStore();
  const api = createBoardApi(ctx, store, options);
  bindRuntime(ctx, boardRuntime, { api });
  const layers = [];
  layers.push(startLayer(ctx, { name: 'deeper-ptc-shared-board-prompt', inject: ['systemPrompt'],
    apply: child => {
      gated(child, options.enabled, options.watch, () => {
        const section = child.systemPrompt.section({ name: BOARD_SECTION, order: BOARD_SECTION_ORDER, interpolate: false,
          text: context => boardSectionText(ctx, context) });
        return () => section?.();
      }, 'Deeper PTC: shared board prompt');
    } }, 'Deeper PTC: shared board prompt is off (%s)'));
  if (options.routes !== false) {
    layers.push(startLayer(ctx, { name: 'deeper-ptc-shared-board-routes', inject: ['webServer'],
      apply: child => installBoardRoutes(child, {
        enabled: api.enabled,
        view: sessionId => {
          const session = boardSessionOf(ctx, sessionId);
          return session === undefined ? undefined : api.view(session);
        },
      }, { logger: ctx.logger }) }, 'Deeper PTC: shared board route is off (%s)'));
  }
  return Promise.all(layers);
}
