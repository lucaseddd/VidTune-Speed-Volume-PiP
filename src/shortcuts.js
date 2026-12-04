// A passive key listener is the only work performed on pages until a video shortcut is used.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  let shortcuts = { decrease: 'KeyA', increase: 'KeyD', reset: 'KeyQ', seekBackward: null, seekForward: null, pip: null };
  let seekEnabled = false;
  let disabled = false;
  let siteHost = location.hostname;
  let preferenceKey = null;
  let tabScope = null;
  let scopeMode = 'all';
  let holdSpeed = true;
  // Read by hold.js. A key that is assigned as a shortcut is not available for holding.
  globalThis.__vidTuneHoldAllowed = (code) => !disabled && holdSpeed && !(code && Object.values(shortcuts).includes(code));

  function useSettings(settings) {
    shortcuts = {
      decrease: 'KeyA', increase: 'KeyD', reset: 'KeyQ', seekBackward: null, seekForward: null, pip: null,
      ...settings?.shortcuts
    };
    seekEnabled = settings?.seekEnabled === true;
    holdSpeed = settings?.holdSpeed !== false;
    disabled = settings?.disabledSites?.includes(siteHost) === true;
    if (disabled) { preferenceKey = null; return; }
    const { mode, speed, volume, explicitVolume } = globalThis.__vidTunePreferences(settings, siteHost, tabScope);
    scopeMode = mode;
    const nextKey = speed !== 1 || volume !== 1 || explicitVolume || settings?.mono === true
      ? `${mode}:${speed}:${volume}:${settings?.mono === true}` : null;
    if (!nextKey) preferenceKey = null;
    if (nextKey && nextKey !== preferenceKey) {
      preferenceKey = nextKey;
      api.runtime.sendMessage({ type: 'INIT_PREFERENCES' }).catch(() => {});
    }
  }

  Promise.all([api.storage.local.get('settings'), api.runtime.sendMessage({ type: 'GET_VOLUME_SCOPE' }).catch(() => null)])
    .then(([{ settings }, scope]) => {
      siteHost = scope?.siteHost || siteHost;
      tabScope = scope?.active ? scope : null;
      useSettings(settings);
    }).catch(() => {});
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    const settings = changes.settings.newValue;
    if (settings?.scopeMode !== 'tab' || scopeMode === 'tab') {
      useSettings(settings);
      return;
    }
    api.runtime.sendMessage({ type: 'GET_VOLUME_SCOPE' }).then((scope) => {
      tabScope = scope?.active ? scope : null;
      useSettings(settings);
    }).catch(() => {});
  });

  function inEditable(element) {
    return Boolean(element?.isContentEditable ||
      element?.closest?.('input, textarea, select, [contenteditable], [role="textbox"], [role="searchbox"], [role="combobox"]'));
  }

  const runtimeId = api.runtime.id;
  function onKey(event) {
    // After an extension reload or update this copy is dead: it must not swallow keys.
    if (runtimeId !== undefined && api.runtime?.id !== runtimeId) {
      window.removeEventListener('keydown', onKey, true);
      return;
    }
    if (disabled || !event.isTrusted || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const name = Object.keys(shortcuts).find((key) => shortcuts[key] === event.code);
    if (!name || (name.startsWith('seek') && !seekEnabled)) return;
    const action = {
      decrease: 'DECREASE', increase: 'INCREASE', reset: 'RESET',
      seekBackward: 'SEEK_BACKWARD', seekForward: 'SEEK_FORWARD', pip: 'TOGGLE_PIP'
    }[name];
    if (event.repeat && !['INCREASE', 'DECREASE'].includes(action)) return;
    // Keys act on pages with a video, or with an audio player the user has already started.
    const hasPlayer = globalThis.__vidTuneFindMedia?.().some((media) =>
      media.localName !== 'audio' || !media.paused || media.currentTime > 0);
    if (event.composedPath().some(inEditable) || !hasPlayer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    api.runtime.sendMessage({ type: 'VIDEO_SHORTCUT', action }).catch(() => {});
  }
  window.addEventListener('keydown', onKey, true);
})();
