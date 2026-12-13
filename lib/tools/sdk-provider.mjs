// The section the model programs against is rendered by the installed PTC registry, and the package that
// holds it was renamed between host releases: 0.2.x shipped `@deepseek-ai/dsh-tool-executor-ptc`, 0.3.0
// ships `@deepseek-ai/dsh-tool-registry-ptc` with the same `renderToolsSdk` export. A preset derived from
// an older upstream still carries the old name, so the renderer is resolved by probing the configured
// name and then every name the registry has shipped under.
const RENDERERS = ['@deepseek-ai/dsh-tool-registry-ptc', '@deepseek-ai/dsh-tool-executor-ptc'];

/** The configured provider name first, then each known registry name, without duplicates. */
export function sdkProviderNames(configured) {
  return [configured, ...RENDERERS]
    .filter((name, index, all) => typeof name === 'string' && name !== '' && all.indexOf(name) === index);
}

/**
 * The first reachable module that really renders the section, or undefined when none does. A name that
 * resolves to a module without `renderToolsSdk` is skipped rather than accepted: an older package under
 * the newer name would otherwise silence the whole layer.
 */
export async function loadSdkRenderer(configured, importHost) {
  for (const name of sdkProviderNames(configured)) {
    let module;
    try { module = await importHost(name); } catch { continue; }
    if (typeof module?.renderToolsSdk === 'function') return module;
  }
  return undefined;
}
