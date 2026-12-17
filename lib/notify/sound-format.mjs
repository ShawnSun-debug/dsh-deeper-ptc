// Formats the Windows desktop player and the browser both decode.
export const SOUND_EXTENSIONS = ['.mp3', '.wav', '.m4a'];

/** Normalize a sound extension to its whitelisted dotted lowercase form, or undefined. */
export function soundExtension(value) {
  const text = String(value ?? '').toLowerCase();
  const ext = text.startsWith('.') ? text : '.' + text;
  return SOUND_EXTENSIONS.includes(ext) ? ext : undefined;
}
