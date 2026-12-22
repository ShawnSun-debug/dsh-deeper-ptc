import z from '@deepseek-ai/schemastery';
import { failOpen, installToolCompatibility, officialToolSource } from './tool-policy.mjs';
import { bindRuntime, startLayer } from '../core/layer.mjs';
import { toolDirectory } from './official-names.mjs';
import { DIRECTORY_TOOL, RESET_COMMAND, STATE_EVENT, searchCatalog, toolSchema } from './tool-catalog.mjs';
import { registerState, resetText, rootToolState, sessionRecords } from './tool-state.mjs';
import { createSkillStore } from '../skill/skill-store.mjs';
import { directorySkillEntries } from './skill-directory.mjs';
import { sdkFoldRuntime } from './sdk-fold.mjs';
import { loadSdkRenderer } from './sdk-provider.mjs';
import { listTools } from './tool-service.mjs';
import { createMcpMask, mcpMaskMode } from './mcp-mask.mjs';
import { createMcpCache, mcpCacheMode } from './mcp-cache.mjs';
import { trimDocComments } from './sdk-trim.mjs';
import { importHost } from '../core/host.mjs';
import { registerPanelCommand } from '../core/command-bridge.mjs';

export const name = 'deeper-ptc-tool-compatibility';
// Discovery and quarantine are an optional layer: a failed preset row rejects the whole preset mount,
// and a row waiting on a service is reported as unusable. So this row needs nothing itself and runs the
// layer in a child fiber; if that fails or never starts, the official PTC tools simply stay as they are.
export const inject = [];
const REQUIRED = ['tools', 'systemPrompt', 'commands', 'sessionProjections'];
export const Config = z.object({ enabled: z.boolean().default(true), preferences: z.any().default([]),
  compact: z.boolean().default(true), officialModules: z.any().default([]), sdkProvider: z.string().default('@deepseek-ai/dsh-tool-registry-ptc'),
  skillProvider: z.string().default('@deepseek-ai/dsh-tool-skill') });

export function apply(ctx, config) {
  if (!config.enabled) return;
  // The prompt baseline waits for this row's fold before freezing a system prompt (lib/tools/sdk-fold.mjs).
  const token = {};
  if (config.compact) ctx.effect(() => { sdkFoldRuntime.loading.add(token); return () => sdkFoldRuntime.loading.delete(token); });
  const missing = REQUIRED.filter(service => ctx.get(service) === undefined);
  if (missing.length > 0) ctx.logger.info('Deeper PTC: tool discovery and quarantine wait for %s', missing.join(', '));
  void startLayer(ctx, { name: 'deeper-ptc-tool-compatibility-layer', inject: REQUIRED, apply: child => install(child, config) },
    'Deeper PTC: tool discovery and quarantine are off (%s); official tools are unaffected')
    .then(() => sdkFoldRuntime.loading.delete(token));
}

async function install(ctx, config) {
  const root = rootToolState();
  let projection = root?.projection;
  let write = root?.write;
  if (root === undefined) {
    const appendPluginRecord = await sessionRecords();
    projection = await registerState(ctx);
    ctx.effect(() => () => projection.dispose());
    write = (session, value) => appendPluginRecord(session, STATE_EVENT, value);
  }
  const directory = toolDirectory(() => ctx.get('loader'), { modules: config.officialModules, base: ctx.baseUrl });
  let renderer;
  if (config.compact) {
    try { renderer = await loadSdkRenderer(config.sdkProvider, importHost); }
    catch (error) { ctx.logger?.warn?.('Deeper PTC: SDK renderer unavailable (%s); the host catalog is only trimmed', error?.message); }
  }


  // The switch belongs to the profile config; this row reads it through the shared mode reader because
  // the row config is derived from settings and carries no switch of its own.
  const mask = createMcpMask({ mode: config.mcpMask ?? mcpMaskMode() });
  // Both switches are published by the profile plugin, because this row's config is derived and
  // carries neither; the cache reads the same storage folder as the other stores.
  // A storage folder that cannot even be named (no home directory) must not take the tool directory
  // down with it: without a cache, search and load simply keep reading the live registry.
  let cache;
  try { cache = createMcpCache({ mode: config.mcpCache ?? mcpCacheMode(), mask, logger: ctx.logger }); }
  catch (error) { ctx.logger?.warn?.('Deeper PTC: MCP definition cache unavailable (%s); the tool directory reads the registry', error?.message); }
  const state = installToolCompatibility(ctx, { preferences: config.preferences, directory, storage: {
    read: session => projection.stateOf(session),
    write,
  // Aliases stay off: a registered wrapper is a second entry in the host's own table, and `compacted()`
  // only replaces a section whose text it rendered itself — so the doubled table would survive untouched
  // and the prompt would grow. Trimming descriptions and schemas is the part that shrinks it.
  }, mask, cache, aliases: false });
  if (root === undefined) registerPanelCommand(ctx, { name: RESET_COMMAND, description: '重载所有工具状态 / Reload all tool states',
    handler: ({ agent }) => ({ kind: 'success', text: resetText(state.reset(agent)) }) });
  ctx.tools.register({ name: DIRECTORY_TOOL,
    description: 'Find tools or skills by function without loading all schemas. search returns compact tool summaries; load reveals complete schemas for selected tool names; skills returns summaries to load with the skill tool. Never executes task tools or reads skill bodies.',
    parameters: { type: 'object', additionalProperties: false, properties: {
      action: { type: 'string', enum: ['search', 'load', 'skills'] }, query: { type: 'string' },
      names: { type: 'array', items: { type: 'string' } }, offset: { type: 'integer' }, limit: { type: 'integer' },
    }, required: ['action'] },
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      if (args.action === 'load') return state.load(exec.agent, args.names, exec.toolSet);
      if (args.action === 'search') return state.search(exec.agent, args, exec.toolSet);
      if (args.action !== 'skills') throw new Error('Unknown directory action');
      const skills = ctx.get('skills');
      const loader = listTools(ctx.tools, exec.agent, exec.toolSet)
        .find(def => officialToolSource(def) === config.skillProvider || directory.namesOf(config.skillProvider).has(def.name));
      const loadWith = loader?.name ?? 'skill';
      const workingDirectory = ctx.get('workingDirectory');
      const lookup = { scope: exec.agent, signal: exec.signal, cwd: workingDirectory ? await workingDirectory.ensure(exec.agent, exec.signal) : undefined };
      let source;
      try { source = await directorySkillEntries({ skills, lookup, hidden: createSkillStore().hidden() }); }
      catch (error) { return { available: false, results: [], note: 'Skill discovery failed: ' + error.message }; }
      return { available: true, ...searchCatalog(source.entries, args.query, args.offset, args.limit), loadWith,
        note: source.origin === 'disk'
          ? 'The host skill service was unavailable; entries were read from the local skill roots (~/.dsh/skills and ~/.agents/skills). Load the exact selected name through the skill tool, then follow its instructions.'
          : 'Load the exact selected name through the official skill tool, then follow its instructions. Reuse instructions already in context.' };
    },
  });
  // Fold third-party tools out of the host's rendered SDK and shorten its doc comments.
  const compacted = failOpen(ctx, 'tool catalog', (assembly, context) => {
    const section = assembly.sections.find(item => item.name === 'tools:sdk');
    if (section === undefined) return assembly;
    let text = section.text;
    if (config.compact && renderer !== undefined && typeof state?.sdkDefinitions === 'function') {
      const viewer = context?.agent ?? context?.scope;
      const toolSet = context?.toolSet ?? context?.toolStep;
      const kept = state.sdkDefinitions(viewer, toolSet, true);
      const live = listTools(ctx.tools, viewer, toolSet);
      const keptNames = new Set(kept.map(def => def.name));
      if (live.some(def => !keptNames.has(def.name))) {
        const format = ctx.get('ptcRuntime')?.programFormat ?? 'function-body';
        text = renderer.renderToolsSdk(kept.map(toolSchema), format);
      }
    }
    text = trimDocComments(text);
    if (text === section.text) return assembly;
    return { ...assembly, sections: assembly.sections.map(item => item === section ? { ...item, text } : item) };
  });
  // The trim edits the section's own text, so it needs neither the renderer nor the scope: register it
  // unconditionally and let it return the assembly untouched when the host publishes no such section.
  ctx.effect(() => {
    const off = ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
      const assembly = await next();
      return compacted(assembly, context) ?? assembly;
    });
    return typeof off === 'function' ? off : () => {};
  });
  bindRuntime(ctx, sdkFoldRuntime, { fold: (assembly, context) => compacted(assembly, context) ?? assembly });
}
