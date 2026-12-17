export function createNotices({ audio } = {}) {
  // Deeper PTC also asks every decision as a native question for DSH Go (lib/mobile-mirror.mjs). This
  // client shows the card itself, so it keeps such a request open without drawing it: whoever answers
  // first settles it, and a phone that connects later still receives it.
  const MIRROR_PREFIX = 'dpt:';
  const QUESTION_EVENT = 'user-questions/request';
  const isMirror = request => Array.isArray(request?.questions) && request.questions.length > 0
    && request.questions.every(question => typeof question?.id === 'string' && question.id.startsWith(MIRROR_PREFIX));

  const hold = signal => new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('settled on the card'), { name: 'UserQuestionError', code: 'ASK_ABORTED' }));
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });

  // A held mirror still waits for the user, so the session list shows the host's "waiting for an
  // answer" dot instead of the running spinner. The host's own question box would publish that, but
  // it never sees a mirror. Precedence -1: a real host question or approval in the same conversation
  // stays the one the composer answers.
  const waiting = { publish: undefined, scopeOf: undefined };
  let waitingSerial = 0;
  function markWaiting(owner) {
    try {
      const sessionId = waiting.scopeOf?.(owner);
      if (typeof sessionId !== 'string' || sessionId === '' || typeof waiting.publish !== 'function') return () => {};
      return waiting.publish({ key: `deeper-ptc:${sessionId}:${++waitingSerial}`, kind: 'question', sessionId }, async () => {});
    } catch { return () => {}; }
  }
  function installWaiting(child) {
    const publish = child.uiSession?.registerPendingInteraction?.(() => -1);
    if (typeof publish !== 'function' || typeof child.sessions?.scopeOf !== 'function') return;
    waiting.publish = publish;
    waiting.scopeOf = owner => child.sessions.scopeOf(owner);
    child.effect(() => () => {
      if (waiting.publish !== publish) return;
      waiting.publish = undefined;
      waiting.scopeOf = undefined;
    }, 'deeper-ptc: waiting dot');
  }

  // The host's own question box registered before this plugin and answers without passing on, so the
  // listener has to run first. The forwarded event's private name is read from where `$on` put it.
  function listenFirst(child, event, listener) {
    const hooks = () => child.events?._hooks ?? {};
    const before = new Map(Object.keys(hooks()).map(key => [key, Array.isArray(hooks()[key]) ? hooks()[key].length : 0]));
    const dispose = child.remote.$on(event, listener);
    try {
      const all = hooks();
      const candidates = Object.keys(all).filter(key => key.startsWith('internal/') && key.endsWith('/' + event)
        && (Array.isArray(all[key]) ? all[key].length : 0) > (before.get(key) ?? 0));
      // The deepest matching key is the forwarded event we just joined; a shorter prefix belongs to another client.
      const key = candidates.sort((a, b) => b.length - a.length)[0];
      if (key !== undefined) {
        dispose();
        return child.on(key, listener, { prepend: true });
      }
    } catch { /* keep the plain registration */ }
    try { console.warn('[deeper-ptc] could not take the front seat for ' + event + '; a mirrored native question may be drawn twice.'); } catch { /* no console */ }
    return dispose;
  }

  let library;
  let libraryAt = 0;
  const volumeOf = value => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) / 100 : 0.7;
  };

  async function saved(id) {
    if (typeof fetch !== 'function') return undefined;
    if (library === undefined || Date.now() - libraryAt > 30000) {
      const response = await fetch('/deeper-ptc/sounds/list');
      if (!response.ok) return undefined;
      const body = await response.json();
      library = Array.isArray(body?.sounds) ? body.sounds : [];
      libraryAt = Date.now();
    }
    return library.find(row => row.id === id);
  }
  function chime(name, setting) {
    try {
      // Two windows of the same DSH ring once.
      const last = Number(globalThis.localStorage?.getItem('dpt-chime') ?? 0);
      if (Date.now() - last < 700) return;
      globalThis.localStorage?.setItem('dpt-chime', String(Date.now()));
      const volume = volumeOf(typeof setting === 'function' ? setting('notifyVolume') : 70);
      const id = typeof setting === 'function' ? setting(name === 'ask' ? 'notifyCardSound' : 'notifyDoneSound') : undefined;
      if (typeof id === 'string' && id !== '' && id !== 'default') {
        void saved(id).then(row => { if (row === undefined || audio?.playClip(row, volume) !== true) audio?.synth(name, volume); }).catch(() => audio?.synth(name, volume));
        return;
      }
      audio?.synth(name, volume);
    } catch { /* a browser that blocks sound stays silent */ }
  }

  /** @param options - `{ setting(key), deep(sessionId) }`. */
  function installNotices(child, { setting, deep }) {
    if (typeof child.remote?.$on !== 'function') return;
    const heard = new Set();
    // The desktop app's host rings and shows its own notice (lib/notify.mjs).
    const rings = key => setting('notifyHost') !== 'native' && setting(key) !== false;
    const question = function (request, next) {
      if (!isMirror(request)) return next();
      const id = request.questions[0].id;
      if (!heard.has(id)) {
        heard.add(id);
        if (rings('notifySound')) chime('ask', setting);
      }
      const unmark = markWaiting(this);
      return hold(request.signal).finally(unmark);
    };
    child.effect(() => listenFirst(child, QUESTION_EVENT, question), 'deeper-ptc: mirrored questions');
    const timers = new Map();
    const status = (id, running) => {
      clearTimeout(timers.get(id));
      timers.delete(id);
      if (running || !deep(id) || !rings('notifyDone')) return;
      timers.set(id, setTimeout(() => { timers.delete(id); chime('done', setting); }, 700));
    };
    child.effect(() => {
      const dispose = child.remote.$on('api-session/status', status);
      return () => { for (const timer of timers.values()) clearTimeout(timer); dispose(); };
    }, 'deeper-ptc: task end sound');
  }

  return { installNotices, installWaiting, isMirror, listenFirst };
}
