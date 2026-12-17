import assert from 'node:assert/strict';
import test from 'node:test';
import { pageScript } from '../lib/creative/virtual-ui.mjs';

function control(name, { box = { x: 10, y: 20, width: 100, height: 30 }, visibility = 'visible', display = 'inline-block' } = {}) {
  return {
    tagName: 'BUTTON',
    innerText: name,
    style: { visibility, display },
    getAttribute: () => null,
    setAttribute() {},
    removeAttribute() {},
    closest: () => null,
    getBoundingClientRect: () => box,
    scrollIntoView() {},
  };
}

function withPage(elements, run) {
  const previousDocument = globalThis.document;
  const previousStyle = globalThis.getComputedStyle;
  globalThis.document = {
    title: 'test',
    body: { innerText: 'body' },
    querySelector: () => null,
    querySelectorAll: () => elements,
  };
  globalThis.getComputedStyle = element => element.style;
  try { return run(); } finally {
    globalThis.document = previousDocument;
    globalThis.getComputedStyle = previousStyle;
  }
}

test('text click skips controls that pageRead cannot see', () => {
  const hidden = control('保存', { box: { x: 0, y: 0, width: 100, height: 30 }, visibility: 'hidden' });
  const displayNone = control('保存', { box: { x: 100, y: 0, width: 100, height: 30 }, display: 'none' });
  const zero = control('保存', { box: { x: 200, y: 0, width: 0, height: 0 } });
  const visible = control('保存', { box: { x: 300, y: 40, width: 100, height: 30 } });
  withPage([hidden, displayNone, zero, visible], () => {
    const point = pageScript('point', { text: '保存' });
    assert.deepEqual({ x: point.x, y: point.y }, { x: 350, y: 55 });
    const read = pageScript('read', { limit: 5000 });
    assert.equal(read.elements.length, 1);
    assert.match(read.elements[0], /保存/);
  });
});

test('text click returns nothing when only hidden controls match', () => {
  for (const style of [{ visibility: 'hidden' }, { display: 'none' }]) {
    withPage([control('保存', style)], () => {
      assert.equal(pageScript('point', { text: '保存' }), null);
    });
  }
});
