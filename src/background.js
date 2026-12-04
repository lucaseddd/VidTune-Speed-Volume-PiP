import { sendToFrame } from './browser.js';

const api = globalThis.browser ?? globalThis.chrome;
const actions = new Set(['INCREASE', 'DECREASE', 'RESET', 'SEEK_BACKWARD', 'SEEK_FORWARD', 'TOGGLE_PIP']);

// Session storage survives worker suspension, but is cleared by a browser restart.
const sessionReady = (async () => {
  const { volumeSessionReady } = await api.storage.session.get('volumeSessionReady');
  if (volumeSessionReady) return;
  const { savedVolumeTabs = {} } = await api.storage.local.get('savedVolumeTabs');
  const tabs = await api.tabs.query({});
  await api.storage.session.set({ volumeSessionReady: true, restoreVolumeTabs: savedVolumeTabs,
    restoreVolumeTabIds: tabs.map((tab) => tab.id) });
})();
let scopeWrites = sessionReady;

async function rememberScope(tabId, scope) {
  const { savedVolumeTabs = {} } = await api.storage.local.get('savedVolumeTabs');
  if (!scope) delete savedVolumeTabs[tabId];
  else {
    const tab = await api.tabs.get(tabId);
    let url = tab.url;
    if (!url) {
      const frames = await api.webNavigation.getAllFrames({ tabId });
      url = frames?.find((frame) => frame.frameId === 0)?.url;
    }
    if (!/^https?:/.test(url ?? '')) return;
    savedVolumeTabs[tabId] = { ...scope, url, index: tab.index };
  }
  await api.storage.local.set({ savedVolumeTabs });
}

async function restoreScope(tabId, scopes, senderTab) {
  if (Object.hasOwn(scopes, tabId)) return;
  const { restoreVolumeTabs = {}, restoreVolumeTabIds = [] } = await api.storage.session.get(['restoreVolumeTabs', 'restoreVolumeTabIds']);
  if (!restoreVolumeTabIds.includes(tabId)) return;
  const tab = senderTab?.id === tabId ? senderTab : await api.tabs.get(tabId);
  let url = tab.url;
  if (!url) {
    const frames = await api.webNavigation.getAllFrames({ tabId });
    url = frames?.find((frame) => frame.frameId === 0)?.url;
  }
  const candidates = Object.entries(restoreVolumeTabs).filter(([, saved]) => saved.url === url && saved.index === tab.index);
  // Never guess when identical tabs from different windows are ambiguous.
  if (candidates.length !== 1) return;
  const samePosition = (await api.tabs.query({})).filter((item) => item.index === tab.index);
  const samePages = await Promise.all(samePosition.map(async (item) => {
    if (item.url) return item.url === url;
    const frames = await api.webNavigation.getAllFrames({ tabId: item.id }).catch(() => []);
    return frames?.find((frame) => frame.frameId === 0)?.url === url;
  }));
  if (samePages.filter(Boolean).length > 1) return;
  const [oldId, saved] = candidates[0];
  scopes[tabId] = { volume: saved.volume, speed: saved.speed };
  delete restoreVolumeTabs[oldId];
  await api.storage.session.set({ restoreVolumeTabs, volumeScopes: scopes });
  const { savedVolumeTabs = {} } = await api.storage.local.get('savedVolumeTabs');
  delete savedVolumeTabs[oldId];
  savedVolumeTabs[tabId] = { ...saved, index: tab.index };
  await api.storage.local.set({ savedVolumeTabs });
}

async function rememberPositions(scopes) {
  const tabs = await api.tabs.query({});
  for (const tab of tabs) {
    if (scopes[tab.id]) await rememberScope(tab.id, scopes[tab.id]);
  }
}

async function volumeScopes() {
  const { volumeScopes, volumeScope } = await api.storage.session.get(['volumeScopes', 'volumeScope']);
  if (volumeScopes) return Object.fromEntries(Object.entries(volumeScopes).map(([tabId, scope]) =>
    [tabId, typeof scope === 'number' ? { volume: scope } : scope]));
  return volumeScope?.tabId ? { [volumeScope.tabId]: { volume: volumeScope.volume } } : {};
}

function changeScopes(update) {
  const task = scopeWrites.then(async () => {
    const scopes = await volumeScopes();
    const result = await update(scopes);
    await api.storage.session.set({ volumeScopes: scopes });
    await api.storage.session.remove('volumeScope');
    return result;
  });
  scopeWrites = task.catch(() => {});
  return task;
}

api.tabs.onRemoved.addListener((tabId, info) => {
  forgetMediaAudio(tabId);
  changeScopes(async (scopes) => {
    delete scopes[tabId];
    // Closing a browser window must not erase its restorable tab preferences.
    if (!info?.isWindowClosing) {
      await rememberScope(tabId, null);
      await rememberPositions(scopes);
    }
  }).catch(() => {});
});

api.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url) return;
  changeScopes(async (scopes) => {
    if (scopes[tabId]) await rememberScope(tabId, scopes[tabId]);
  }).catch(() => {});
});

// Opening, moving or detaching a tab shifts the positions used to match tabs after a restart.
for (const event of [api.tabs.onMoved, api.tabs.onCreated, api.tabs.onAttached]) {
  event?.addListener(() => {
    changeScopes(async (scopes) => {
      await rememberPositions(scopes);
    }).catch(() => {});
  });
}

const clampSpeed = (value) => Math.max(0.1, Math.min(16, Number(value) || 1));
const clampVolume = (value) => Math.max(0, Math.min(3, Number(value) || 0));

// Switching modes must not make the current tab jump: if the new mode has nothing
// saved for this tab or site yet, it starts with what the tab is using now.
async function changeMode(scopes, mode, tabId) {
  const { settings = {} } = await api.storage.local.get('settings');
  const previous = settings.scopeMode ?? 'all';
  let host = null;
  if (Number.isInteger(tabId)) {
    const tab = await api.tabs.get(tabId);
    let url = tab.url;
    if (!url) url = (await api.webNavigation.getAllFrames({ tabId }))?.find((frame) => frame.frameId === 0)?.url;
    if (/^https?:/.test(url ?? '')) host = new URL(url).hostname.toLowerCase();
  }
  const current = previous === 'tab' ? scopes[tabId] ?? {}
    : previous === 'site' ? { speed: settings.siteSpeeds?.[host], volume: settings.siteVolumes?.[host] }
      : { speed: settings.speed, volume: settings.volume };
  const changed = Object.fromEntries(Object.entries({ speed: current.speed, volume: current.volume })
    .filter(([, value]) => value != null && value !== 1));
  const next = { ...settings, scopeMode: mode };
  if (mode === 'tab' && Number.isInteger(tabId) && !scopes[tabId] && Object.keys(changed).length) {
    scopes[tabId] = changed;
    await rememberScope(tabId, scopes[tabId]);
  }
  if (mode === 'site' && host && settings.siteSpeeds?.[host] == null && settings.siteVolumes?.[host] == null) {
    if (changed.speed != null) next.siteSpeeds = { ...settings.siteSpeeds, [host]: changed.speed };
    if (changed.volume != null) next.siteVolumes = { ...settings.siteVolumes, [host]: changed.volume };
  }
  await api.storage.session.set({ volumeScopes: scopes });
  await api.storage.local.set({ settings: next });
  return { mode };
}

// A player's volume can only be boosted if its server lets the page read the audio. For the tab
// that asked, add that permission to audio and video downloads only (never to page requests).
async function allowMediaAudio(tabId) {
  if (!api.declarativeNetRequest) return { allowed: false };
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [{
      id: tabId, priority: 1,
      action: { type: 'modifyHeaders', responseHeaders: [{ header: 'access-control-allow-origin', operation: 'set', value: '*' }] },
      condition: { tabIds: [tabId], resourceTypes: ['media'] }
    }]
  });
  return { allowed: true };
}

function forgetMediaAudio(tabId) {
  api.declarativeNetRequest?.updateSessionRules({ removeRuleIds: [tabId] }).catch(() => {});
}

// Loading another page in the tab ends the permission.
api.webNavigation?.onCommitted?.addListener(({ tabId, frameId }) => {
  if (frameId === 0) forgetMediaAudio(tabId);
});

// In Per tab mode the other frames of the tab (embedded players) must follow a save too.
async function syncOtherFrames(tabId, sourceFrame) {
  const frames = await api.webNavigation?.getAllFrames({ tabId }) ?? [];
  await Promise.allSettled(frames.filter(({ frameId }) => frameId !== sourceFrame)
    .map(({ frameId }) => api.tabs.sendMessage(tabId, { type: 'SYNC_VOLUME_SCOPE' }, { frameId })));
}

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'ALLOW_MEDIA_AUDIO' && sender.tab?.id) {
    allowMediaAudio(sender.tab.id).then(respond, (error) => respond({ allowed: false, error: String(error) }));
    return true;
  }
  if (message?.type === 'GET_VOLUME_SCOPE') {
    const task = scopeWrites.then(async () => {
      const scopes = await volumeScopes();
      const tabId = message.tabId ?? sender.tab?.id;
      await restoreScope(tabId, scopes, sender.tab);
      let siteHost = null;
      try { siteHost = new URL(sender.tab?.url).hostname.toLowerCase(); } catch { /* No web tab. */ }
      return { active: Object.hasOwn(scopes, tabId), volume: scopes[tabId]?.volume, speed: scopes[tabId]?.speed, siteHost };
    });
    scopeWrites = task.catch(() => {});
    task.then(respond, (error) => respond({ error: String(error) }));
    return true;
  }
  if (message?.type === 'SET_SCOPE_MODE' && ['all', 'tab', 'site'].includes(message.mode)) {
    changeScopes((scopes) => changeMode(scopes, message.mode, message.tabId))
      .then(respond, (error) => respond({ error: String(error) }));
    return true;
  }
  if (['SAVE_SCOPED_VOLUME', 'SAVE_SCOPED_SPEED'].includes(message?.type) && sender.tab?.id) {
    changeScopes(async (scopes) => {
      // Only values the user actually set are stored; the others stay at the player default.
      const scope = scopes[sender.tab.id] ??= {};
      if (message.type === 'SAVE_SCOPED_SPEED') scope.speed = clampSpeed(message.speed);
      else scope.volume = clampVolume(message.volume);
      await rememberScope(sender.tab.id, scope);
      return { active: true };
    }).then((result) => {
      respond(result);
      syncOtherFrames(sender.tab.id, sender.frameId ?? 0).catch(() => {});
    }, (error) => respond({ error: String(error) }));
    return true;
  }
  if (!sender.tab?.id) return;
  if (message?.type !== 'INIT_PREFERENCES' && (message?.type !== 'VIDEO_SHORTCUT' || !actions.has(message.action))) return;
  let pageHost = null;
  try { pageHost = new URL(sender.tab.url).hostname.toLowerCase(); } catch { /* No web tab. */ }
  if (pageHost) {
    const task = sessionReady.then(() => api.storage.local.get('settings')).then(({ settings }) =>
      settings?.disabledSites?.includes(pageHost) === true);
    task.then((blocked) => {
      if (blocked) respond({ disabled: true });
      else {
        const type = message.type === 'INIT_PREFERENCES' ? 'GET_STATE' : message.action;
        sendToFrame(sender.tab.id, sender.frameId ?? 0, { type }).then(respond, (error) =>
          respond({ error: String(error) }));
      }
    }, (error) => respond({ error: String(error) }));
    return true;
  }
  const type = message.type === 'INIT_PREFERENCES' ? 'GET_STATE' : message.action;
  sendToFrame(sender.tab.id, sender.frameId ?? 0, { type }).then(respond, (error) => {
    console.warn('VidTune could not control this page:', error);
    respond({ error: String(error) });
  });
  return true;
});
