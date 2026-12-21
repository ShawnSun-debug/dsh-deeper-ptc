// The plugin's JSON request reader: one outcome per request, even when the client leaves early.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { MAX_JSON_BODY, readJsonBody } from '../lib/core/http-json.mjs';

function request() {
  const req = new EventEmitter();
  req.destroyCalls = 0;
  req.destroy = () => { req.destroyCalls += 1; };
  return req;
}

const flush = () => new Promise(resolve => { setImmediate(resolve); });

test('an empty body reads as an empty object and a JSON body is parsed', async () => {
  const empty = request();
  const pending = readJsonBody(empty);
  empty.emit('end');
  assert.deepEqual(await pending, {});

  const filled = request();
  const parsed = readJsonBody(filled);
  filled.emit('data', Buffer.from('{"name":'));
  filled.emit('data', Buffer.from('"deeper-ptc"}'));
  filled.emit('end');
  assert.deepEqual(await parsed, { name: 'deeper-ptc' });
});

test('invalid JSON rejects and the request error is passed through', async () => {
  const broken = request();
  const pending = readJsonBody(broken);
  broken.emit('data', Buffer.from('{oops'));
  broken.emit('end');
  await assert.rejects(pending, SyntaxError);

  const failing = request();
  const rejection = readJsonBody(failing);
  const failure = Object.assign(new Error('socket reset'), { code: 'ECONNRESET' });
  failing.emit('error', failure);
  await assert.rejects(rejection, error => error === failure);
});

test('an aborted or prematurely closed request rejects instead of hanging', async () => {
  for (const event of ['aborted', 'close']) {
    const req = request();
    let outcome;
    const pending = readJsonBody(req);
    pending.then(value => { outcome = { value }; }, error => { outcome = { error }; });
    req.emit('data', Buffer.from('{"half":'));
    req.emit(event);
    await flush();
    assert.ok(outcome?.error, `${event}: the reader settles`);
    assert.equal(outcome.error.code, 'REQUEST_ABORTED');
    req.emit('close');
    req.emit('error', new Error('late error'));
    await flush();
    assert.equal(outcome.error.code, 'REQUEST_ABORTED', `${event}: a late event does not replace the outcome`);
  }
});

test('close after a complete body does not turn a success into an abort', async () => {
  const req = request();
  const pending = readJsonBody(req);
  req.emit('data', Buffer.from('{"ok":true}'));
  req.emit('end');
  req.emit('close');
  assert.deepEqual(await pending, { ok: true });
});

test('an oversized body rejects once, stops buffering and tears the request down', async () => {
  const req = request();
  const pending = readJsonBody(req, 8);
  req.emit('data', Buffer.from('12345'));
  req.emit('data', Buffer.from('67890'));
  req.emit('data', Buffer.from('ignored after the limit'));
  req.emit('end');
  await assert.rejects(pending, /body too large/u);
  assert.equal(req.destroyCalls, 1);
  assert.equal(MAX_JSON_BODY, 64 * 1024);
});
