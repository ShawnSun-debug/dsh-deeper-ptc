// Shared test harness: in-memory interaction ledgers, the gated-step rig, and the browser client loader.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { LEDGER_EVENT, blankLedger, foldLedger, latestOf, records } from '../lib/interaction/ledger-state.mjs';
import { installGate } from '../lib/interaction/gate.mjs';
import { createOutbox } from '../lib/interaction/outbox.mjs';

export function memoryLedger({ perSession = false, initial = () => blankLedger(), afterEvent } = {}) {
  const states = new Map();
  let state = perSession ? undefined : initial(undefined);
  let seq = 0;
  const read = perSession ? session => states.get(session?.id) ?? initial(session) : () => state;
  const fold = (base, data) => {
    const event = { ...data, seq: ++seq };
    afterEvent?.(event);
    return foldLedger(base, event);
  };
  const append = (session, record) => {
    const data = { type: LEDGER_EVENT, data: record };
    if (perSession) states.set(session.id, fold(read(session), data)); else state = fold(state, data);
  };
  const store = {
    enabled: () => true,
    read,
    get seq() { return seq; },
    append,
    async post(session, id, body, extra = {}) {
      await store.append(session, records.show(read(session), id, body, extra));
      return { state: read(session), version: latestOf(read(session), id) };
    },
  };
  if (!perSession) {
    store.turn = turn => { state = fold(state, { type: 'turn/start', data: { turn } }); };
    store.event = data => {
      const event = { ...data, seq: seq + 1 };
      state = fold(state, data);
      return event;
    };
  }
  return store;
}

export function gateHarness({ applies = () => true } = {}) {
  const listeners = new Map();
  const ctx = { on: (name, fn) => listeners.set(name, fn), effect() {}, logger: { debug() {} } };
  let waits = false, busy = false, holding = false;
  const outbox = createOutbox({ awaiting: () => waits || holding });
  installGate(ctx, { awaiting: () => waits, busy: () => busy, held: () => holding, applies, outbox, pollMs: 5 });
  const inbox = { nextStep: [], nextTurn: [],
    claim(where) { const key = where === 'next-step' ? 'nextStep' : 'nextTurn'; const out = inbox[key]; inbox[key] = []; return out; } };
  const agent = { id: 'a1', session: { id: 's1', header: { agentPreset: 'deeper-ptc' } }, inbox, steer: message => inbox.nextStep.push(message) };
  const wake = () => listeners.get('agent/inbox/inserted')({ agent });
  const listener = listeners.get('agent/pre-step');
  const seen = [];
  const step = async messages => {
    const payload = { agent, messages, turn: 1 };
    const decision = await listeners.get('agent/pre-step')(payload, async () => ({ kind: 'enter', messages: [] }));
    seen.push(payload.messages.map(message => message.id));
    return decision;
  };
  return { listeners, inbox, agent, outbox, listener, wake, seen, step,
    set: (next, { busy: nextBusy = false, holding: nextHolding = false } = {}) => { waits = next; busy = nextBusy; holding = nextHolding; } };
}

export const gateMessage = (kind, text = kind) => ({ id: text, source: { kind }, content: [{ type: 'text', text }] });

export function loadClient({ React, ReactDOM = React, fetch, globals = {} } = {}) {
  let plugin;
  const sandbox = { ...globals, fetch: fetch ?? globals.fetch };
  sandbox.window = { ...(globals.window ?? {}), __ModuleLoader__: { load: definition => {
    plugin = definition.factory(name => {
      if (name === 'react') return React;
      if (name === 'react-dom') return ReactDOM;
      throw new Error(name);
    });
  } } };
  vm.runInNewContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), sandbox);
  if (plugin === undefined) throw new Error('client bundle did not register a plugin');
  return plugin;
}

export function callRoute(slot, method, path, body) {
  return new Promise((resolve, reject) => {
    const response = { statusCode: 0, headers: {}, body: '',
      writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
      end(chunk) { this.body = String(chunk ?? ''); resolve(this); },
      destroy() { reject(new Error('response destroyed')); } };
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    request.method = method;
    request.url = path;
    request.headers = {};
    slot.handler(request, response);
  });
}

const SCHEMA_KEYWORDS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'description', 'title', 'default', 'examples', 'deprecated']);

export function schemaProblems(schema, path = 'schema') {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return [`${path}: not a schema object`];
  const found = [];
  for (const key of Object.keys(schema)) if (!SCHEMA_KEYWORDS.has(key)) found.push(`${path}.${key}: unsupported keyword`);
  if (schema.type !== undefined && typeof schema.type !== 'string') found.push(`${path}.type: use one type string (oneOf for alternatives)`);
  for (const [name, child] of Object.entries(schema.properties ?? {})) found.push(...schemaProblems(child, `${path}.properties.${name}`));
  if (schema.items !== undefined) found.push(...schemaProblems(schema.items, `${path}.items`));
  for (const [index, child] of (schema.oneOf ?? []).entries()) found.push(...schemaProblems(child, `${path}.oneOf.${index}`));
  return found;
}

export const cardStateOf = (cards, turn = 1) => ({ v: 2, seq: cards.length, turn,
  versions: cards.map((card, index) => ({ rev: index + 1, turn: 1, anchor: 1, ...card })) });

export const byClass = (view, className) => view.root.findAll(node => node.props?.className === className);
