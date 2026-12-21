import localPackage from './local-package.cjs';
// Compare Deeper PTC with the official PTC preset on a real host composition: official dsh-base, the
// official ptc preset and this plugin mounted side by side, in a throwaway home, with no model request.
// Whatever is not a Deeper PTC feature must match the official preset, including with third-party plugins
// that know nothing about Deeper PTC.
//   PTC_RUNTIME_MODULES=/path/to/dsh/node_modules node scripts/check-parity.mjs
import { registerHooks, createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import path from 'node:path';
import { getTool } from '../lib/tools/tool-service.mjs';

const modules = process.env.PTC_RUNTIME_MODULES;
if (!modules) throw new Error('Set PTC_RUNTIME_MODULES to the runtime node_modules directory');
const stage = path.resolve(import.meta.dirname, '..');
const accountHome = process.env.DSH_HOME || path.join(homedir(), '.dsh');
const home = mkdtempSync(path.join(tmpdir(), 'deeper-ptc-parity-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.DSH_HOME = path.join(home, '.dsh');

const scenario = process.argv[2] ?? 'plain';
const useWsl = scenario === 'cards-wsl';
const parentURL = pathToFileURL(path.join(modules, '__parity__.mjs')).href;
registerHooks({ resolve(specifier, context, next) {
  if (scenario === 'own-row-fails' && specifier === 'dsh-deeper-ptc/guard') throw new Error('simulated: this row cannot load');
  if (specifier.startsWith('@deepseek-ai/')) return next(specifier, { ...context, parentURL });
  return next(localPackage(specifier) ?? specifier, context);
} });
const from = createRequire(path.join(modules, 'package.json'));
const load = name => import(pathToFileURL(from.resolve(name)).href);
let yaml;
try { yaml = from('js-yaml'); } catch { yaml = createRequire(import.meta.url)('js-yaml'); }
const JsExpr = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', resolve: data => typeof data === 'string', construct: data => ({ __jsExpr: data }) });
const schema = yaml.JSON_SCHEMA.extend(JsExpr);
const declared = file => yaml.load(readFileSync(path.join(modules, file), 'utf8'), { schema });
const fixture = name => pathToFileURL(path.join(stage, 'scripts', 'fixtures', name)).href;

const config = path.join(home, 'cordis.yml');
writeFileSync(config, '[]\n');
const extra = {
  plain: [], 'deep-skills': [], creative: [{ id: 'cordis-host-runner', name: '@deepseek-ai/dsh-cordis-host-runner' }], live: [], cards: [], guide: [], 'cards-wsl': [], 'tool-overrides': [], 'runtime-update': [], 'own-row-fails': [],
  misbehaving: [{ id: 'misbehaving', name: fixture('misbehaving-plugin.mjs') }],
  'broken-plugin': [{ id: 'broken', name: fixture('broken-plugin.mjs') }],
}[scenario];
assert.ok(extra, `unknown scenario ${scenario}`);
const ptcPatch = declared('@deepseek-ai/dsh-web-app/presets/ptc.patch.yml');
const runtimeBase = JSON.stringify(pathToFileURL(path.join(modules, 'package.json')).href);
const bindPresetBase = rows => {
  for (const row of rows ?? []) {
    if (row?.config?.customSkillDirs && Array.isArray(row.config.customSkillDirs)) {
      row.config.customSkillDirs = row.config.customSkillDirs.map(entry =>
        entry && typeof entry.__jsExpr === 'string' && entry.__jsExpr.includes('createRequire(baseUrl)')
          ? { __jsExpr: entry.__jsExpr.replaceAll('createRequire(baseUrl)', `createRequire(${runtimeBase})`) }
          : entry);
    }
    if (Array.isArray(row?.insert)) bindPresetBase(row.insert);
    if (Array.isArray(row?.config)) bindPresetBase(row.config);
    if (Array.isArray(row?.config?.plugins)) bindPresetBase(row.config.plugins);
  }
};
bindPresetBase(ptcPatch);
const patches = [
  ...declared('@deepseek-ai/dsh-base/cordis.patch.yml'),
  { insert: [{ id: 'agent-preset-registry', name: '@deepseek-ai/dsh-agent-preset-registry', config: { default: 'ptc' } }] },
  ...ptcPatch,
  { insert: [{ id: 'deeper-ptc-settings', name: 'dsh-deeper-ptc', config: {
    creativeMode: scenario === 'creative',
    environment: useWsl ? 'wsl' : process.platform === 'win32' ? 'powershell' : 'bash', wslDistribution: '',
    ...scenario === 'tool-overrides' ? {
      disabledShellTools: [process.platform === 'win32' ? 'pwsh' : 'bash'],
      toolOverrides: [{ tool: 'todo_write', row: 'tool-todo', replacement: 'profile_todo' }],
    } : {},
  } }] },
  ...extra.length ? [{ insert: extra }] : [],
];
if (scenario === 'live') {
  // Only the real-model scenario uses the host's credential provider. Sessions and project files remain isolated.
  const credentials = patches.flatMap(patch => patch.insert ?? []).find(row => row.id === 'credentials');
  credentials.config = { ...credentials.config, path: path.join(accountHome, '.credentials.yaml') };
}
let updateFile, updateSource;
if(scenario==='runtime-update'){
 updateSource=readFileSync(path.join(modules,'@deepseek-ai/dsh-web-app/presets/ptc.patch.yml'),'utf8');
 updateFile=path.join(home,'current-official.patch.yml');
 writeFileSync(updateFile,updateSource);
 process.env.DSH_DEEPER_PTC_PRESET=updateFile;
}
const { boot } = await load('@deepseek-ai/dsh-app-boot');
const ctx = await boot('dsh', config, patches, async host => { host.loader.internal = undefined; }, pathToFileURL(modules + path.sep).href);
await ctx.get('loader')?.await();
const presets = ctx.get('agentPresets');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const inventoryOf = async id => (await presets.compositionInventory()).find(row => row.id === id);
for (let i = 0; i < 200 && (await inventoryOf('deeper-ptc')) === undefined; i++) await sleep(25);
if (scenario === 'own-row-fails') for (let i = 0; i < 200 && (await inventoryOf('deeper-ptc'))?.broken; i++) await sleep(25);
assert.equal((await inventoryOf('ptc')).broken, undefined, 'the official preset itself must mount');
assert.equal((await inventoryOf('deeper-ptc')).broken, undefined, 'Deeper PTC must mount');
if (scenario === 'live') {
  const { runBehaviorCases } = await import('./live-behavior.mjs');
  await runBehaviorCases(ctx, presets, home, await load('@deepseek-ai/dsh-llm'));
  process.exit(0);
}

const { listTools } = await import('../lib/tools/tool-service.mjs');
const view = async id => {
  const lease = await presets.acquireScope(id);
  await sleep(500);
  const runCode = ctx.tools.get('run_code', lease.key);
  const toolStep = runCode === undefined ? undefined : { agent: lease.key, declarations: [runCode] };
  const assembly = await ctx.systemPrompt.assemble({ scope: lease.key, ...(toolStep ? { toolStep } : {}) });
  const sdk = assembly.sections.find(section => section.name === 'tools:sdk')?.text ?? '';
  return { scope: lease.key, tools: new Map(listTools(ctx.tools, lease.key).map(tool => [tool.name, tool])), assembly, sdk,
    sections: new Map(assembly.sections.map(section => [section.name, section.text])),
    commands: [...(await ctx.get('commands')?.list?.({ scope: lease.key, ...{} }) ?? [])].map(row => row.name).sort() };
};
const official = await view('ptc');
// definitions(scope) includes conditional tools. Verify their actual eligibility
// before excluding them from the unconditional official inventory.
const globalPluginTools = new Set(['ui_card']);
const ordinary = { id: 'ordinary', session: { id: 'ordinary', header: { agentPreset: 'ptc' },
  seq: 0, inheritedEventCount: 0, snapshotEvents: () => [] } };
for (const name of ['deep_group', 'virtual_dsh']) {
  if (!official.tools.has(name)) continue;
  const registration = typeof ctx.tools.registered === 'function'
    ? ctx.tools.registered(name, ordinary)
    : ctx.tools.view(ordinary).registrations.get(name);
  assert.equal(typeof registration?.when, 'function', name + ' needs a session predicate');
  assert.equal(await registration.when({ agent: ordinary }), false, name + ' must stay out of ordinary PTC');
  globalPluginTools.add(name);
}
const {toolDirectory}=await import('../lib/tools/official-names.mjs');
const {parseOfficialPreset}=await import('../lib/preset/upstream.mjs');
const officialRows=[];
const collect=rows=>{for(const row of rows){if(row.group===true)collect(row.config);else officialRows.push({name:row.name,toolName:row.config?.toolName});}};
collect(parseOfficialPreset(readFileSync(path.join(modules,'@deepseek-ai/dsh-web-app/presets/ptc.patch.yml'),'utf8')).plugins);
const attribution=toolDirectory(()=>ctx.get('loader'),{modules:officialRows,base:pathToFileURL(path.join(modules,'package.json')).href});
const missedOfficial=[...official.tools.keys()].filter(name=>!name.startsWith('misbehaving_')&&!globalPluginTools.has(name)&&!attribution.isOfficial(name));
assert.deepEqual(missedOfficial,[],'all tools in the installed official-only composition must be identified as official');

const deep = await view('deeper-ptc');
assert.ok(official.tools.has('ui_card') && deep.tools.has('ui_card'), 'conversation cards are profile-wide');
assert.ok(!official.tools.has('project_cards'), 'project cards are scoped to Deeper PTC');
const names = tools => [...tools.keys()].sort();
const inSdk = (side, name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'u').test(side.sdk);

if (scenario === 'creative' || scenario === 'deep-skills') {
  const enabled = scenario === 'creative';
  assert.equal(deep.sections.has('deeper-ptc:plugin-lab'), enabled);
  assert.ok(!official.sections.has('deeper-ptc:plugin-lab'));
  const cordisPreset = readFileSync(path.join(modules, '@deepseek-ai/dsh-web-app/presets/cordis.patch.yml'), 'utf8');
  const inspectTools = cordisPreset.includes('@deepseek-ai/dsh-tool-cordis')
    ? ['cordis_inspect'] : ['cordis_inspect_list', 'cordis_inspect_query'];
  for (const tool of inspectTools) {
    assert.equal(deep.tools.has(tool), enabled, tool);
    assert.ok(!official.tools.has(tool), tool + ' leaked into the official scope');
  }
  const skillsIn = async scope => (await ctx.skills.list({ scope, cwd: home })).map(row => row.name);
  const active = await skillsIn(deep.scope);
  const ordinary = await skillsIn(official.scope);
  for (const name of ['deeper-ptc-cards', 'deeper-ptc-card-examples']) assert.ok(active.includes(name), name);
  // The host moved its documentation to dsh-doc in rc.5. Check the installed
  // directories, retaining coverage of installations with the older skill set.
  const hostSkills = path.join(modules, '@deepseek-ai/dsh-agent-preset/skills');
  const documentation = readdirSync(hostSkills, { withFileTypes: true }).filter(row => row.isDirectory());
  assert.ok(documentation.length, 'host skills exist');
  for (const { name } of documentation) {
    assert.equal(active.includes(name), enabled || ordinary.includes(name), name);
  }
  const { PLUGIN_SKILLS } = await import('../lib/skill/plugin-skills.mjs');
  for (const [id] of PLUGIN_SKILLS) {
    const name = 'deeper-ptc-' + id;
    const loaded = await ctx.skills.get(name, { scope: deep.scope, cwd: home });
    assert.ok(loaded.content.length > 100 && loaded.resourceBase.kind === 'directory');
    for (const reference of loaded.content.matchAll(/\]\((examples\/[^)]+)\)/gu))
      assert.ok(readFileSync(path.join(loaded.resourceBase.path, reference[1])).length > 0);
    assert.ok(active.includes(name));
    assert.ok(!ordinary.includes(name));
  }
  console.log('ok  scoped tools, skill discovery, bodies and example paths; creative mode: ' + enabled);
  process.exit(0);
}

if (scenario === 'tool-overrides') {
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  assert.ok(official.tools.has(shell), 'the official scope keeps its shell');
  assert.ok(!deep.tools.has(shell) && !inSdk(deep, shell), 'the inherited shell is hidden in Deeper PTC too');
  assert.ok(official.tools.has('todo_write') && !deep.tools.has('todo_write'), 'a non-shell row and its inherited tool can be replaced');
  assert.match(deep.sections.get('deeper-ptc:tool-overrides'), /profile_todo.*unavailable/u);
  const remove = ctx.tools.register({
    name: 'profile_todo', description: 'Test replacement supplied by a profile plugin',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: () => 'test replacement',
  });
  try {
    const updated = await view('deeper-ptc');
    assert.ok(updated.tools.has('profile_todo'));
    assert.match(updated.sections.get('deeper-ptc:tool-overrides'), /Use .profile_todo./u);
    assert.ok(!updated.tools.has('todo_write'));
  } finally {
    remove();
  }
  console.log('ok  scoped shell opt-out and non-shell replacement, including a provider loaded later');
  process.exit(0);
}

if (scenario === 'cards' || scenario === 'guide' || useWsl) {
  const { CARD_COMMAND, CARD_TOOL } = await import('../lib/cards/cards.mjs');
  const { PROJECT_COMMAND, PROJECT_TOOL } = await import('../lib/project/project-context.mjs');
  const { setSandboxMode } = await load('@deepseek-ai/dsh-sandbox-policy');
  if (scenario === 'guide') {
    const { LlmAdapter } = await load('@deepseek-ai/dsh-llm');
    class GuideAdapter extends LlmAdapter {
      calls = 0;
      async *stream() {
        this.calls++;
        const text = this.calls === 1 ? 'Which runtime does your project support?' : 'Noted: Node 24. I will propose the runtime setting.';
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'text-delta', index: 0, text };
        yield { type: 'block-end', index: 0, block: { type: 'text', text } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      }
    }
    ctx.llm.registerAdapter(['guide-test'], new GuideAdapter());
  }
  const { agent, dispose } = await ctx.agents.create({
    sessionId: 'deeper-ptc-card-host-check',
    meta: { cwd: home, agentPreset: 'deeper-ptc' },
    ...scenario === 'guide' ? { agentOptions: { provider: 'guide-test', model: 'offline' } } : {},
    setup: async agentCtx => { await presets.mount(agentCtx, 'deeper-ptc'); },
  });
  try {
    const signal = AbortSignal.timeout(30_000);
    const assembleProject = async () => {
      const assembled = await ctx.systemPrompt.assemble({ agent, scope: agent, signal });
      assert.ok(assembled.sections.some(section => section.text.includes('Before each run_code') || section.text.includes('run_code')), 'the mounted persona requires visible progress');
      assert.match(assembled.sections.find(section => section.name === 'deeper-ptc:conversation-cards')?.text ?? '', /Proactively use ui_card/u);
      const rules = assembled.sections.find(section => section.name === 'deeper-ptc:project-cards')?.text ?? '';
      const state = assembled.contexts?.find(section => section.name === 'deeper-ptc:project-cards-state')?.text ?? '';
      return [rules, state].filter(Boolean).join('\n');
    };
    assert.match(await assembleProject(), /Only after the task card is confirmed, start setup/u);
    const run = async (name, payload) => (await ctx.commands.execute(agent, `/${name} ${JSON.stringify(payload)}`, [], signal)).result;
    if (scenario === 'guide') {
      assert.match(await assembleProject(), /Only after the task card is confirmed, start setup/u);
      const seen = [];
      const off = ctx.on('session/event', (session, event) => {
        if (session !== agent.session) return;
        if (event.type === 'user/message') {
          const text = (event.data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
          if (text) seen.push({ role: 'user', text });
        }
        if (event.type === 'assistant/message') {
          const content = event.data.message?.content ?? [];
          seen.push({ role: 'assistant', text: content.filter(block => block.type === 'text').map(block => block.text).join('\n'),
            calls: content.filter(block => block.type === 'tool-call').map(block => block.name) });
        }
      });
      const until = async (what, ok) => {
        for (let i = 0; i < 250 && !ok(); i++) await sleep(40);
        assert.ok(ok(), `${what}: ${JSON.stringify(seen)}`);
      };
      try {
        const start = await run(PROJECT_COMMAND, { op: 'guide-start', serverNotice: true });
        assert.equal(start.kind, 'success', start.text);
        const guiding = await assembleProject();
        assert.match(guiding, /Setup is already underway/u);
        assert.doesNotMatch(guiding, /Only after the task card is confirmed, start setup/u);
        await until('guide-start reaches the main conversation and the offline model answers',
          () => seen.some(row => row.role === 'assistant' && row.text.includes('Which runtime')));
        await agent.whenIdle();
        assert.ok(seen.some(row => row.role === 'user' && row.text.includes('[Project cards: the user asks you to guide setting up the project cards]')),
          'guide-start steers the project request into the main conversation');
        const reply = await run(PROJECT_COMMAND, { op: 'guide-reply', message: 'Node 24', serverNotice: true });
        assert.equal(reply.kind, 'success', reply.text);
        await until('guide-reply reaches the model and it answers',
          () => seen.some(row => row.role === 'assistant' && row.text.includes('Noted: Node 24')));
        await agent.whenIdle();
        assert.ok(seen.some(row => row.role === 'user' && row.text.includes('User input: Node 24')),
          'guide-reply continues the main conversation with the user input');
        const deferred = await run(PROJECT_COMMAND, { op: 'setup-defer' });
        assert.equal(deferred.kind, 'success', deferred.text);
        const project = ctx.sessionProjections.snapshot(agent.session, ['deepPtcProject']).values.deepPtcProject;
        assert.equal(project.setupStatus, 'deferred', JSON.stringify(project));
        console.log('ok  project setup guidance states and real main-chat guide turns');
      } finally { off(); }
      process.exit(0);
    }
    const tool = getTool(ctx.tools, CARD_TOOL, agent);
    const expectedShell = useWsl || process.platform !== 'win32' ? 'bash' : 'pwsh';
    const command = useWsl ? 'test -n "$WSL_DISTRO_NAME"' : expectedShell === 'pwsh'
      ? 'if (-not $PSVersionTable.PSVersion) { exit 1 }' : 'test -n "$BASH_VERSION"';
    const show = () => tool.execute({ action: 'show', id: 'shell', title: 'Host check', note: 'Verify the active shell',
      actions: [{ id: 'check', label: 'Check shell', run: { command } }] }, { agent });
    const press = async () => {
      const { rev } = await show();
      return run(CARD_COMMAND, { id: 'shell', revision: rev, action: 'act', key: 'check', via: 'parity' });
    };
    setSandboxMode(agent.session, 'danger-full-access');
    const guard = ctx.tools.guard(exec => exec.agent === agent && exec.name === expectedShell ? 'host test guard denied' : undefined);
    try { assert.match((await press()).text, /host test guard denied/u); }
    finally { guard(); }
    if (useWsl) {
      setSandboxMode(agent.session, 'read-only');
      assert.match((await press()).text, /confined Windows sandbox/u);
      setSandboxMode(agent.session, 'danger-full-access');
    }
    const shellResult = await press();
    assert.equal(shellResult.kind, 'success', shellResult.text);

    const cardsFile = path.join(home, 'PROJECT-CARDS.md');
    const submit = await run(PROJECT_COMMAND, { op: 'submit', path: cardsFile, baseVersion: null, title: 'Rules', items: ['Use the test workspace'] });
    assert.equal(submit.kind, 'success', submit.text);
    const project = getTool(ctx.tools, PROJECT_TOOL, agent);
    const { proposal } = await project.execute({ action: 'propose', card: 'rules', items: [{ id: 'R1', text: 'Use the isolated test workspace' }] }, { agent });
    assert.equal((await run(PROJECT_COMMAND, { op: 'approve', proposal })).kind, 'success');
    assert.match(readFileSync(cardsFile, 'utf8'), /Use the isolated test workspace/u);
    assert.match(await assembleProject(), /Use the isolated test workspace/u);
    assert.doesNotMatch(await assembleProject(), /Only after the task card is confirmed, start setup/u);
    console.log(`ok  real host card command (${useWsl ? 'WSL' : expectedShell}), host policy denial, and project proposal approval`);
  } finally {
    await dispose();
  }
  process.exit(0);
}

if (scenario === 'own-row-fails') {
  assert.deepEqual(names(deep.tools), names(official.tools), 'safe mode offers the official tools');
  assert.ok(!deep.tools.has('deep_ptc_tools'));
  console.log('ok  a Deeper PTC row that cannot load: safe mode with the official tools');
  process.exit(0);
}

assert.ok(deep.tools.has('project_cards'), 'the Deeper PTC scope registers its project tool');
const features = new Set(['deep_ptc_tools', 'project_cards', 'ui_card', 'task', 'board', 'context']);
const featureTools = new Set(['ask_user_question', 'skill']);
const externals = names(official.tools).filter(name => name.startsWith('misbehaving_'));
const skill = deep.tools.get('skill').parameters;
const officialSkill = official.tools.get('skill').parameters;
assert.deepEqual(skill.required, officialSkill.required);
assert.deepEqual(skill.properties.name, officialSkill.properties.name);
assert.equal(skill.properties.ref.type, 'string');
assert.equal(skill.properties.offset.type, 'integer');
assert.ok(official.tools.has('ask_user_question') && deep.tools.has('ui_card'), 'the one card tool replaces the blocking question');
assert.deepEqual(names(official.tools).filter(name => name !== 'ask_user_question' && !deep.tools.has(name)), [], 'no other official tool is missing');
assert.deepEqual(names(deep.tools).filter(name => !official.tools.has(name) && !features.has(name)), [], 'no unexpected tool is added');
for (const name of names(official.tools)) {
  if (featureTools.has(name)) continue;
  const left = official.tools.get(name);
  const right = deep.tools.get(name);
  assert.deepEqual(right.parameters, left.parameters, `${name} keeps its official parameters`);
  // The shell tool's description stays official too; only its executor differs.
  assert.equal(right.description, left.description, `${name} keeps its official description`);
}
const hidden = names(deep.tools).filter(name => inSdk(official, name) && !inSdk(deep, name));
assert.deepEqual(hidden.filter(name => name !== 'ask_user_question' && !externals.includes(name)), [], 'official tools stay in the SDK');
const persona = /^persona|^deeper-ptc:|^tools:sdk$|^system-prompt:persona/u;
const changed = [...official.sections].filter(([name, text]) => !persona.test(name) && deep.sections.has(name) && deep.sections.get(name) !== text).map(([name]) => name);
const missing = [...official.sections.keys()].filter(name => !deep.sections.has(name));
assert.deepEqual(missing, [], 'no official prompt section is lost');
console.log(`ok  ${names(official.tools).length} shared tools: same names, parameters and descriptions except ${[...featureTools]}`);
console.log(`ok  shared tools present in the SDK; prompt sections differing: ${JSON.stringify(changed)}`);
if (scenario === 'misbehaving') {
  assert.deepEqual(hidden.sort(), externals, 'third-party tools are on demand');
  assert.ok(deep.sections.has('misbehaving:note'), 'the plugin\'s own prompt section is kept');
  assert.ok(deep.sdk.length < official.sdk.length, 'on-demand tools shrink the SDK');
  console.log(`ok  third-party tools on demand; SDK ${official.sdk.length} -> ${deep.sdk.length} chars`);
}
if(scenario==='runtime-update'){
 const marker = /(          - id: tool-registry-ptc\r?\n            name: '@deepseek-ai\/dsh-tool-registry-ptc'\r?\n)/u;
 const probe = "          - id: runtime-update-probe\n            name: '" + fixture('misbehaving-plugin.mjs') + "'\n";
 const updatedSource = updateSource.replace(marker, match => match + probe);
 assert.notEqual(updatedSource, updateSource, 'the update probe changes the installed declaration');
 writeFileSync(updateFile,updatedSource);
 await presets.resolve('deeper-ptc');
 const updated = await view('deeper-ptc');
 assert.ok(updated.sections.has('misbehaving:note'), 'detect changed installed declarations and publish the new preset automatically');
 assert.ok(!deep.sections.has('misbehaving:note'), 'leased old generations remain unchanged');
 console.log('ok  installed declaration changed: new preset generation reflects the change; old scope retained');
}
process.exit(0);
