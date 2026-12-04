// Passive frame bootstrap; the controller initializes only for a control request.
(() => {
  if (globalThis.__vidTuneBootstrap) return;
  globalThis.__vidTuneBootstrap = true;
  let cachedTree;
  const mediaEvents = ['play', 'playing', 'pause', 'ended', 'seeking', 'seeked', 'loadedmetadata', 'loadeddata', 'canplay', 'loadstart', 'durationchange', 'ratechange', 'volumechange', 'timeupdate'];
  // Players outside the document or inside closed shadow roots, reported by media-hook.js.
  const external = new Set();
  const watched = new WeakSet();
  const enclosed = new WeakSet();
  // DRM players announce themselves early; remember them before any control is used.
  const protectedMedia = new WeakSet();
  let controller = null;
  const isLive = (media) => media.isConnected || external.has(media);
  function adopt(media) {
    external.delete(media);
    external.add(media);
    // Inside a closed shadow root it is in the document, until the page removes it.
    if (media.isConnected) enclosed.add(media);
    else enclosed.delete(media);
    // Some sites create a new player for every sound: forget the oldest idle ones.
    for (const other of external) {
      if (external.size <= 32) break;
      if (other !== media && other.paused) external.delete(other);
    }
    if (!watched.has(media)) {
      watched.add(media);
      for (const name of mediaEvents) media.addEventListener(name, (event) => controller?.forward(event));
      media.addEventListener('encrypted', () => protectedMedia.add(media));
      media.addEventListener('emptied', () => protectedMedia.delete(media));
      const forget = () => {
        external.delete(media);
        cachedTree = null;
        controller?.changed();
      };
      media.addEventListener('ended', () => { if (!media.loop && !media.isConnected) forget(); });
      media.addEventListener('pause', () => { if (enclosed.has(media) && !media.isConnected) forget(); });
    }
    cachedTree = null;
    controller?.changed();
  }
  document.addEventListener('encrypted', (event) => protectedMedia.add(event.target), true);
  document.addEventListener('emptied', (event) => protectedMedia.delete(event.target), true);
  document.addEventListener('vidtune-marker', (event) => {
    const marker = event.target;
    marker?.addEventListener?.('vidtune-media', () => {
      const media = marker.parentNode;
      if (['video', 'audio'].includes(media?.localName)) adopt(media);
    }, { once: true });
  }, true);
  function visibleArea(video) {
    const rect = video.getBoundingClientRect();
    const width = typeof innerWidth === 'number' && Number.isFinite(rect.left)
      ? Math.max(0, Math.min(rect.right, innerWidth) - Math.max(0, rect.left)) : rect.width;
    const height = typeof innerHeight === 'number' && Number.isFinite(rect.top)
      ? Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(0, rect.top)) : rect.height;
    return Math.max(0, width) * Math.max(0, height);
  }
  // Videos, plus audio long enough to be a player (podcasts, music), not a notification sound.
  function isPlayer(media) {
    return media.localName !== 'audio' || !(Number.isFinite(media.duration) && media.duration < 10);
  }
  function mediaTree() {
    if (cachedTree) return cachedTree;
    const roots = [document];
    const found = [];
    for (let index = 0; index < roots.length; index++) {
      const root = roots[index];
      found.push(...root.querySelectorAll('video, audio'));
      for (const element of root.querySelectorAll('*')) {
        if (element.shadowRoot) roots.push(element.shadowRoot);
      }
    }
    for (const media of external) if (!found.includes(media)) found.push(media);
    cachedTree = { roots, media: found.filter((media) => isLive(media) && isPlayer(media)) };
    queueMicrotask(() => { cachedTree = null; });
    return cachedTree;
  }
  globalThis.__vidTuneFindMedia = () => mediaTree().media;
  // The stored speed and volume that apply to this page in the selected scope mode.
  // Shared with shortcuts.js, which runs in the same isolated world.
  globalThis.__vidTunePreferences = (settings, host, scope) => {
    const mode = ['tab', 'site'].includes(settings?.scopeMode) ? settings.scopeMode : 'all';
    if (mode === 'tab') {
      return { mode, speed: scope?.speed ?? 1, volume: scope?.volume ?? 1 };
    }
    if (mode === 'site') {
      return { mode, speed: settings.siteSpeeds?.[host] ?? 1, volume: settings.siteVolumes?.[host] ?? 1 };
    }
    return { mode, speed: settings?.speed ?? 1, volume: settings?.volume ?? 1 };
  };
  const bootstrapApi = globalThis.browser ?? globalThis.chrome;
  let handleMessage;
  bootstrapApi.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'PROBE_VIDEOS') {
      const media = mediaTree().media;
      const playing = media.filter((item) => !item.paused && !item.ended);
      const audible = playing.filter((item) => !item.muted);
      const area = Math.max(0, ...(playing.length ? playing : media).map(visibleArea));
      respond({ count: media.length, playing: playing.length > 0, audible: audible.length > 0, area });
      return;
    }
    if (!['GET_STATE', 'SET_SPEED', 'INCREASE', 'DECREASE', 'RESET', 'SET_VOLUME', 'PREVIEW_VOLUME', 'SYNC_VOLUME_SCOPE', 'SEEK_BACKWARD', 'SEEK_FORWARD', 'TOGGLE_PIP', 'SET_MONO'].includes(message?.type)) return;
    initialize();
    return handleMessage(message, sender, respond);
  });

  function initialize() {
    if (globalThis.__vidTuneController) return;
    globalThis.__vidTuneController = true;

    const api = globalThis.browser ?? globalThis.chrome;
    const MIN = 0.1;
    const MAX = 16;
    let siteHost = globalThis.location?.hostname ?? '';
    let desiredSpeed = 1;
    let desiredVolume = 1;
    let desiredMono = false;
    let scopeMode = 'all';
    let tabScope = null;
    let audioContext = null;
    const audioRoutes = new WeakMap();
    const routedMedia = new Set();
    const pendingRoutes = new WeakMap();
    const failedSources = new WeakMap();
    const unavailable = new WeakSet();
    const rateCorrections = new WeakMap();
    const rateRetries = new WeakMap();
    // What VidTune changed on each player, so returning to 1x / 100% gives the player back its own values.
    const forcedSpeed = new WeakSet();
    const forcedVolume = new WeakMap();
    const ownWrites = { speed: [], volume: [] };
    const shadowRoots = new Set();
    let disabled = false;
    let pipError = null;
    let pipPrompt = null;
    let speedStep = 0.1;
    let seekSeconds = 10;
    let lastActiveMedia = null;
    // Extension reloads and updates leave the previous script behind; it must stop acting.
    const runtimeId = api.runtime.id;
    const silenced = new WeakMap();
    const liveLocked = new WeakSet();
    const redirects = new WeakMap();
    // A press-and-hold on the site (hold for 2x) wins over the selection until released.
    const HOLD_MS = 300;
    const HOLD_LIMIT = 30000;
    let hold = null;
    const overridden = new Set();
    const IDLE_MS = 8000;
    let idleTimer = null;
    let observer = null;
    let scanQueued = false;
    let indicator = null;
    let indicatorVideo = null;
    let indicatorPlayer = null;
    let controlsObserver = null;
    let pointerVisible = false;
    let changeVisible = false;
    let pointerTimer = null;
    let changeTimer = null;

    function normalize(value) {
      if (value == null || value === '') return 1;
      const number = Number(value);
      return Number.isFinite(number)
        ? Math.round(Math.min(MAX, Math.max(MIN, number)) * 100) / 100
        : 1;
    }

    function normalizeVolume(value) {
      if (value == null || value === '') return 1;
      const number = Number(value);
      return Number.isFinite(number)
        ? Math.round(Math.max(0, Math.min(3, number)) * 10000) / 10000
        : 1;
    }

    function players() {
      const tree = mediaTree();
      if (observer) {
        for (const root of tree.roots.slice(1)) {
          if (shadowRoots.has(root)) continue;
          shadowRoots.add(root);
          observer.observe(root, { childList: true, subtree: true });
          for (const name of mediaEvents) root.addEventListener(name, onMediaEvent, true);
        }
        for (const root of shadowRoots) {
          if (root.host.isConnected) continue;
          for (const name of mediaEvents) root.removeEventListener(name, onMediaEvent, true);
          shadowRoots.delete(root);
        }
      }
      return tree.media;
    }

    // The player the popup shows and acts on. Settings themselves apply to every player.
    function mainMedia() {
      if (lastActiveMedia && !isLive(lastActiveMedia)) lastActiveMedia = null;
      let winner = null;
      let best = -1;
      for (const media of players()) {
        const area = visibleArea(media);
        const playing = !media.paused && !media.ended;
        const onScreen = media.localName === 'audio' || area > 0;
        const score = (onScreen ? 8e9 : 0) + (playing ? 4e9 : 0) + (playing && !media.muted ? 2e9 : 0) +
          (media === lastActiveMedia ? 1e9 : 0) + Math.min(area, 9e8);
        if (score > best) { best = score; winner = media; }
      }
      return winner;
    }

    // A live stream cannot be played faster than it arrives: close to the live point it stalls.
    // Play it at 1x there, and use the selected speed again once there is something to catch up on.
    function updateLiveLock(media, canRelease) {
      const ranges = media.buffered;
      const live = !media.srcObject && (media.duration === Infinity || media.duration >= 1e8) && ranges?.length > 0;
      const ahead = live ? ranges.end(ranges.length - 1) - media.currentTime : NaN;
      const before = liveLocked.has(media);
      let locked = before;
      if (!Number.isFinite(ahead)) locked = false;
      else if (ahead < 2) locked = true;
      else if (ahead > 12 || canRelease && ahead > 4) locked = false;
      if (locked) liveLocked.add(media);
      else liveLocked.delete(media);
      return locked !== before;
    }

    function rateFor(media) {
      return desiredSpeed > 1 && liveLocked.has(media) ? 1 : desiredSpeed;
    }

    function applySpeed(media) {
      // While hold.js is speeding this player up, leave its speed alone.
      if (overridden.has(media) || globalThis.__vidTuneHeld === media) return;
      if (desiredSpeed !== 1) {
        const rate = rateFor(media);
        forcedSpeed.add(media);
        // load() resets playbackRate to defaultPlaybackRate, e.g. when a feed reuses its player.
        if (media.defaultPlaybackRate !== rate) media.defaultPlaybackRate = rate;
        if (Math.abs(media.playbackRate - rate) > 0.001) media.playbackRate = rate;
      } else if (forcedSpeed.has(media)) {
        resetSpeed(media);
      }
    }

    function resetSpeed(media) {
      forcedSpeed.delete(media);
      media.defaultPlaybackRate = 1;
      media.playbackRate = 1;
    }

    // Used only when Web Audio cannot take the player: levels up to 100% set its own volume.
    function forceVolume(media, volume) {
      if (!forcedVolume.has(media)) forcedVolume.set(media, media.volume);
      if (Math.abs(media.volume - volume) > 0.00005) media.volume = volume;
    }

    function restoreVolume(media) {
      if (!forcedVolume.has(media)) return;
      const own = forcedVolume.get(media);
      forcedVolume.delete(media);
      media.volume = own;
    }

    function isProtected(media) {
      return Boolean(media.mediaKeys) || protectedMedia.has(media);
    }

    // A same-site address can redirect to another server, whose audio Web Audio would mute.
    async function leavesSite(media) {
      const source = media.currentSrc || media.src;
      if (!source || media.srcObject || media.crossOrigin) return false;
      if (redirects.get(media)?.source === source) return redirects.get(media).leaves;
      let leaves = false;
      try {
        const url = new URL(source, document.baseURI);
        if (!['http:', 'https:'].includes(url.protocol) || url.origin !== location.origin) return false;
        const first = await fetch(source, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(3000) });
        if (first.type === 'opaqueredirect') {
          try {
            const last = await fetch(source, { method: 'HEAD', signal: AbortSignal.timeout(3000) });
            leaves = new URL(last.url).origin !== location.origin;
          } catch { leaves = true; }
        }
      } catch { return false; }
      redirects.set(media, { source, leaves });
      return leaves;
    }

    function canRouteAudio(media) {
      // Protected (DRM) audio comes out of Web Audio as silence.
      if (isProtected(media)) return false;
      if (media.srcObject) return true;
      const source = media.currentSrc || media.src;
      if (!source) return false;
      try {
        const url = new URL(source, document.baseURI);
        return url.protocol === 'data:' || url.origin === location.origin || Boolean(media.crossOrigin);
      } catch { return false; }
    }

    async function resumeAudio(context) {
      if (context.state === 'running') return true;
      let timeout;
      try {
        await Promise.race([
          context.resume(),
          new Promise((resolve) => { timeout = setTimeout(resolve, 500); })
        ]);
        return context.state === 'running';
      } catch { return false; }
      finally { clearTimeout(timeout); }
    }

    async function audioRoute(media) {
      if (pendingRoutes.has(media)) return pendingRoutes.get(media);
      const existing = audioRoutes.get(media);
      const task = (async () => {
        if (existing) {
          // A routed player that moved to a source Web Audio cannot read would turn silent.
          if (!isProtected(media) && (!canRouteAudio(media) || await leavesSite(media))) await prepareAudioSource(media);
          if (existing.detached) {
            existing.source.connect(existing.gain);
            existing.detached = false;
            routedMedia.add(media);
          }
          return await resumeAudio(existing.context) ? existing : null;
        }
        if (isProtected(media)) return null;
        if ((!canRouteAudio(media) || await leavesSite(media)) && !await prepareAudioSource(media)) return null;
        const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AudioContextClass) return null;
        try {
          // One context for the page: feeds create many players and browsers limit contexts.
          audioContext ??= new AudioContextClass();
          const context = audioContext;
          // Never connect a player to a suspended context: it would go silent.
          if (!await resumeAudio(context)) return null;
          const gain = context.createGain();
          const compressor = context.createDynamicsCompressor();
          // Limit only peaks near full scale, leaving the requested gain audible.
          compressor.threshold.value = -1;
          compressor.knee.value = 0;
          compressor.ratio.value = 20;
          compressor.attack.value = 0.003;
          compressor.release.value = 0.25;
          const output = context.createGain();
          gain.connect(compressor);
          compressor.connect(output);
          output.connect(context.destination);
          const source = context.createMediaElementSource(media);
          source.connect(gain);
          const route = { context, source, gain, compressor, output, mode: 'boost', mono: false, detached: false };
          audioRoutes.set(media, route);
          routedMedia.add(media);
          return route;
        } catch { return null; }
      })();
      pendingRoutes.set(media, task);
      try { return await task; }
      finally { pendingRoutes.delete(media); }
    }

    function releaseRemoved() {
      for (const media of routedMedia) {
        if (isLive(media)) continue;
        const route = audioRoutes.get(media);
        route.source.disconnect?.();
        route.detached = true;
        routedMedia.delete(media);
        scheduleIdle();
      }
    }

    // A running audio context keeps the sound device busy (it can stop the computer from
    // sleeping), so pause it when nothing routed through it is playing.
    function scheduleIdle() {
      if (!audioContext || !globalThis.setTimeout) return;
      globalThis.clearTimeout?.(idleTimer);
      idleTimer = setTimeout(() => {
        if ([...routedMedia].some((media) => !media.paused && !media.ended)) return;
        audioContext.suspend?.()?.catch?.(() => {});
      }, IDLE_MS);
    }

    async function prepareAudioSource(media) {
      const source = media.currentSrc || media.src;
      if (!source || isProtected(media) || failedSources.get(media) === source) return false;
      try {
        const url = new URL(source, document.baseURI);
        if (!['http:', 'https:'].includes(url.protocol)) return false;
        let allowed = false;
        for (const method of ['HEAD', 'GET']) {
          try {
            const response = await fetch(source, {
              method, mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout(5000),
              ...(method === 'GET' ? { headers: { Range: 'bytes=0-0' } } : {})
            });
            allowed = response.ok;
            // Stop reading immediately even when a server ignores the requested range.
            await response.body?.cancel();
            if (allowed) break;
          } catch { /* Some media servers reject HEAD but accept a CORS GET. */ }
        }
        // The server does not share its audio: ask the extension to allow it for this tab's players.
        if (!allowed) {
          const answer = await api.runtime.sendMessage({ type: 'ALLOW_MEDIA_AUDIO' }).catch(() => null);
          allowed = answer?.allowed === true;
        }
        if (!allowed || !isLive(media) || (media.currentSrc || media.src) !== source) {
          failedSources.set(media, source);
          return false;
        }
      } catch {
        failedSources.set(media, source);
        return false;
      }
      const snapshot = {
        time: media.currentTime, paused: media.paused, speed: media.playbackRate,
        muted: media.muted, volume: media.volume, crossOrigin: media.getAttribute('crossorigin')
      };
      // Reloading a non-seekable stream would restart it and lose the current position.
      if (snapshot.time > 0.1 && !Array.from({ length: media.seekable.length }, (_, index) =>
        snapshot.time >= media.seekable.start(index) && snapshot.time <= media.seekable.end(index)).some(Boolean)) {
        return false;
      }
      const sourceSignature = () => JSON.stringify([media.getAttribute('src'),
        [...media.querySelectorAll('source')].map((item) => item.getAttribute('src'))]);
      const originalSignature = sourceSignature();
      const stillCurrent = () => isLive(media) && sourceSignature() === originalSignature &&
        (!media.currentSrc || media.currentSrc === source);
      const reload = (cors) => new Promise((resolve) => {
        const finish = (success) => {
          clearTimeout(timer);
          media.removeEventListener('loadedmetadata', loaded);
          media.removeEventListener('error', failed);
          resolve(success);
        };
        const loaded = () => {
          if (!stillCurrent()) { finish(false); return; }
          try {
            media.playbackRate = snapshot.speed;
            media.volume = snapshot.volume;
            media.muted = snapshot.muted;
            if (Number.isFinite(snapshot.time)) media.currentTime = snapshot.time;
            if (!snapshot.paused) media.play().catch(() => {});
            finish(true);
          } catch { finish(false); }
        };
        const failed = () => finish(false);
        const timer = setTimeout(failed, 10000);
        media.addEventListener('loadedmetadata', loaded);
        media.addEventListener('error', failed);
        try {
          if (cors == null) media.removeAttribute('crossorigin');
          else media.setAttribute('crossorigin', cors);
          media.load();
        } catch { finish(false); }
      });
      if (await reload('anonymous')) return true;
      failedSources.set(media, source);
      if (stillCurrent()) await reload(snapshot.crossOrigin);
      return false;
    }

    // The player's own volume and mute are never touched here: they scale whatever VidTune adds.
    function setGain(route, volume) {
      const mode = volume > 1 ? 'boost' : 'native';
      if (route.mode !== mode) {
        route.gain.disconnect();
        route.gain.connect(mode === 'boost' ? route.compressor : route.output);
        route.mode = mode;
      }
      // The upper slider reaches 4x at 150%, 8x at 200%, and 32x at 300%.
      if (mode === 'boost') {
        const gain = volume <= 1.5 ? 16 ** (volume - 1) : 2 ** (2 * volume - 1);
        route.gain.gain.setTargetAtTime(gain, route.context.currentTime, 0.03);
      } else {
        route.gain.gain.cancelScheduledValues(route.context.currentTime);
        route.gain.gain.value = volume;
      }
    }

    function routeMono(route, enabled) {
      if (route.mono === enabled) return;
      if (enabled && !route.monoMixer) {
        const splitter = route.context.createChannelSplitter(2);
        const merger = route.context.createChannelMerger(2);
        for (let channel = 0; channel < 2; channel++) {
          const half = route.context.createGain();
          half.gain.value = 0.5;
          splitter.connect(half, channel);
          half.connect(merger, 0, 0);
          half.connect(merger, 0, 1);
        }
        merger.connect(route.context.destination);
        route.monoMixer = splitter;
      }
      route.output.disconnect();
      route.output.connect(enabled ? route.monoMixer : route.context.destination);
      route.mono = enabled;
    }

    function indicatorControlsVisible() {
      return indicatorPlayer?.classList?.contains('html5-video-player')
        ? !indicatorPlayer.classList.contains('ytp-autohide')
        : pointerVisible;
    }

    function updateIndicator() {
      if (!indicator) return;
      indicator.textContent = `${normalize(indicatorVideo.playbackRate).toFixed(2)}×`;
      indicator.style.opacity = String(Number(changeVisible || indicatorControlsVisible()));
    }

    function positionIndicator() {
      if (!indicator || !indicatorVideo?.isConnected) return;
      const fullscreen = document.fullscreenElement;
      const parent = fullscreen?.contains(indicatorVideo) && fullscreen !== indicatorVideo ? fullscreen : document.body;
      if (parent && indicator.parentElement !== parent) parent.append(indicator);
      const rect = indicatorVideo.getBoundingClientRect();
      indicator.style.left = `${Math.max(0, Math.min(rect.left + 12, window.innerWidth - 64))}px`;
      indicator.style.top = `${Math.max(0, rect.top + 12)}px`;
      indicator.style.display = rect.width >= 80 && rect.height >= 50 ? 'block' : 'none';
    }

    function onPointerActivity() {
      pointerVisible = true;
      clearTimeout(pointerTimer);
      pointerTimer = setTimeout(() => { pointerVisible = false; updateIndicator(); }, 2200);
      positionIndicator();
      updateIndicator();
    }

    function onPointerLeave() {
      pointerVisible = false;
      clearTimeout(pointerTimer);
      updateIndicator();
    }

    function detachIndicator() {
      if (!indicator && !indicatorPlayer) return;
      indicatorPlayer?.removeEventListener('pointermove', onPointerActivity);
      indicatorPlayer?.removeEventListener('pointerenter', onPointerActivity);
      indicatorPlayer?.removeEventListener('pointerleave', onPointerLeave);
      controlsObserver?.disconnect();
      window.removeEventListener('scroll', positionIndicator, true);
      window.removeEventListener('resize', positionIndicator);
      document.removeEventListener('fullscreenchange', positionIndicator);
      clearTimeout(pointerTimer);
      clearTimeout(changeTimer);
      indicator?.remove();
      indicator = null;
      indicatorVideo = null;
      indicatorPlayer = null;
      controlsObserver = null;
      pointerVisible = false;
      changeVisible = false;
    }

    function bindIndicator(video) {
      if (video?.localName === 'audio') video = null;
      if (video === indicatorVideo) return;
      detachIndicator();
      if (!video || !document.body) return;
      indicatorVideo = video;
      indicatorPlayer = video.closest?.('.html5-video-player') ?? video.parentElement ?? video;
      indicator = document.createElement('div');
      indicator.id = 'vidtune-speed-indicator';
      indicator.setAttribute('aria-hidden', 'true');
      Object.assign(indicator.style, {
        position: 'fixed', zIndex: '2147483647', pointerEvents: 'none',
        background: 'rgba(0, 0, 0, 0.58)', color: '#fff', borderRadius: '5px',
        padding: '4px 7px', font: '12px/1.2 system-ui, sans-serif',
        fontVariantNumeric: 'tabular-nums', opacity: '0', transition: 'opacity 160ms ease'
      });
      indicatorPlayer.addEventListener('pointermove', onPointerActivity, { passive: true });
      indicatorPlayer.addEventListener('pointerenter', onPointerActivity, { passive: true });
      indicatorPlayer.addEventListener('pointerleave', onPointerLeave, { passive: true });
      if (indicatorPlayer.classList?.contains('html5-video-player')) {
        controlsObserver = new MutationObserver(updateIndicator);
        controlsObserver.observe(indicatorPlayer, { attributes: true, attributeFilter: ['class'] });
      }
      window.addEventListener('scroll', positionIndicator, true);
      window.addEventListener('resize', positionIndicator);
      document.addEventListener('fullscreenchange', positionIndicator);
      positionIndicator();
      updateIndicator();
    }

    function flashIndicator() {
      if (!indicator) return;
      changeVisible = true;
      clearTimeout(changeTimer);
      positionIndicator();
      updateIndicator();
      changeTimer = setTimeout(() => { changeVisible = false; updateIndicator(); }, 1400);
    }

    async function applyAudio(media) {
      if (desiredVolume === 1 && !desiredMono) {
        const route = audioRoutes.get(media);
        if (route) { setGain(route, 1); routeMono(route, false); await resumeAudio(route.context); }
        restoreVolume(media);
        unavailable.delete(media);
        return;
      }
      const needsGraph = desiredVolume > 1 || desiredMono;
      if (!audioRoutes.has(media)) {
        // Wait for playback before taking over a player that is not routed yet.
        if (media.paused) {
          if (desiredVolume < 1) forceVolume(media, desiredVolume);
          else restoreVolume(media);
          unavailable.delete(media);
          return;
        }
        // Lowering never justifies reloading a cross-origin stream.
        if (!needsGraph && (!canRouteAudio(media) || await leavesSite(media))) { forceVolume(media, desiredVolume); return; }
      }
      const route = await audioRoute(media);
      if (disabled) return;
      if (route) {
        restoreVolume(media);
        setGain(route, desiredVolume);
        routeMono(route, desiredMono);
        unavailable.delete(media);
      } else if (desiredVolume < 1 && !audioRoutes.has(media)) {
        forceVolume(media, desiredVolume);
      } else if (needsGraph) {
        // A suspended graph cannot be detached from its player; it resumes on the next gesture.
        restoreVolume(media);
        unavailable.add(media);
      }
    }

    async function configure(media) {
      if (disabled) return;
      applySpeed(media);
      await applyAudio(media);
      if (routedMedia.size) scheduleIdle();
    }

    // Every player on the page gets the setting, so feeds and replaced players are already right.
    async function applyAll() {
      if (disabled) return;
      releaseRemoved();
      const main = mainMedia();
      const others = new Set(players());
      for (const media of routedMedia) others.add(media);
      others.delete(main);
      for (const media of others) configure(media).catch(() => {});
      bindIndicator(main);
      if (main) await configure(main);
      updateIndicator();
    }

    function videoAt(event) {
      const direct = event.composedPath?.().find((node) => node?.localName === 'video');
      if (direct) return direct;
      return players().find((media) => {
        if (media.localName !== 'video') return false;
        const rect = media.getBoundingClientRect();
        return event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom;
      }) ?? null;
    }

    function onPointerDown(event) {
      if (event.isTrusted && event.button === 0 && desiredSpeed !== 1) {
        const media = videoAt(event);
        if (media) hold = { since: Date.now(), key: null, media };
      }
      recoverAudio();
    }

    function onKeyDown(event) {
      if (event.isTrusted && event.code === 'Space' && !event.repeat) hold = { since: Date.now(), key: 'Space', media: null };
      recoverAudio();
    }

    function endHold(event) {
      if (!hold) return;
      if (event?.type === 'keyup' && event.code !== hold.key) return;
      if (event?.type.startsWith('pointer') && hold.key) return;
      hold = null;
      if (!overridden.size) return;
      // Let the site finish undoing its temporary speed first.
      setTimeout(() => {
        const released = [...overridden];
        overridden.clear();
        for (const media of released) { rateCorrections.delete(media); applySpeed(media); }
        updateIndicator();
      }, 80);
    }

    function isHeldSpeed(media) {
      if (!hold || media.playbackRate <= 1) return false;
      const held = Date.now() - hold.since;
      return held >= HOLD_MS && held <= HOLD_LIMIT && (!hold.media || hold.media === media);
    }

    function orphaned() {
      if (runtimeId === undefined) return false;
      try { if (api.runtime?.id === runtimeId) return false; } catch { /* The extension is gone. */ }
      disabled = true;
      releaseAll();
      updateMonitoring();
      detachIndicator();
      return true;
    }

    function correctSpeed(media) {
      if (globalThis.__vidTuneHeld === media) return;
      if (desiredSpeed === 1 || Math.abs(media.playbackRate - rateFor(media)) < 0.001) return;
      if (isHeldSpeed(media)) { overridden.add(media); return; }
      const now = Date.now();
      const recent = (rateCorrections.get(media) ?? []).filter((time) => now - time < 1000);
      // Do not spin against a player that keeps overriding; try once more after it settles.
      if (recent.length >= 5) {
        if (!rateRetries.has(media) && globalThis.setTimeout) {
          rateRetries.set(media, setTimeout(() => { rateRetries.delete(media); correctSpeed(media); }, 1100));
        }
        return;
      }
      rateCorrections.set(media, [...recent, now]);
      // The player insists: hide our next correction from it, so it does not answer back.
      if (recent.length) silenced.set(media, rateFor(media));
      applySpeed(media);
    }

    function onMediaEvent(event) {
      const media = event.target;
      if (!['video', 'audio'].includes(media?.localName) || !isPlayer(media) || disabled || orphaned()) return;
      if (event.type === 'timeupdate') {
        if (desiredSpeed > 1 && updateLiveLock(media)) applySpeed(media);
        return;
      }
      if (event.type === 'ratechange') {
        const own = silenced.get(media);
        silenced.delete(media);
        if (own !== undefined && Math.abs(media.playbackRate - own) < 0.001) event.stopImmediatePropagation?.();
        else correctSpeed(media);
        updateIndicator();
        return;
      }
      if (event.type === 'seeked' || event.type === 'playing') updateLiveLock(media, true);
      if (event.type === 'volumechange') {
        // Unmuting a feed player is often the first chance to start its audio graph.
        if ((desiredVolume > 1 || desiredMono) && !media.paused && !media.muted && unavailable.has(media)) {
          configure(media).catch(() => {});
        }
        return;
      }
      if (event.type === 'play') lastActiveMedia = media;
      configure(media).then(() => { bindIndicator(mainMedia()); updateIndicator(); }).catch(() => {});
    }

    function onMutations(mutations) {
      cachedTree = null;
      if (orphaned()) return;
      if (scanQueued) return;
      const hasMediaChange = mutations.some(({ addedNodes, removedNodes }) =>
        [...addedNodes, ...removedNodes].some((node) =>
          node.nodeType === 1 && (['video', 'audio'].includes(node.localName) || node.shadowRoot || node.querySelector?.('video, audio') ||
            [...(node.querySelectorAll?.('*') ?? [])].some((element) => element.shadowRoot))
        )
      );
      if (!hasMediaChange) return;
      scanQueued = true;
      queueMicrotask(() => { scanQueued = false; applyAll().catch(() => {}); });
    }

    // At 1x and 100% VidTune leaves players alone, but keeps audio graphs it already built awake.
    function needsMonitoring() {
      return desiredSpeed !== 1 || desiredVolume !== 1 || desiredMono || routedMedia.size > 0;
    }

    function updateMonitoring() {
      if (!disabled && needsMonitoring() && !observer) {
        for (const name of mediaEvents) document.addEventListener(name, onMediaEvent, true);
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        for (const name of ['pointerup', 'pointercancel', 'keyup']) document.addEventListener(name, endHold, true);
        globalThis.window?.addEventListener?.('blur', endHold);
        document.addEventListener('scroll', onViewportChange, true);
        observer = new MutationObserver(onMutations);
        observer.observe(document, { childList: true, subtree: true });
        players();
      } else if ((disabled || !needsMonitoring()) && observer) {
        observer.disconnect();
        observer = null;
        lastActiveMedia = null;
        for (const name of mediaEvents) document.removeEventListener(name, onMediaEvent, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        for (const name of ['pointerup', 'pointercancel', 'keyup']) document.removeEventListener(name, endHold, true);
        globalThis.window?.removeEventListener?.('blur', endHold);
        hold = null;
        overridden.clear();
        document.removeEventListener('scroll', onViewportChange, true);
        for (const root of shadowRoots) {
          for (const name of mediaEvents) root.removeEventListener(name, onMediaEvent, true);
        }
        shadowRoots.clear();
      }
    }

    function recoverAudio() {
      if (desiredVolume !== 1 || desiredMono || routedMedia.size) applyAll().catch(() => {});
    }

    function onViewportChange() {
      if (scanQueued) return;
      scanQueued = true;
      queueMicrotask(() => {
        scanQueued = false;
        applyAll().catch(() => {});
      });
    }

    function state() {
      const media = mainMedia();
      if (disabled) detachIndicator();
      else bindIndicator(media);
      const failed = Boolean(media && unavailable.has(media));
      return {
        count: players().length,
        // The popup shows what is selected here; at 1x it reports whatever the player is doing.
        speed: media && (disabled || desiredSpeed === 1) ? normalize(media.playbackRate) : desiredSpeed,
        volume: media && (disabled || failed && desiredVolume > 1) ? normalizeVolume(media.muted ? 0 : media.volume) : desiredVolume,
        boostUnavailable: failed && desiredVolume > 1,
        mono: desiredMono,
        monoUnavailable: failed && desiredMono,
        boostPending: Boolean(media && desiredVolume > 1 && media.paused && !audioRoutes.has(media)),
        hasVideo: Boolean(media),
        playing: Boolean(media && !media.paused && !media.ended),
        disabled,
        pipAvailable: Boolean(!disabled && media?.requestPictureInPicture && document.pictureInPictureEnabled &&
          !media.disablePictureInPicture && media.readyState >= 2 && media.videoWidth > 0 && media.videoHeight > 0),
        pipActive: Boolean(media && document.pictureInPictureElement === media),
        pipPrompt: Boolean(pipPrompt),
        pipError
      };
    }

    function showPipPrompt(video) {
      pipPrompt?.remove();
      const rect = video.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 50) return false;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'PiP';
      button.setAttribute('aria-label', 'Open Picture in Picture for this video');
      button.title = 'Click to open Picture in Picture';
      Object.assign(button.style, {
        position: 'fixed', zIndex: '2147483647',
        left: `${Math.max(0, Math.min(rect.right - 52, innerWidth - 52))}px`,
        top: `${Math.max(0, rect.top + 12)}px`,
        width: '40px', height: '30px', border: '1px solid #5b9bff', borderRadius: '6px',
        background: '#151f32', color: '#f2f6ff', font: '600 12px system-ui', cursor: 'pointer'
      });
      button.addEventListener('click', () => {
        button.remove();
        pipPrompt = null;
        video.requestPictureInPicture().catch((error) => { pipError = error?.message || 'Picture in Picture could not open'; });
      }, { once: true });
      document.body.append(button);
      pipPrompt = button;
      setTimeout(() => { if (pipPrompt === button) { button.remove(); pipPrompt = null; } }, 20000);
      return true;
    }

    async function togglePip() {
      pipError = null;
      pipPrompt?.remove();
      pipPrompt = null;
      const video = mainMedia();
      try {
        if (!video || !document.pictureInPictureEnabled || !video.requestPictureInPicture || video.disablePictureInPicture) {
          throw new Error('Picture in Picture is unavailable for this video');
        }
        if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
        else await video.requestPictureInPicture();
      } catch (error) {
        if (error?.name === 'NotAllowedError' && video && showPipPrompt(video)) {
          pipError = null;
        } else pipError = error?.message || 'Picture in Picture could not open';
      }
      return state();
    }

    async function setSpeed(value) {
      if (disabled) return state();
      desiredSpeed = normalize(value);
      hold = null;
      overridden.clear();
      for (const media of players()) {
        rateCorrections.delete(media);
        // Choosing 1x is explicit: undo a rate the player had set on its own too.
        if (desiredSpeed === 1) resetSpeed(media);
      }
      if (scopeMode === 'tab') tabScope = { ...tabScope, speed: desiredSpeed };
      updateMonitoring();
      await applyAll();
      updateMonitoring();
      flashIndicator();
      await save('speed', desiredSpeed);
      return state();
    }

    async function save(kind, value) {
      if (scopeMode === 'tab') {
        await api.runtime.sendMessage({ type: kind === 'speed' ? 'SAVE_SCOPED_SPEED' : 'SAVE_SCOPED_VOLUME', [kind]: value });
        return;
      }
      const { settings } = await api.storage.local.get('settings');
      if (scopeMode === 'site') {
        if (!siteHost) return;
        const key = kind === 'speed' ? 'siteSpeeds' : 'siteVolumes';
        const sites = { ...settings?.[key] };
        if ((sites[siteHost] ?? 1) !== value) ownWrites[kind].push(value);
        // The default needs no entry: an unknown site already starts at 1x and 100%.
        if (value === 1) delete sites[siteHost];
        else sites[siteHost] = value;
        await api.storage.local.set({ settings: { ...settings, [key]: sites } });
        return;
      }
      if ((settings?.[kind] ?? 1) !== value) ownWrites[kind].push(value);
      await api.storage.local.set({ settings: { ...settings, [kind]: value } });
    }

    // A change event can arrive for a value this page saved before its latest one.
    function isOwnWrite(kind, value) {
      const index = ownWrites[kind].indexOf(value);
      if (index < 0) return false;
      ownWrites[kind].splice(0, index + 1);
      return true;
    }

    async function setVolume(value, persist) {
      if (disabled) return state();
      desiredVolume = normalizeVolume(value);
      if (persist && scopeMode === 'tab') tabScope = { ...tabScope, volume: desiredVolume };
      updateMonitoring();
      const media = mainMedia();
      if (media && desiredVolume > 0 && media.muted) media.muted = false;
      if (persist) await save('volume', desiredVolume);
      await applyAll();
      updateMonitoring();
      return state();
    }

    async function setMono(enabled) {
      desiredMono = Boolean(enabled);
      updateMonitoring();
      await applyAll();
      updateMonitoring();
      const { settings } = await api.storage.local.get('settings');
      await api.storage.local.set({ settings: { ...settings, mono: desiredMono } });
      return state();
    }

    function seek(direction) {
      const video = mainMedia();
      if (!video || !Number.isFinite(video.currentTime)) return state();
      if (/(^|\.)netflix\.com$/.test(location.hostname)) {
        globalThis.window.dispatchEvent(new CustomEvent('vidtune-seek', { detail: direction * seekSeconds }));
        return state();
      }
      const ranges = video.seekable;
      let start = 0;
      let end = Number.isFinite(video.duration) ? video.duration : null;
      if (ranges?.length) {
        const index = [...Array(ranges.length).keys()].find((i) =>
          video.currentTime >= ranges.start(i) && video.currentTime <= ranges.end(i));
        if (index != null) { start = ranges.start(index); end = ranges.end(index); }
      }
      if (end == null || end <= start) return state();
      video.currentTime = Math.max(start, Math.min(end, video.currentTime + direction * seekSeconds));
      return state();
    }

    const ready = api.runtime.sendMessage({ type: 'GET_VOLUME_SCOPE' }).catch(() => null)
      .then(async (scope) => {
      const { settings } = await api.storage.local.get('settings');
      siteHost = scope?.siteHost || siteHost;
      tabScope = scope?.active ? scope : null;
      disabled = settings?.disabledSites?.includes(siteHost) === true;
      const preferred = globalThis.__vidTunePreferences(settings, siteHost, tabScope);
      scopeMode = preferred.mode;
      desiredSpeed = normalize(preferred.speed);
      desiredVolume = normalizeVolume(preferred.volume);
      desiredMono = settings?.mono === true;
      speedStep = Number(settings?.speedStep) || 0.1;
      seekSeconds = Number(settings?.seekSeconds) || 10;
      updateMonitoring();
      if (!disabled && needsMonitoring()) await applyAll();
    });

    // Re-read everything that applies to this page: mode changes, and saves made by another frame.
    async function syncPreferences() {
      const scope = await api.runtime.sendMessage({ type: 'GET_VOLUME_SCOPE' });
      const { settings } = await api.storage.local.get('settings');
      tabScope = scope?.active ? scope : null;
      const preferred = globalThis.__vidTunePreferences(settings, siteHost, tabScope);
      scopeMode = preferred.mode;
      desiredVolume = normalizeVolume(preferred.volume);
      desiredSpeed = normalize(preferred.speed);
      ownWrites.speed.length = 0;
      ownWrites.volume.length = 0;
      updateMonitoring();
      await applyAll();
      updateMonitoring();
      return state();
    }

    // Give every player back its own speed and volume.
    function releaseAll() {
      for (const media of new Set([...players(), ...routedMedia])) {
        const route = audioRoutes.get(media);
        if (route) { setGain(route, 1); routeMono(route, false); }
        restoreVolume(media);
        unavailable.delete(media);
        if (forcedSpeed.has(media)) resetSpeed(media);
      }
    }

    api.storage.onChanged?.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      const settings = changes.settings.newValue;
      const wasDisabled = disabled;
      disabled = settings?.disabledSites?.includes(siteHost) === true;
      if (disabled && !wasDisabled) {
        pipPrompt?.remove();
        pipPrompt = null;
        releaseAll();
      }
      speedStep = Number(settings?.speedStep) || 0.1;
      seekSeconds = Number(settings?.seekSeconds) || 10;
      let changed = wasDisabled && !disabled;
      if (desiredMono !== (settings?.mono === true)) {
        desiredMono = settings?.mono === true;
        changed = true;
      }
      const before = globalThis.__vidTunePreferences(changes.settings.oldValue, siteHost, tabScope);
      const after = globalThis.__vidTunePreferences(settings, siteHost, tabScope);
      if (before.mode !== after.mode) {
        scopeMode = after.mode;
        pending = pending.then(syncPreferences).catch(() => {});
      } else if (after.mode !== 'tab') {
        // Follow changes saved elsewhere, but only for values that actually changed.
        const speed = normalize(after.speed);
        const volume = normalizeVolume(after.volume);
        if (before.speed !== after.speed && !isOwnWrite('speed', after.speed) && speed !== desiredSpeed) {
          desiredSpeed = speed;
          changed = true;
        }
        if (before.volume !== after.volume && !isOwnWrite('volume', after.volume) && volume !== desiredVolume) {
          desiredVolume = volume;
          changed = true;
        }
      }
      updateMonitoring();
      if (disabled) detachIndicator();
      else if (changed) applyAll().then(updateMonitoring).catch(() => {});
    });

    // hold.js consumes the release of its own holds, so it reports it here.
    globalThis.__vidTuneEndHold = () => endHold();

    controller = {
      // Events of players the document and shadow root listeners cannot hear.
      forward(event) {
        if (!observer) return;
        const media = event.target;
        const root = media.getRootNode?.();
        if (media.isConnected && (root === document || shadowRoots.has(root))) return;
        onMediaEvent(event);
      },
      changed() {
        if (observer) onViewportChange();
      }
    };

    let pending = ready;
    handleMessage = (message, _sender, respond) => {
      if (!['GET_STATE', 'SET_SPEED', 'INCREASE', 'DECREASE', 'RESET', 'SET_VOLUME', 'PREVIEW_VOLUME', 'SYNC_VOLUME_SCOPE', 'SEEK_BACKWARD', 'SEEK_FORWARD', 'TOGGLE_PIP', 'SET_MONO'].includes(message?.type)) return;
      pending = pending.then(async () => {
        if (disabled) return state();
        releaseRemoved();
        const current = state().speed;
        switch (message.type) {
          case 'SET_SPEED': return setSpeed(message.speed);
          case 'INCREASE': return setSpeed(current + speedStep);
          case 'DECREASE': return setSpeed(current - speedStep);
          case 'RESET': return setSpeed(1);
          case 'SET_VOLUME': return setVolume(message.volume, true);
          case 'PREVIEW_VOLUME': return setVolume(message.volume, false);
          case 'SET_MONO': return setMono(message.enabled);
          case 'SYNC_VOLUME_SCOPE': return syncPreferences();
          case 'TOGGLE_PIP': return togglePip();
          case 'SEEK_BACKWARD': return seek(-1);
          case 'SEEK_FORWARD': return seek(1);
          default: return state();
        }
      });
      pending.then(respond, (error) => respond({ error: String(error) }));
      pending = pending.catch(() => {});
      return true;
    };
  }
})();
