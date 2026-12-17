// Shared browser audio: the struck-bell tones and clip playback for notices and sound previews.
export function createAudio() {
  const NOTES = { ask: [[0, 659.25], [0.13, 987.77]], done: [[0, 523.25], [0.11, 659.25], [0.22, 783.99]] };
  const ENVELOPES = {
    notice: [[1, 0.16, 0.8], [2, 0.045, 0.5]],
    preview: [[1, 0.16, 0.5], [2, 0.045, 0.35]],
  };
  let context;
  function audioContext() {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Context) return undefined;
    context ??= new Context();
    void context.resume?.();
    return context;
  }
  function synth(name, level, envelope = 'notice') {
    const ctx = audioContext();
    if (ctx === undefined) return;
    for (const [start, frequency] of NOTES[name] ?? []) {
      for (const [ratio, base, seconds] of ENVELOPES[envelope] ?? ENVELOPES.notice) {
        const at = ctx.currentTime + 0.02 + start;
        const gain = ctx.createGain();
        const tone = ctx.createOscillator();
        tone.frequency.value = frequency * ratio;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, base * level), at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
        tone.connect(gain).connect(ctx.destination);
        tone.start(at);
        tone.stop(at + seconds + 0.05);
      }
    }
  }
  function playClip(row, level, { url, limit } = {}) {
    if (typeof Audio !== 'function') return false;
    try {
      const element = new Audio(url ?? '/deeper-ptc/sounds/clip/' + encodeURIComponent(row.id));
      element.volume = Math.max(0, Math.min(1, Number(level) || 0));
      element.addEventListener('loadedmetadata', () => {
        try { element.currentTime = Math.max(0, Number(row.start) || 0); } catch { /* keep from the start */ }
        void element.play?.()?.catch?.(() => {});
      }, { once: true });
      const length = Math.max(0.2, (Number(row.end) || 0) - (Number(row.start) || 0));
      setTimeout(() => {
        try { element.pause(); element.removeAttribute('src'); } catch { /* gone */ }
      }, Math.min(length, limit ?? length) * 1000 + 120);
      return true;
    } catch { return false; }
  }
  return { context: audioContext, synth, playClip };
}
