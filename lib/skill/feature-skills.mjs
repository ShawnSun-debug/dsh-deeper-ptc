// Feature ownership applies to visibility in the model's catalog. It does not force a skill body
// into every prompt or overwrite a saved user preference. The profile plugin owns the feature
// switches; this module reads them from the live profile entry so the skill subsystem follows them
// without a second binding site.
import { featureTree } from '../core/features.mjs';
import { runtimeBridge } from '../core/runtime-bridge.mjs';

export const featureSkills = Object.freeze({
  'deeper-ptc-cards': 'conversationCards',
  'deeper-ptc-card-examples': 'conversationCards',
  'deeper-ptc-question-cards': 'questionCards',
  'deeper-ptc-task-cards': 'taskSystem',
  'deeper-ptc-sleep': 'deepSleep',
  'deeper-ptc-project-cards': 'projectCards',
  'deeper-ptc-dsh-plugin-dev': 'creativeMode',
  'deeper-ptc-virtual-dsh-testing': 'virtualDsh',
});

export const visibilityRuntime = runtimeBridge('featureVisibility', { features: undefined });

export function managedSkill(name, features = visibilityRuntime.features) {
  if (!features || !Object.hasOwn(featureSkills, name)) return undefined;
  const feature = featureSkills[name];
  return { feature, locked: true, hidden: !features.effective(feature) };
}

export function hiddenSkills(preferences, features = visibilityRuntime.features) {
  if (!features) return preferences;
  const hidden = new Set(preferences);
  for (const name of Object.keys(featureSkills)) {
    if (managedSkill(name, features).hidden) hidden.add(name);
    else hidden.delete(name);
  }
  return [...hidden];
}

const PROFILE_ID = 'deeper-ptc-settings';
const PROFILE_NAME = 'dsh-deeper-ptc';

// Volatile fields reach a plugin as config references; raw loader options hold plain values.
function valueOf(config, name) {
  const value = config?.[name];
  return value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value;
}

function profileConfigOf(loader) {
  let entries;
  try { entries = [...loader?.entries?.() ?? []]; }
  catch { return undefined; }
  let fallback;
  for (const entry of entries) {
    const config = entry?.fiber?.effectiveConfig ?? entry?.options?.config;
    if (config === null || typeof config !== 'object') continue;
    if (entry?.options?.id === PROFILE_ID || entry?.options?.name === PROFILE_NAME) return config;
    // A renamed profile entry still carries the switches; keep it only as a fallback.
    if (fallback === undefined && typeof valueOf(config, 'conversationCards') === 'boolean') fallback = config;
  }
  return fallback;
}

/**
 * Point the runtime at this profile's live feature switches. Upstream binds the bridge from the
 * profile plugin; here the profile plugin is closed to other work, so the skill subsystem reads the
 * same switches from the loader entry. Without a profile entry (tests, other hosts) every skill stays
 * independently managed.
 */
export function bindFeatureVisibility(ctx) {
  let loader;
  try { loader = ctx?.get?.('loader'); }
  catch { return undefined; }
  if (typeof loader?.entries !== 'function') return undefined;
  if (profileConfigOf(loader) === undefined) return undefined;
  const features = featureTree(name => valueOf(profileConfigOf(loader), name));
  visibilityRuntime.features = features;
  return features;
}
