// The host's plugin-record writer, wherever the installed Harness keeps it.
//
// `@deepseek-ai/dsh-session` exported `appendPluginRecord` through the 0.2.2 RC line. The alpha line
// moved it (with `pluginRecordOf`) to `@deepseek-ai/dsh-session-store`, leaving `dsh-session` with the
// session log, its events and their validation. Nothing about the call changed: it is still
// `appendPluginRecord(session, type, data)`.
//
// The list below is capability order, not a version test: the first package that actually carries the
// function wins, so a host that moves it again needs one new line here. Both packages are optional at
// runtime — a host that has neither gets one readable error instead of an undefined call.
import { importHost } from './host.mjs';

/** Packages that have carried the plugin-record writer, newest location first. */
export const RECORD_SOURCES = ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session'];

/**
 * Resolve the plugin-record writer from the installed Harness.
 * @param options - `{ load }`: the module loader, for tests; defaults to the real host.
 * @returns the writer function.
 */
export async function pluginRecordWriter({ load = importHost } = {}) {
  const tried = [];
  for (const specifier of RECORD_SOURCES) {
    let module;
    try { module = await load(specifier); } catch (error) { tried.push(`${specifier}: ${error.message}`); continue; }
    if (typeof module?.appendPluginRecord === 'function') return module.appendPluginRecord;
    tried.push(`${specifier}: no appendPluginRecord export`);
  }
  throw new Error(`the installed Harness exposes no plugin-record writer (${tried.join('; ')})`);
}
