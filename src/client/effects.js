// The visual effects: the refined look and its motion while a Deeper PTC conversation is on screen,
// the effects switch (remembered per browser, off by default beside appearance plugins), the busy
// glow, the transcript entrance and the composer sparks, and the diagnostics the settings page copies.
// Every rule is scoped by body[data-dpt-ui]; the stylesheet itself is styles.js.
export function createEffects({ PLUGIN, COMPOSER, BUBBLE, SESSIONS }) {
  // ---------------------------------------------------------------------------------------------
  // The visual effects switch. Without an explicit choice the effects are on, unless an appearance
  // plugin restyles the same composer and bubbles. The host's module loader tags every plugin's
  // <style> with data-plugin, so detection reads only that host-guaranteed marker.
  // ---------------------------------------------------------------------------------------------
  const EFFECTS_KEY = `${PLUGIN}:visual-effects`;

  const APPEARANCE_PLUGINS = ['dsh-claude-style', 'dsh-refined-ui'];

  function appearancePlugin() {
    if (typeof document === 'undefined') return undefined;
    return APPEARANCE_PLUGINS.find(name => document.querySelector(`style[data-plugin="${name}"]`) !== null);
  }

  function storedEffects() {
    try {
      const value = localStorage.getItem(EFFECTS_KEY);
      return value === '1' ? true : value === '0' ? false : undefined;
    } catch { return undefined; }
  }

  let effectsChoice = storedEffects();

  const effectListeners = new Set();

  const getEffects = () => effectsChoice ?? false;

  const getEffectsChoice = () => effectsChoice;

  function subscribeEffects(listener) {
    effectListeners.add(listener);
    return () => effectListeners.delete(listener);
  }

  function setEffectsChoice(choice) {
    if (effectsChoice === choice) return;
    effectsChoice = choice;
    for (const listener of effectListeners) listener();
  }

  function toggleEffects() {
    const enabled = !getEffects();
    try { localStorage.setItem(EFFECTS_KEY, enabled ? '1' : '0'); } catch { /* use the in-memory preference */ }
    setEffectsChoice(enabled);
  }

  // The standalone dsh-refined-ui draws the same look; never stack both, whatever the switch says.
  const refinedPresent = () => typeof document !== 'undefined' && document.querySelector('style[data-plugin="dsh-refined-ui"]') !== null;

  const uiOn = () => typeof document !== 'undefined' && document.body?.hasAttribute('data-dpt-ui');

  const BUSY = { on: false, was: false, timer: 0 };

  // How long the effects stay on after the last Deeper PTC conversation leaves the screen. A page
  // switch is not a decision: the state is re-read after the grace before anything is torn down.
  const OFF_GRACE_MS = 400;

  function applyBusy() {
    if (typeof document === 'undefined') return;
    const busy = uiOn() && BUSY.on;
    document.body.toggleAttribute('data-dpt-busy', busy);
    if (BUSY.was && !busy && uiOn()) {
      const card = document.querySelector(COMPOSER);
      if (card) {
        card.setAttribute('data-dpt-done', '');
        clearTimeout(BUSY.timer);
        BUSY.timer = setTimeout(() => card.removeAttribute('data-dpt-done'), 1000);
      }
    }
    BUSY.was = busy;
  }

  function watchActiveSession() {
    if (typeof document === 'undefined') return () => {};
    let stopVisuals;
    function disableVisuals() {
      if (!stopVisuals) return;
      clearTimeout(BUSY.timer);
      document.querySelectorAll('[data-dpt-done]').forEach(node => node.removeAttribute('data-dpt-done'));
      stopVisuals();
      stopVisuals = undefined;
    }
    const wanted = () => {
      const current = SESSIONS.current();
      return { current, on: getEffects() && current?.preset === 'deeper-ptc' && !refinedPresent() };
    };
    let painted;
    const render = ({ current, on }) => {
      if (painted !== on) {
        document.body.toggleAttribute('data-dpt-ui', on);
        painted = on;
      }
      // Like dsh-refined-ui, a running subagent keeps the conversation working.
      BUSY.on = on && (current?.busy === true || SESSIONS.working.get(current?.id) === true);
      applyBusy();
      if (on && !stopVisuals) {
        const cleanups = [watchSurfaces()];
        stopVisuals = () => cleanups.reverse().forEach(cleanup => cleanup());
      } else if (!on) disableVisuals();
    };
    // The switch in settings applies at once.
    let offTimer = 0;
    const update = () => {
      clearTimeout(offTimer);
      const next = wanted();
      // A route without an active conversation is not a decision to turn the effects off: keep the
      // state and look again after the grace, so a short trip to another page never flips the page.
      if (next.current === undefined && uiOn()) { offTimer = setTimeout(update, OFF_GRACE_MS); return; }
      render(next);
    };
    // A conversation switch unmounts one header bridge and mounts the next. Session changes settle at
    // the end of the current task, and switching off waits a moment longer, so moving between Deeper PTC
    // conversations never removes and re-adds the effects (#17).
    let queued = false;
    const settle = () => {
      queued = false;
      clearTimeout(offTimer);
      const next = wanted();
      if (!next.on && uiOn()) offTimer = setTimeout(update, OFF_GRACE_MS);
      else render(next);
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      void Promise.resolve().then(settle);
    };
    SESSIONS.subs.add(schedule);
    const unsubscribe = subscribeEffects(update);
    const sync = event => { if (event.key === EFFECTS_KEY || event.key === null) setEffectsChoice(storedEffects()); };
    window.addEventListener('storage', sync);
    update();
    return () => {
      clearTimeout(offTimer);
      SESSIONS.subs.delete(schedule);
      unsubscribe();
      window.removeEventListener('storage', sync);
      document.body.removeAttribute('data-dpt-ui');
      painted = undefined;
      document.body.removeAttribute('data-dpt-busy');
      BUSY.on = false;
      BUSY.was = false;
      disableVisuals();
    };
  }

  // The send button carries no stable host attribute: it is the right-most button in the composer
  // card. Pointer effects (spotlight, magnetic send button, click ripple) read layout at most once
  // per animation frame, whatever the pointer rate.
  function watchSurfaces() {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {};
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    const tagged = new Set();
    const highlighted = new Set();
    let tagFrame = 0, pointerFrame = 0, pointer = null, magnet = null, composer;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refreshPointer);
    function tagSend() {
      tagFrame = 0;
      const current = document.querySelector(COMPOSER);
      if (current !== composer) {
        resize?.disconnect();
        composer = current;
        if (composer) resize?.observe(composer);
        refreshPointer();
      }
      for (const card of document.querySelectorAll(COMPOSER)) {
        if (card.querySelector('[data-dpt-send]')) continue;
        let best = null, bestRight = -1;
        for (const button of card.querySelectorAll('button,[role="button"]')) {
          const rect = button.getBoundingClientRect();
          if (rect.width > 0 && rect.right >= bestRight) { best = button; bestRight = rect.right; }
        }
        if (best) { best.setAttribute('data-dpt-send', ''); tagged.add(best); }
      }
      const bubbles = [...pendingBubbles];
      pendingBubbles.clear();
      if (reduce || bubbles.length === 0 || bubbles.length > 4) return;
      for (const bubble of bubbles) {
        if (!bubble.isConnected) continue;
        bubble.setAttribute('data-dpt-anim', '');
        const done = () => { bubble.removeAttribute('data-dpt-anim'); bubble.removeEventListener?.('animationend', done); };
        bubble.addEventListener?.('animationend', done);
        setTimeout(done, 900);
      }
    }
    function track() {
      pointerFrame = 0;
      const event = pointer;
      if (!event || !uiOn()) return;
      const target = document.elementFromPoint ? document.elementFromPoint(event.x, event.y) : event.target;
      const host = target?.closest?.(`[data-row-key^="session:"],${COMPOSER}`);
      for (const previous of highlighted) if (previous !== host) {
        previous.style.removeProperty('--dpt-mx');
        previous.style.removeProperty('--dpt-my');
        highlighted.delete(previous);
      }
      if (host) {
        const rect = host.getBoundingClientRect();
        host.style.setProperty('--dpt-mx', `${event.x - rect.left}px`);
        host.style.setProperty('--dpt-my', `${event.y - rect.top}px`);
        highlighted.add(host);
      }
      if (reduce) return;
      const button = document.querySelector('[data-dpt-send]');
      if (magnet && magnet !== button) { magnet.style.translate = ''; magnet = null; }
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const dx = event.x - (rect.left + rect.width / 2), dy = event.y - (rect.top + rect.height / 2);
      if (Math.hypot(dx, dy) < 70) { button.style.translate = `${(dx * 0.18).toFixed(1)}px ${(dy * 0.18).toFixed(1)}px`; magnet = button; }
      else if (magnet) { button.style.translate = ''; magnet = null; }
    }
    function onMove(event) {
      pointer = { x: event.clientX, y: event.clientY, target: event.target };
      refreshPointer();
    }
    function refreshPointer() {
      if (pointer && !pointerFrame) pointerFrame = requestAnimationFrame(track);
    }
    function onDown(event) {
      if (event.button !== 0 || reduce || !uiOn()) return;
      if (!event.target?.closest?.('button,a,[role=button],[role=treeitem],[role=tab],[role=menuitem],[role=option],summary')) return;
      const ripple = document.createElement('div');
      ripple.className = 'dpt-ripple';
      ripple.style.left = `${event.clientX}px`;
      ripple.style.top = `${event.clientY}px`;
      document.body.appendChild(ripple);
      setTimeout(() => ripple.remove(), 700);
    }
    // Streaming text mutates the document constantly; each burst costs one cheap query per frame.
    // A small batch of arriving bubbles is a new message and may animate. A large batch is the
    // transcript mounting again (a page or conversation switch), and replaying the entrance
    // animation for every old bubble is what stalled long conversations.
    const pendingBubbles = new Set();
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes ?? []) {
        if (!node || node.nodeType !== 1) continue;
        if (node.matches?.(BUBBLE)) pendingBubbles.add(node);
        else for (const bubble of node.querySelectorAll?.(BUBBLE) ?? []) pendingBubbles.add(bubble);
      }
      if (!tagFrame) tagFrame = requestAnimationFrame(tagSend);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('pointermove', onMove, { capture: true, passive: true });
    document.addEventListener('scroll', refreshPointer, { capture: true, passive: true });
    window.addEventListener('resize', refreshPointer);
    document.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    tagSend();
    return () => {
      observer.disconnect();
      resize?.disconnect();
      document.removeEventListener('scroll', refreshPointer, true);
      window.removeEventListener('resize', refreshPointer);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerdown', onDown, true);
      if (tagFrame) cancelAnimationFrame(tagFrame);
      if (pointerFrame) cancelAnimationFrame(pointerFrame);
      if (magnet) magnet.style.translate = '';
      for (const node of tagged) node.removeAttribute('data-dpt-send');
      tagged.clear();
      for (const node of highlighted) {
        node.style.removeProperty('--dpt-mx');
        node.style.removeProperty('--dpt-my');
      }
      for (const node of document.querySelectorAll('.dpt-ripple')) node.remove();
    };
  }

  // A read-only outline of what the effects rely on, copied from the settings page for bug reports.
  function diagnostics() {
    const count = selector => typeof document === 'undefined' ? 0 : document.querySelectorAll(selector).length;
    const current = SESSIONS.current();
    return [
      `${PLUGIN} client | effects=${getEffects()} choice=${String(effectsChoice)} appearance=${appearancePlugin() ?? '-'} ui=${uiOn()}`,
      `session=${current?.id ?? '-'} preset=${current?.preset ?? '-'} busy=${current?.busy === true} working=${SESSIONS.working.size}`,
      `host: composer=${count(COMPOSER)} input=${count('[data-composer-input]')} bubble=${count('[data-message-bubble]')} send=${count('[data-dpt-send]')}`,
      `ui: capsule=${count('.dpt-capsule')} panel=${count('.dpt-panel')} skills=${count('.dpt-skills')}`,
      `ua=${typeof navigator === 'undefined' ? '-' : navigator.userAgent}`,
    ].join('\n');
  }

  return { appearancePlugin, getEffects, getEffectsChoice, subscribeEffects, toggleEffects, watchActiveSession, diagnostics };
}
