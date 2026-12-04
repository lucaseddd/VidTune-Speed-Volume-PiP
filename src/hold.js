// Hold Space or the mouse button on a video for 2×, on players without such a gesture of their own.
// A quick tap or click is left to the page; only a hold is taken over.
(() => {
  // YouTube has this gesture built in; adding another on top would confuse its player.
  if (/^(www\.|m\.)?youtube(-nocookie)?\.com$/.test(location.hostname)) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const runtimeId = api.runtime.id;
  const DELAY = 500;
  const SETTLE = 500;
  const RATE = 2;
  let session = null;
  let badge = null;
  let swallowClicksUntil = 0;

  function allowed(code) {
    // After an extension reload or update this copy is dead.
    if (runtimeId !== undefined && api.runtime?.id !== runtimeId) return false;
    return globalThis.__vidTuneHoldAllowed?.(code) !== false;
  }

  function swallow(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function videos() {
    return (globalThis.__vidTuneFindMedia?.() ?? []).filter((media) => media.localName === 'video');
  }

  function area(media) {
    const rect = media.getBoundingClientRect();
    return Math.max(0, Math.min(rect.right, innerWidth) - Math.max(0, rect.left)) *
      Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(0, rect.top));
  }

  function inFullscreen(media) {
    const full = document.fullscreenElement;
    return Boolean(full && (full === media || full.contains?.(media)));
  }

  const playingFirst = (a, b) => Number(!b.paused) - Number(!a.paused) || Number(!b.muted) - Number(!a.muted) || area(b) - area(a);

  // Space has no position, so only a player that is clearly in view takes it.
  function mediaForKey() {
    const shown = videos().filter((media) => inFullscreen(media) ||
      area(media) >= Math.max(200 * 112, 0.08 * innerWidth * innerHeight));
    if (shown.length) return shown.sort(playingFirst)[0];
    return (globalThis.__vidTuneFindMedia?.() ?? []).find((media) => media.localName === 'audio' && !media.paused && !media.muted) ?? null;
  }

  function mediaUnder(event) {
    const direct = event.composedPath().find((node) => node?.localName === 'video');
    if (direct) return direct;
    return videos().filter((media) => {
      const rect = media.getBoundingClientRect();
      return rect.width >= 120 && event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
    }).sort(playingFirst)[0] ?? null;
  }

  function typing(event) {
    return event.composedPath().some((node) => node?.isContentEditable ||
      node?.matches?.('input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"]'));
  }

  // Holding a button, slider or control bar must keep doing what that control does.
  function onControl(event, media) {
    const video = media.getBoundingClientRect();
    if (media.controls && event.clientY > video.bottom - 48) return true;
    return event.composedPath().some((node) => {
      if (!node?.matches) return false;
      if (node.matches('input, textarea, select, [role="slider"], [role="menu"], [role="menuitem"], .vjs-control-bar, .vjs-menu')) return true;
      if (!node.matches('button, a, [role="button"]')) return false;
      // A "button" as large as the video is the player's own click surface.
      const rect = node.getBoundingClientRect();
      return rect.width * rect.height < 0.5 * video.width * video.height;
    });
  }

  function start(kind, media, event) {
    release();
    session = {
      kind, media, first: event, x: event.clientX, y: event.clientY,
      wasPlaying: !media.paused, rate: media.playbackRate, engaged: false, usable: false,
      timer: setTimeout(engage, DELAY)
    };
  }

  // Is this a hold on the player, or Space about to scroll an ordinary page?
  function usable(held) {
    if (held.usable) return true;
    const { media, wasPlaying } = held;
    if (!wasPlaying && media.paused) return false;
    held.usable = held.kind === 'pointer' || Boolean(held.first.defaultPrevented || media.paused === wasPlaying ||
      document.activeElement === media || inFullscreen(media) || area(media) >= 0.4 * innerWidth * innerHeight);
    return held.usable;
  }

  function engage() {
    const held = session;
    if (!held) return;
    const { media } = held;
    // Nothing to do, or the site already raised the speed with its own gesture.
    if (!usable(held) || media.playbackRate > held.rate + 0.01) { release(); return; }
    held.engaged = true;
    held.previous = media.playbackRate;
    held.fast = false;
    held.writes = [];
    held.keep = () => maintain(held);
    globalThis.__vidTuneHeld = media;
    for (const name of ['ratechange', 'pause', 'timeupdate']) media.addEventListener(name, held.keep);
    maintain(held);
  }

  function maintain(held) {
    if (session !== held) return;
    const { media } = held;
    if (media.paused && !media.ended) media.play()?.catch?.(() => {});
    // A live stream can only run ahead while there is downloaded media to catch up on.
    const live = !media.srcObject && (media.duration === Infinity || media.duration >= 1e8);
    const ahead = live && media.buffered?.length ? media.buffered.end(media.buffered.length - 1) - media.currentTime : Infinity;
    if (!live || ahead >= 3) held.fast = true;
    else if (ahead < 1.5) held.fast = false;
    const rate = held.fast ? Math.max(RATE, held.previous) : Math.min(1, held.previous);
    if (Math.abs(media.playbackRate - rate) > 0.001) {
      const now = Date.now();
      held.writes = held.writes.filter((time) => now - time < 1000);
      // Never spin against a player that keeps overriding.
      if (held.writes.length < 10) { held.writes.push(now); media.playbackRate = rate; }
    }
    show(media, held.fast ? `${rate}× ▶▶` : 'Live: nothing ahead to speed up');
  }

  // Ends the current press. Returns true when it had taken over the player.
  function release() {
    const held = session;
    if (!held) return false;
    session = null;
    clearTimeout(held.timer);
    if (!held.engaged) return false;
    const { media } = held;
    for (const name of ['ratechange', 'pause', 'timeupdate']) media.removeEventListener(name, held.keep);
    globalThis.__vidTuneHeld = null;
    media.playbackRate = held.previous;
    globalThis.__vidTuneEndHold?.();
    badge?.remove();
    badge = null;
    // Letting go can still reach the player as a press and pause it.
    const resume = () => { if (!media.ended) media.play()?.catch?.(() => {}); };
    media.addEventListener('pause', resume);
    if (media.paused) resume();
    setTimeout(() => media.removeEventListener('pause', resume), SETTLE);
    return true;
  }

  function show(media, text) {
    const full = document.fullscreenElement;
    const parent = full && full !== media && full.contains?.(media) ? full : document.body;
    if (!parent || !document.createElement) return;
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'vidtune-hold-badge';
      badge.setAttribute('aria-hidden', 'true');
      Object.assign(badge.style, {
        position: 'fixed', zIndex: '2147483647', pointerEvents: 'none', transform: 'translateX(-50%)',
        background: 'rgba(0, 0, 0, 0.62)', color: '#fff', borderRadius: '999px',
        padding: '5px 12px', font: '600 13px/1.2 system-ui, sans-serif', whiteSpace: 'nowrap'
      });
    }
    if (badge.parentElement !== parent) parent.append(badge);
    const rect = media.getBoundingClientRect();
    badge.style.left = `${rect.left + rect.width / 2}px`;
    badge.style.top = `${Math.max(0, rect.top) + 14}px`;
    if (badge.textContent !== text) badge.textContent = text;
  }

  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.code !== 'Space') return;
    // A second keydown before the keyup is a repeat, whether or not it is flagged as one.
    if (event.repeat || session?.kind === 'key') {
      // Repeats would toggle play and pause over and over while the key is down.
      if (session?.kind === 'key' && (session.engaged || usable(session))) swallow(event);
      return;
    }
    release();
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
      !allowed(event.code) || typing(event)) return;
    const media = mediaForKey();
    if (media) start('key', media, event);
  }, true);
  window.addEventListener('keypress', (event) => {
    if (event.code === 'Space' && session?.kind === 'key' && session.engaged) swallow(event);
  }, true);
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space' && session?.kind === 'key' && release()) swallow(event);
  }, true);

  window.addEventListener('pointerdown', (event) => {
    swallowClicksUntil = 0;
    if (!event.isTrusted || event.button !== 0 || event.isPrimary === false ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !allowed()) return;
    const media = mediaUnder(event);
    if (media && !onControl(event, media)) start('pointer', media, event);
  }, true);
  window.addEventListener('pointermove', (event) => {
    // Moving the pointer means dragging, not holding.
    if (session?.kind === 'pointer' && !session.engaged && Math.hypot(event.clientX - session.x, event.clientY - session.y) > 12) release();
  }, true);
  window.addEventListener('pointerup', () => {
    if (session?.kind === 'pointer' && release()) swallowClicksUntil = Date.now() + SETTLE;
  }, true);
  window.addEventListener('pointercancel', () => { if (session?.kind === 'pointer') release(); }, true);
  for (const name of ['click', 'dblclick']) {
    window.addEventListener(name, (event) => {
      if (event.isTrusted && Date.now() < swallowClicksUntil) swallow(event);
    }, true);
  }
  for (const name of ['contextmenu', 'dragstart', 'selectstart']) {
    window.addEventListener(name, (event) => { if (session?.engaged) event.preventDefault(); }, true);
  }
  window.addEventListener('blur', (event) => { if (event.target === window) release(); });
})();
