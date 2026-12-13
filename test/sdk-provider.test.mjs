import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSdkRenderer, sdkProviderNames } from '../lib/tools/sdk-provider.mjs';

test('the configured provider comes first, then every known registry name, without duplicates', () => {
  assert.deepEqual(sdkProviderNames('@deepseek-ai/dsh-tool-registry-ptc'),
    ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc']);
  assert.deepEqual(sdkProviderNames('@deepseek-ai/dsh-tool-executor-ptc'),
    ['@deepseek-ai/dsh-tool-executor-ptc', '@deepseek-ai/dsh-tool-registry-ptc']);
  assert.deepEqual(sdkProviderNames(undefined),
    ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc']);
  assert.deepEqual(sdkProviderNames(''),
    ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc']);
});

test('a stale configured name still finds the renderer the host ships under its new name', async () => {
  const tried = [];
  const renderer = await loadSdkRenderer('@deepseek-ai/dsh-tool-executor-ptc', async name => {
    tried.push(name);
    if (name === '@deepseek-ai/dsh-tool-executor-ptc') throw new Error('the installed Harness provides no module');
    return { renderToolsSdk: () => 'section' };
  });
  assert.deepEqual(tried, ['@deepseek-ai/dsh-tool-executor-ptc', '@deepseek-ai/dsh-tool-registry-ptc']);
  assert.equal(renderer.renderToolsSdk(), 'section');
});

test('a module without the renderer is skipped rather than accepted', async () => {
  const tried = [];
  const renderer = await loadSdkRenderer('@deepseek-ai/dsh-tool-registry-ptc', async name => {
    tried.push(name);
    return name === '@deepseek-ai/dsh-tool-registry-ptc' ? { apply() {} } : { renderToolsSdk: () => 'ok' };
  });
  assert.deepEqual(tried, ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc']);
  assert.equal(renderer.renderToolsSdk(), 'ok');
});

test('no reachable renderer leaves the layer with the host SDK, never a broken rewrite', async () => {
  assert.equal(await loadSdkRenderer(undefined, async () => { throw new Error('absent'); }), undefined);
});
