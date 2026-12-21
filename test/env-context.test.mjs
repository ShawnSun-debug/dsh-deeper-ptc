import test from 'node:test';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  DEFAULT_ENV_CONTEXT_CONFIG,
  ENV_CONTEXT_ORDER,
  ENV_CONTEXT_PREFIX,
  ENV_CONTEXT_SECTION,
  createEnvContextProbe,
  defaultExec,
  detectGithubAuth,
  detectHardwareInfo,
  detectNpmAuth,
  detectSystemInfo,
  formatEnvContext,
  hasNpmToken,
  installEnvContext,
  readEnvContextConfig,
} from '../lib/environment/env-context.mjs';
import { ENV_CONTEXT_API, installEnvContextRoutes } from '../lib/environment/env-context-routes.mjs';

const GiB = 1024 ** 3;

function fakeOs({
  platform = 'linux',
  arch = 'x64',
  release = '6.8.0',
  hostname = 'devbox',
  cpus = Array.from({ length: 8 }, () => ({ model: 'Test CPU', speed: 3200 })),
  totalmem = 16 * GiB,
  freemem = 9.5 * GiB,
  homedir = '/home/tester',
} = {}) {
  return {
    platform: () => platform,
    arch: () => arch,
    release: () => release,
    hostname: () => hostname,
    cpus: () => cpus,
    totalmem: () => totalmem,
    freemem: () => freemem,
    homedir: () => homedir,
  };
}

function volatile(value) {
  return { get: () => value };
}

test('detectSystemInfo formats friendly OS labels across platforms', () => {
  const win = detectSystemInfo({
    os: fakeOs({ platform: 'win32', arch: 'x64', release: '10.0.22631', hostname: 'WIN-BOX' }),
    versions: { node: '24.0.0' },
  });
  assert.equal(win.platform, 'win32');
  assert.equal(win.arch, 'x64');
  assert.equal(win.hostname, 'WIN-BOX');
  assert.equal(win.node, 'v24.0.0');
  assert.equal(win.summary, 'windows x64 (10.0.22631), Node v24.0.0');

  const mac = detectSystemInfo({
    os: fakeOs({ platform: 'darwin', arch: 'arm64', release: '24.1.0' }),
    versions: { node: '22.12.0' },
  });
  assert.equal(mac.summary, 'macos arm64 (24.1.0), Node v22.12.0');

  const linux = detectSystemInfo({
    os: fakeOs({ platform: 'linux', arch: 'x64', release: '6.8.0-45' }),
    versions: { node: '22.0.0' },
  });
  assert.equal(linux.summary, 'linux x64 (6.8.0-45), Node v22.0.0');

  const other = detectSystemInfo({
    os: fakeOs({ platform: 'freebsd', arch: 'x64', release: '14.1' }),
    versions: { node: 'v20.11.0' },
  });
  assert.equal(other.summary, 'freebsd x64 (14.1), Node v20.11.0');
});

test('detectHardwareInfo computes CPU, RAM GB, and baseline tier', () => {
  const high = detectHardwareInfo({
    os: fakeOs({
      cpus: Array.from({ length: 24 }, () => ({ model: 'Intel Core i7-13700K', speed: 3400 })),
      totalmem: 32 * GiB,
      freemem: 18.4 * GiB,
    }),
  });
  assert.equal(high.tier, 'high');
  assert.equal(high.cores, 24);
  assert.equal(high.speedMhz, 3400);
  assert.equal(high.totalMemGb, 32);
  assert.equal(high.freeMemGb, 18.4);
  assert.equal(high.summary, 'Intel Core i7-13700K, 24 cores @ 3400 MHz, 32.0 GB RAM, tier: high');
  assert.doesNotMatch(high.summary, /free/u);
  assert.equal(high.displaySummary, 'Intel Core i7-13700K, 24 cores @ 3400 MHz, 32.0 GB RAM (18.4 GB free), tier: high');
  assert.match(high.displaySummary, /GB free/u);

  const medium = detectHardwareInfo({
    os: fakeOs({
      cpus: Array.from({ length: 8 }, () => ({ model: 'M2', speed: 3500 })),
      totalmem: 16 * GiB,
      freemem: 8 * GiB,
    }),
  });
  assert.equal(medium.tier, 'medium');

  const standard = detectHardwareInfo({
    os: fakeOs({
      cpus: Array.from({ length: 4 }, () => ({ model: 'Small CPU', speed: 2400 })),
      totalmem: 8 * GiB,
      freemem: 4 * GiB,
    }),
  });
  assert.equal(standard.tier, 'standard');

  const unknown = detectHardwareInfo({
    os: fakeOs({ cpus: [], totalmem: 0, freemem: 0 }),
  });
  assert.equal(unknown.tier, 'unknown');
});

test('hasNpmToken detects env vars and active .npmrc tokens without leaking values', () => {
  const secretEnv = 'npm_superSecretEnvTokenValue_99999';
  const secretRc = 'npm_superSecretRcTokenValue_88888';

  assert.equal(hasNpmToken({ env: { NPM_TOKEN: secretEnv }, readFile: () => '' }), true);
  assert.equal(hasNpmToken({ env: { NPM_AUTH_TOKEN: secretEnv }, readFile: () => '' }), true);
  assert.equal(hasNpmToken({ env: { NPM_TOKEN: '   ' }, readFile: () => '' }), false);

  const rcResult = hasNpmToken({
    env: {},
    homedir: '/home/u',
    readFile: (p) => {
      assert.equal(p, join('/home/u', '.npmrc'));
      return `registry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=${secretRc}\n`;
    },
  });
  assert.equal(rcResult, true);
  assert.equal(typeof rcResult, 'boolean');

  const customRcResult = hasNpmToken({
    env: { NPM_CONFIG_USERCONFIG: '/custom/npmrc' },
    readFile: (p) => {
      assert.equal(p, '/custom/npmrc');
      return `//registry.npmjs.org/:_auth=dXNlcjpwYXNz\n`;
    },
  });
  assert.equal(customRcResult, true);

  assert.equal(hasNpmToken({
    env: {},
    homedir: '/home/u',
    readFile: () => `# //registry.npmjs.org/:_authToken=${secretRc}\n; //other/:_auth=${secretRc}\n`,
  }), false);

  assert.equal(hasNpmToken({
    env: {},
    homedir: '/home/u',
    readFile: () => { throw new Error('ENOENT'); },
  }), false);
});

test('detectGithubAuth handles env token, gh api, status fallback, and never leaks tokens', async () => {
  const secret = 'ghp_SUPERSECRETGITHUBTOKEN1234567890';

  const viaApi = await detectGithubAuth({
    env: { GH_TOKEN: secret },
    exec: async (cmd, args) => {
      assert.equal(cmd, 'gh');
      assert.deepEqual(args, ['api', 'user', '--jq', '.login']);
      return { stdout: 'octocat\n', stderr: '' };
    },
  });
  assert.deepEqual(viaApi, {
    hasToken: true,
    loggedIn: true,
    account: 'octocat',
    source: 'env',
    summary: 'token: yes, account: octocat',
  });
  assert.equal(JSON.stringify(viaApi).includes(secret), false);

  const viaStatus = await detectGithubAuth({
    env: {},
    exec: async (_cmd, args) => {
      if (args[0] === 'api') throw new Error(`unauthorized ${secret}`);
      const err = new Error('exit 0');
      err.stdout = '';
      err.stderr = `github.com\n  ✓ Logged in to github.com account keyring-user (keyring)\n  - Token: ${secret}\n`;
      throw err;
    },
  });
  assert.deepEqual(viaStatus, {
    hasToken: true,
    loggedIn: true,
    account: 'keyring-user',
    source: 'gh',
    summary: 'token: yes, account: keyring-user',
  });
  assert.equal(JSON.stringify(viaStatus).includes(secret), false);

  const viaLegacyStatus = await detectGithubAuth({
    env: {},
    exec: async (_cmd, args) => {
      if (args[0] === 'api') throw new Error('fail');
      return { stdout: '✓ Logged in to github.com as legacy-user (/home/u/.config/gh/hosts.yml)', stderr: '' };
    },
  });
  assert.equal(viaLegacyStatus.account, 'legacy-user');
  assert.equal(viaLegacyStatus.loggedIn, true);
  assert.equal(viaLegacyStatus.source, 'gh');

  const unauth = await detectGithubAuth({
    env: {},
    exec: async () => { throw new Error(`bad output ${secret}`); },
  });
  assert.deepEqual(unauth, {
    hasToken: false,
    loggedIn: false,
    account: '',
    source: 'none',
    summary: 'token: no, account: (not logged in)',
  });
  assert.equal(JSON.stringify(unauth).includes(secret), false);
});

test('detectNpmAuth handles whoami, malformed stdout, unauthenticated, and never leaks tokens', async () => {
  const secret = 'npm_TOPSECRETTOKEN987654321';

  const authed = await detectNpmAuth({
    env: {},
    homedir: '/home/u',
    readFile: () => `//registry.npmjs.org/:_authToken=${secret}\n`,
    exec: async (cmd, args) => {
      assert.equal(cmd, 'npm');
      assert.deepEqual(args, ['whoami']);
      return { stdout: 'myuser\n', stderr: '' };
    },
  });
  assert.deepEqual(authed, {
    hasToken: true,
    loggedIn: true,
    account: 'myuser',
    summary: 'token: yes, account: myuser',
  });
  assert.equal(JSON.stringify(authed).includes(secret), false);

  const malformed = await detectNpmAuth({
    env: { NPM_TOKEN: secret },
    readFile: () => '',
    exec: async () => ({ stdout: `error: invalid ${secret}\nsecond line`, stderr: '' }),
  });
  assert.equal(malformed.hasToken, true);
  assert.equal(malformed.loggedIn, false);
  assert.equal(malformed.account, '');
  assert.equal(JSON.stringify(malformed).includes(secret), false);

  const unauth = await detectNpmAuth({
    env: {},
    readFile: () => { throw new Error('ENOENT'); },
    exec: async () => { throw new Error(`ENEEDAUTH ${secret}`); },
  });
  assert.deepEqual(unauth, {
    hasToken: false,
    loggedIn: false,
    account: '',
    summary: 'token: no, account: (not logged in)',
  });
  assert.equal(JSON.stringify(unauth).includes(secret), false);
});

test('detectNpmAuth skips the npm subprocess when no token is configured', async () => {
  let calls = 0;
  const result = await detectNpmAuth({
    env: {},
    homedir: '/home/u',
    readFile: () => { throw new Error('ENOENT'); },
    exec: async () => { calls += 1; return { stdout: 'should-not-run\n', stderr: '' }; },
  });
  assert.equal(calls, 0, 'no token means no npm whoami subprocess');
  assert.deepEqual(result, {
    hasToken: false,
    loggedIn: false,
    account: '',
    summary: 'token: no, account: (not logged in)',
  });

  let forcedCalls = 0;
  const forced = await detectNpmAuth({
    env: {},
    homedir: '/home/u',
    readFile: () => '',
    probeUnauthenticated: true,
    exec: async (cmd, args) => {
      forcedCalls += 1;
      assert.equal(cmd, 'npm');
      assert.deepEqual(args, ['whoami']);
      return { stdout: 'forced-user\n', stderr: '' };
    },
  });
  assert.equal(calls, 0);
  assert.equal(forcedCalls, 1, 'an explicit probe still runs whoami');
  assert.equal(forced.hasToken, false);
  assert.equal(forced.loggedIn, true);
  assert.equal(forced.account, 'forced-user');
});

test('defaultExec routes Windows npm batches through a hidden cmd.exe and gh directly', async () => {
  const calls = [];
  const fakeExec = (file, args, options, callback) => {
    calls.push({ file, args, options });
    callback(null, 'ok\n', '');
  };
  const comspec = process.env.ComSpec || 'cmd.exe';

  const npm = await defaultExec('npm', ['whoami'], { timeout: 123 }, { platform: 'win32', exec: fakeExec });
  assert.deepEqual(npm, { stdout: 'ok\n', stderr: '' });
  assert.equal(calls[0].file, comspec);
  assert.deepEqual(calls[0].args, ['/d', '/s', '/c', 'npm', 'whoami']);
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(calls[0].options.timeout, 123);

  await defaultExec('gh', ['api', 'user'], { timeout: 456 }, { platform: 'win32', exec: fakeExec });
  assert.equal(calls[1].file, 'gh');
  assert.deepEqual(calls[1].args, ['api', 'user']);
  assert.equal(calls[1].options.windowsHide, true);
  assert.equal(calls[1].options.timeout, 456);

  await defaultExec('npm.cmd', ['view'], {}, { platform: 'win32', exec: fakeExec });
  assert.equal(calls[2].file, comspec);
  assert.deepEqual(calls[2].args, ['/d', '/s', '/c', 'npm.cmd', 'view']);
  assert.equal(calls[2].options.windowsHide, true);

  await defaultExec('npm', ['whoami'], {}, { platform: 'linux', exec: fakeExec });
  assert.equal(calls[3].file, 'npm');
  assert.deepEqual(calls[3].args, ['whoami']);
  assert.equal(calls[3].options.windowsHide, true);
});
test('createEnvContextProbe provides sync baseline, caches within TTL, force refreshes, and dedups', async () => {
  let time = 1000;
  let calls = 0;
  let freeMem = 10 * GiB;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  const probe = createEnvContextProbe({
    os: {
      ...fakeOs(),
      freemem: () => freeMem,
    },
    versions: { node: '22.5.0' },
    env: { GH_TOKEN: 'ghp_hidden', NPM_TOKEN: 'npm_hidden' },
    readFile: () => '',
    now: () => time,
    cacheTtlMs: 60_000,
    exec: async (cmd) => {
      calls += 1;
      await gate;
      if (cmd === 'gh') return { stdout: 'alice\n', stderr: '' };
      return { stdout: 'alice-npm\n', stderr: '' };
    },
  });

  const baseline = probe.get();
  assert.equal(baseline.checkedAt, 0);
  assert.equal(baseline.probing, false);
  assert.equal(baseline.github.hasToken, true);
  assert.equal(baseline.github.account, '');
  assert.equal(baseline.npm.hasToken, true);
  assert.equal(JSON.stringify(baseline).includes('hidden'), false);

  const p1 = probe.refresh();
  const p2 = probe.refresh();
  assert.equal(probe.get().probing, true);
  assert.equal(p1, p2, 'concurrent refreshes share the same promise');
  release();
  const fresh = await p1;
  assert.equal(calls, 2);
  assert.equal(fresh.probing, false);
  assert.equal(fresh.checkedAt, 1000);
  assert.equal(fresh.github.account, 'alice');
  assert.equal(fresh.npm.account, 'alice-npm');

  time += 30_000;
  freeMem = 6 * GiB;
  const cached = await probe.refresh();
  assert.equal(calls, 2, 'cached snapshot returned within TTL');
  assert.equal(cached.hardware.freeMemGb, 10);

  const forced = await probe.refresh({ force: true });
  assert.equal(calls, 4, 'force refresh re-probes');
  assert.equal(forced.hardware.freeMemGb, 6);
  assert.equal(forced.checkedAt, 31_000);
});

test('readEnvContextConfig and formatEnvContext handle toggles, overrides, custom text, and limits', () => {
  const snapshot = {
    system: { summary: 'linux x64 (6.8.0), Node v22.0.0' },
    hardware: { summary: 'CPU, 8 cores @ 3200 MHz, 16.0 GB RAM, tier: medium' },
    github: { summary: 'token: yes, account: octocat' },
    npm: { summary: 'token: no, account: (not logged in)' },
  };

  const allOn = formatEnvContext(snapshot, DEFAULT_ENV_CONTEXT_CONFIG);
  assert.match(allOn, /^## 运行环境基准（对话前注入）/u);
  assert.match(allOn, /- 系统：linux x64 \(6\.8\.0\), Node v22\.0\.0/u);
  assert.match(allOn, /- 硬件：CPU, 8 cores @ 3200 MHz, 16\.0 GB RAM, tier: medium/u);
  assert.doesNotMatch(allOn, /GB free/u, 'the injected baseline never carries live free memory');
  assert.match(allOn, /- GitHub：token: yes, account: octocat/u);
  assert.match(allOn, /- npm：token: no, account: \(not logged in\)/u);

  assert.equal(formatEnvContext(snapshot, { envContextEnabled: volatile(false) }), '');

  const customized = formatEnvContext(snapshot, {
    envContextEnabled: volatile(true),
    envContextSystem: volatile(true),
    envContextSystemCustom: volatile('  Ubuntu 24.04 container  '),
    envContextHardware: volatile(false),
    envContextGithub: volatile(true),
    envContextGithubCustom: volatile(''),
    envContextNpm: volatile(false),
    envContextCustom: volatile('line 1\nline 2'),
  });
  assert.match(customized, /- 系统：Ubuntu 24\.04 container/u);
  assert.doesNotMatch(customized, /- 硬件：/u);
  assert.match(customized, /- GitHub：token: yes, account: octocat/u);
  assert.doesNotMatch(customized, /- npm：/u);
  assert.match(customized, /- 自定义：\n  line 1\n  line 2/u);

  const allOff = formatEnvContext(snapshot, {
    enabled: true,
    system: false,
    hardware: false,
    github: false,
    npm: false,
    custom: '   ',
  });
  assert.equal(allOff, '');

  const capped = readEnvContextConfig({
    envContextCustom: volatile('x'.repeat(2500)),
    envContextEnabled: { get() { throw new Error('boom'); } },
  });
  assert.equal(capped.custom.length, 2000);
  assert.equal(capped.enabled, true, 'throwing getter falls back to default');
});

function contextRig() {
  let section;
  const listeners = new Map();
  const ctx = {
    get: () => ({ presetForSession: session => session?.preset }),
    systemPrompt: {
      section(definition) {
        section = definition;
        return () => { section = undefined; };
      },
    },
    on(name, handler) {
      listeners.set(name, handler);
      return () => { if (listeners.get(name) === handler) listeners.delete(name); };
    },
  };
  return { ctx, listeners, section: () => section };
}

test('installEnvContext registers at order 10188, does not block, and freezes per session id', async () => {
  const { ctx, listeners, section } = contextRig();
  let refreshCount = 0;
  let hardware = 'Initial hardware';
  const probe = {
    get: () => ({
      system: { summary: 'linux x64, Node v22' },
      hardware: { summary: hardware },
      github: { summary: 'token: no, account: (not logged in)' },
      npm: { summary: 'token: no, account: (not logged in)' },
    }),
    refresh: () => {
      refreshCount += 1;
      return new Promise(() => {}); // never resolves — must not block install
    },
  };
  let enabled = true;
  const config = { envContextEnabled: { get: () => enabled } };
  const dispose = installEnvContext(ctx, { config, probe });
  assert.equal(refreshCount, 1);
  const registered = section();
  assert.equal(registered.name, ENV_CONTEXT_SECTION);
  assert.equal(registered.order, ENV_CONTEXT_ORDER);
  assert.equal(ENV_CONTEXT_ORDER, 10188);
  assert.equal(registered.interpolate, false);

  const sessionA = { id: 'session-a', preset: 'deeper-ptc' };
  const sessionB = { id: 'session-b', preset: 'deeper-ptc' };
  const unnamed = { preset: 'deeper-ptc' };
  assert.equal(registered.text({ agent: { session: { id: 'other', preset: 'other' } } }), '');

  assert.match(registered.text({ agent: { session: sessionA } }), /Initial hardware/u);
  hardware = 'Refreshed hardware';
  assert.match(registered.text({ agent: { session: sessionA } }), /Initial hardware/u, 'probe changes keep the frozen text');
  assert.match(registered.text({ agent: { session: sessionB } }), /Refreshed hardware/u);
  enabled = false;
  assert.match(registered.text({ agent: { session: sessionA } }), /Initial hardware/u, 'config changes keep the frozen text');
  assert.equal(registered.text({ agent: { session: unnamed } }), '', 'a session without an id renders live');

  const listener = listeners.get('session/event');
  assert.equal(typeof listener, 'function', 'compaction is observed through the host event');
  enabled = true;
  listener(sessionA, { type: 'compaction/end', data: { error: new Error('failed') } });
  assert.match(registered.text({ agent: { session: sessionA } }), /Initial hardware/u, 'a failed compaction does not invalidate');
  listener(sessionA, { type: 'turn/end', data: {} });
  assert.match(registered.text({ agent: { session: sessionA } }), /Initial hardware/u, 'other events do not invalidate');
  listener(sessionA, { type: 'compaction/end', data: {} });
  assert.match(registered.text({ agent: { session: sessionA } }), /Refreshed hardware/u, 'a successful compaction refreshes the session');
  assert.match(registered.text({ agent: { session: sessionB } }), /Refreshed hardware/u);
  hardware = 'Third hardware';
  listener(sessionA, { type: 'compaction/end' });
  assert.match(registered.text({ agent: { session: sessionA } }), /Third hardware/u, 'compaction without an error refreshes');

  dispose();
  assert.equal(section(), undefined);
  assert.equal(listeners.has('session/event'), false, 'the compaction listener is removed');
});

test('installEnvContext evicts the oldest frozen session beyond maxFrozenSessions', () => {
  const { ctx, section } = contextRig();
  let hardware = 'v1';
  const probe = { get: () => ({ hardware: { summary: hardware } }), refresh: () => Promise.resolve() };
  const dispose = installEnvContext(ctx, { probe, maxFrozenSessions: 2 });
  const registered = section();
  const textOf = id => registered.text({ agent: { session: { id, preset: 'deeper-ptc' } } });

  assert.match(textOf('s1'), /v1/u);
  assert.match(textOf('s2'), /v1/u);
  hardware = 'v2';
  assert.match(textOf('s3'), /v2/u);
  assert.match(textOf('s1'), /v2/u, 's1 was evicted and re-renders the latest text');
  assert.match(textOf('s3'), /v2/u, 's3 stays frozen while it is retained');
  hardware = 'v3';
  assert.match(textOf('s2'), /v3/u, 's2 was evicted next');
  assert.match(textOf('s1'), /v2/u, 's1 is still retained with its frozen text');
  dispose();
});

test('installEnvContextRoutes serves sanitized GET preview and forces re-probe on POST refresh', async () => {
  assert.equal(ENV_CONTEXT_API, ENV_CONTEXT_PREFIX);
  let handler;
  let refreshed = 0;
  const secret = 'ghp_DO_NOT_LEAK_ME';
  const probe = createEnvContextProbe({
    os: fakeOs(),
    versions: { node: '22.1.0' },
    env: { GH_TOKEN: secret, NPM_TOKEN: 'npm_DO_NOT_LEAK' },
    readFile: () => '',
    exec: async (cmd) => {
      refreshed += 1;
      return { stdout: cmd === 'gh' ? 'route-user\n' : 'route-npm\n', stderr: '' };
    },
  });
  const ctx = {
    logger: { warn() {} },
    get: (name) => (name === 'webServer' ? { register(route) { handler = route.handler; return () => {}; } } : undefined),
  };
  const off = installEnvContextRoutes(ctx, { probe, config: DEFAULT_ENV_CONTEXT_CONFIG });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const getRes = await fetch(`${base}${ENV_CONTEXT_API}`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.text();
    assert.equal(getBody.includes(secret), false);
    assert.equal(getBody.includes('npm_DO_NOT_LEAK'), false);
    const parsedGet = JSON.parse(getBody);
    assert.equal(parsedGet.snapshot.github.hasToken, true);
    assert.equal(parsedGet.snapshot.github.account, '');
    assert.deepEqual(parsedGet.defaults, DEFAULT_ENV_CONTEXT_CONFIG);
    assert.match(parsedGet.preview, /## 运行环境基准（对话前注入）/u);

    const postRes = await fetch(`${base}${ENV_CONTEXT_API}/refresh`, { method: 'POST' });
    assert.equal(postRes.status, 200);
    const postBody = await postRes.text();
    assert.equal(postBody.includes(secret), false);
    const parsedPost = JSON.parse(postBody);
    assert.equal(refreshed, 2);
    assert.equal(parsedPost.snapshot.github.account, 'route-user');
    assert.equal(parsedPost.snapshot.npm.account, 'route-npm');
    assert.match(parsedPost.preview, /token: yes, account: route-user/u);

    const wrongMethod = await fetch(`${base}${ENV_CONTEXT_API}/refresh`, { method: 'GET' });
    assert.equal(wrongMethod.status, 405);

    const missing = await fetch(`${base}${ENV_CONTEXT_API}/unknown`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    off();
  }
});

test('a probe whose process never returns settles at its deadline and frees the slot for a retry', async () => {
  let calls = 0;
  const probe = createEnvContextProbe({
    os: fakeOs(),
    versions: { node: '22.5.0' },
    env: { GH_TOKEN: 'hidden-gh', NPM_TOKEN: 'hidden-npm' },
    readFile: () => '',
    exec: () => { calls += 1; return new Promise(() => {}); },
    timeoutMs: 5,
    settleMs: 20,
  });
  const first = await probe.refresh({ force: true });
  assert.equal(first.probing, false);
  assert.equal(probe.get().probing, false);
  assert.equal(first.checkedAt, 0, 'the last snapshot stays in place');
  const before = calls;
  const second = await probe.refresh({ force: true });
  assert.equal(second.probing, false);
  assert.ok(calls > before, 'a fresh attempt starts after the deadline');
});
