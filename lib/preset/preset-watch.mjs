// Publish the Deeper PTC preset and keep it current, without ever holding the Host boot.
//
// - The first publication runs in the background; a Deeper PTC conversation waits for it through the
//   resolve check (lib/freshness.mjs), so a slow preset registry delays that conversation only.
// - A preset the host refuses to mount turns on safe mode (`health`), which keeps the selected shell
//   unless the execution rows are what failed.
// - Settings changes and changed upstream declarations publish a new generation; open conversations
//   keep the one they leased.
// - Session-scoped preset identity: external consumers that do not know deeper-ptc see the base id.
//
// Split from lib/index.mjs (apply), unchanged.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CREATIVE_PRESET_ID } from '../creative/creative.mjs';
import { BASE_DECLARATION_SPECIFIER, creativePresetUrl, officialPresetUrl } from './upstream.mjs';
import { resolveHost } from '../core/host.mjs';
import { presetLifecycle } from '../core/lifecycle.mjs';
import { installPresetCompat } from './preset-compat.mjs';
import { checkBeforeResolve } from './freshness.mjs';
import { classifyDiagnosis, touchesExecution } from './preset-health.mjs';
import { settingsOf } from '../core/settings.mjs';
import { notePresetDiagnosis } from '../core/layer-failures.mjs';
import { buildPreset } from './preset-build.mjs';
import { personaSourcePath } from './persona-source.mjs';
import { personaDigest } from './persona-source.mjs';

/**
 * @param health - `{ safeMode, reason, keepsExecution }`, shared with apply(): the virtual DSH follows
 *   safe mode too.
 */
export function publishPreset(ctx, config, health) {
  const lifecycle = presetLifecycle(
    definition => ctx.agentPresets.register(definition),
    () => buildPreset(ctx, config, health),
    error => {
      ctx.logger.error('Deeper PTC environment update failed: %s', error.message);
      notePresetDiagnosis(`preset build failed: ${error.message}`);
    },
  );
  ctx.effect(() => () => lifecycle.dispose());
  // Session-scoped preset identity: report the native deeper-ptc id first; an external
  // consumer that does not declare support for it gets the base preset id instead.
  const compat = installPresetCompat(ctx, () => {
    if (config.presetCompat.get() === false) return { enabled: false };
    let support = {};
    try {
      const raw = config.presetSupport.get();
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) support = raw;
    } catch { /* keep the empty override list */ }
    return { enabled: true, nativeIds: ['deeper-ptc'], fallback: config.presetFallback.get() || 'ptc', support };
  });
  ctx.effect(() => () => compat.dispose(), 'Deeper PTC: session-scoped preset identity');
  // A preset the host refuses to mount would leave its sessions unusable, so fall back to the official
  // composition with the persona. Only rows that failed count: a row still waiting for a service can
  // come up by itself, and its absence costs that row's feature, not the preset. Not awaited: reading
  // the diagnosis waits for the host tree.
  const verify = async () => {
    const row = (await ctx.agentPresets.compositionInventory?.())?.find(candidate => candidate.id === 'deeper-ptc');
    const { failed, pending } = classifyDiagnosis(row?.broken);
    notePresetDiagnosis(`preset deeper-ptc: rows=${Array.isArray(row?.rows) ? row.rows.length : '?'} failed=[${failed.join('; ')}] pending=[${pending.join('; ')}]`);
    if (pending.length > 0) ctx.logger.info('Deeper PTC: rows waiting for host services, kept in the preset: %s', pending.join('; '));
    if (health.safeMode || failed.length === 0) return;
    const reason = failed.join('; ');
    ctx.logger.warn('Deeper PTC: preset cannot mount (%s); using safe mode until settings or upstream presets change', reason);
    health.safeMode = true;
    health.reason = reason;
    // Safe mode keeps the selected shell unless the execution rows are what failed: falling back to
    // the official shell would quietly switch WSL users to PowerShell.
    health.keepsExecution = !failed.some(touchesExecution);
    await lifecycle.refresh();
  };
  const refreshed = () => lifecycle.refresh().then(() => { void verify().catch(() => {}); });
  // Read the installed declarations, not fixture versions. Refresh only when our settings or
  // upstream declaration bytes change. Existing sessions keep their leased preset generation.
  // The check runs when settings change and once before each Deeper PTC conversation starts; no timer.
  const signature = async () => {
    const read = url => {
      try { return readFileSync(fileURLToPath(url), 'utf8'); } catch { return ''; }
    };
    const document = async id => {
      try { return JSON.stringify(await ctx.agentPresets.readDocument?.(id)); } catch { return ''; }
    };
    const settings = settingsOf(ctx, config);
    return [JSON.stringify(settings), await document('ptc'), settings.pluginLab ? await document(CREATIVE_PRESET_ID) : '',
      read(officialPresetUrl()), read(resolveHost(BASE_DECLARATION_SPECIFIER)), settings.pluginLab ? read(creativePresetUrl()) : '',
      // The path alone is in the settings JSON; the content is what a persona edit changes.
      personaDigest(personaSourcePath(settings))].join('\0');
  };
  let previous;
  // The first publication runs in the background. A Deeper PTC conversation waits for it through the
  // resolve check below, so a slow preset registry delays that conversation, never the Host boot.
  const published = (async () => {
    try { previous = await signature(); } catch (error) {
      ctx.logger.warn('Deeper PTC: could not read the upstream presets at start (%s)', error.message);
    }
    // A failed publication is reported by the lifecycle and retried on the next change.
    await refreshed().catch(() => {});
  })();
  let detecting;
  let active = true;
  // Concurrent callers share one check, so several conversations opening together read once.
  // A host call that never settles must not wedge detection for the rest of the process: the check
  // gives up after this long and frees its slot so a later change can try again.
  const DETECT_TIMEOUT_MS = 15_000;
  const detect = () => {
    if (detecting !== undefined) return detecting;
    let abandoned = false;
    const run = (async () => {
      try {
        await published;
        const current = await signature();
        if (abandoned || !active || current === previous) return;
        previous = current;
        health.safeMode = false;
        health.reason = '';
        health.keepsExecution = false;
        await refreshed().catch(() => {});
      } catch (error) {
        if (!abandoned) ctx.logger.warn('Deeper PTC: upstream detection failed (%s); retaining the active preset', error.message);
      }
    })();
    let timer;
    const timed = Promise.race([run, new Promise(resolve => {
      timer = setTimeout(() => {
        abandoned = true;
        ctx.logger.warn('Deeper PTC: upstream detection timed out; retaining the active preset');
        resolve();
      }, DETECT_TIMEOUT_MS);
    })]);
    const guarded = timed.finally(() => {
      clearTimeout(timer);
      if (detecting === guarded) detecting = undefined;
    });
    detecting = guarded;
    return guarded;
  };
  ctx.on('loader/volatile-update', () => { void detect(); });
  const restoreResolve = checkBeforeResolve(ctx.agentPresets, detect);
  ctx.effect(() => () => { active = false; restoreResolve(); });
}
