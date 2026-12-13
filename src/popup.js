import { activeTab, browserApi, sendToVideo } from './browser.js';
import { summarizeVideos } from './detection.js';
import { loadSettings, updateSettings } from './settings.js';
import { formatSpeed, normalizeSpeed } from './speed.js';
import { formatVolume, positionToVolume, volumeToPosition } from './volume.js';

const WAITING = 'Waiting for video…';
const controls = document.querySelector('#controls');
const status = document.querySelector('#status');
const scopeBar = document.querySelector('#scope-mode');
const shortcutLegend = document.querySelector('.shortcuts');
const volumePresets = document.querySelector('#volume-presets');
const speedValue = document.querySelector('#speed-value');
const slider = document.querySelector('#volume-slider');
const volumeValue = document.querySelector('#volume-value');
const mono = document.querySelector('#mono-toggle');
const pip = document.querySelector('#toggle-pip');
const customButton = document.querySelector('#open-custom-speed');
const customInput = document.querySelector('#custom-speed');
const quickSpeeds = [...controls.querySelectorAll('[data-speed]')].map((button) => Number(button.dataset.speed));
document.querySelector('#version').textContent = `v${browserApi().runtime.getManifest().version}`;
let settings;
let currentTab;
let videoState = { speed: 1, volume: 1, mono: false, hasVideo: false };
let volumeTimer;
let previewVolume;
let volumeRequests = Promise.resolve();
let detectTimer;
let editingShortcut = null;

function setStatus(message, kind = '') {
  status.textContent = message;
  status.className = kind;
}

function renderShortcuts() {
  for (const button of shortcutLegend.querySelectorAll('[data-shortcut]')) {
    const action = button.dataset.shortcut;
    button.querySelector('kbd').textContent = editingShortcut === action ? '…' : settings.shortcuts[action]?.replace(/^Key/, '') || '—';
    button.setAttribute('aria-pressed', String(editingShortcut === action));
  }
}

async function saveShortcuts(shortcuts) {
  try {
    settings = await updateSettings({ shortcuts });
    editingShortcut = null;
    renderShortcuts();
    setStatus('Shortcuts saved', 'ready');
  } catch { setStatus('Could not save shortcuts', 'error'); }
}

// The value sits under the slider thumb and takes the place of an end mark when it gets close.
function showVolume(volume) {
  const position = slider.value / slider.max;
  const scale = volumeValue.parentElement;
  volumeValue.textContent = formatVolume(volume);
  scale.style.setProperty('--position', position);
  scale.classList.toggle('near-start', position < 0.14);
  scale.classList.toggle('near-end', position > 0.86);
}

function renderVideoState(state) {
  if (!state || state.error) throw new Error(state?.error || 'Video unavailable');
  videoState = state;
  document.querySelector('#video-summary').textContent = summarizeVideos(state.count ?? 0);
  setStatus(state.disabled ? 'Disabled on this site' : state.pipPrompt ? 'Click PiP on the video' :
    state.pipError || (state.monoUnavailable ? 'Mono unavailable for this video' :
    state.boostUnavailable ? 'Boost unavailable for this video' : state.boostPending ? 'Play video for boost' :
      state.hasVideo ? 'Ready' : WAITING),
  state.monoUnavailable || state.boostUnavailable || state.pipError ? 'error' : state.hasVideo && !state.disabled ? 'ready' : '');
  const speed = normalizeSpeed(state.speed);
  speedValue.textContent = formatSpeed(speed);
  customInput.step = String(settings.speedStep);
  for (const button of controls.querySelectorAll('[data-speed]')) button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed));
  customButton.setAttribute('aria-pressed', String(!quickSpeeds.includes(speed)));
  for (const button of volumePresets.querySelectorAll('[data-volume]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.volume) === state.volume));
  }
  if (document.activeElement !== slider) slider.value = String(volumeToPosition(state.volume));
  showVolume(state.volume);
  mono.checked = Boolean(state.mono);
  for (const element of controls.querySelectorAll('.speed-stepper button, .speed-presets > *, .volume-presets button, input')) {
    element.disabled = Boolean(state.disabled);
  }
  pip.disabled = Boolean(state.disabled || !state.pipAvailable);
  pip.setAttribute('aria-pressed', String(Boolean(state.pipActive)));
  pip.setAttribute('aria-label', state.pipActive ? 'Close Picture in Picture' : 'Open Picture in Picture');
}

// While the popup is open and nothing was found, keep looking: players often load late.
async function detectVideo() {
  clearTimeout(detectTimer);
  try {
    renderVideoState(await sendToVideo(currentTab.id, { type: 'GET_STATE' }));
    if (videoState.hasVideo || videoState.disabled) return;
  } catch { setStatus(WAITING); }
  detectTimer = setTimeout(detectVideo, 1500);
}

async function send(message) {
  if (!currentTab?.id) return;
  clearTimeout(detectTimer);
  try {
    const state = await sendToVideo(currentTab.id, message);
    renderVideoState(state);
    if (state.pipPrompt) await browserApi().tabs.update(currentTab.id, { active: true });
    if (!state.hasVideo && !state.disabled) setStatus('Saved for the next video');
  } catch { setStatus('Controls unavailable on this page', 'error'); }
}

function sendVolume(volume, persist) {
  if (!currentTab?.id) return;
  if (persist) {
    clearTimeout(volumeTimer);
    volumeTimer = null;
  }
  volumeRequests = volumeRequests.catch(() => {}).then(() => send({ type: persist ? 'SET_VOLUME' : 'PREVIEW_VOLUME', volume }));
}

function renderScope() {
  for (const button of scopeBar.querySelectorAll('[data-scope]')) {
    button.setAttribute('aria-pressed', String(button.dataset.scope === settings.scopeMode));
  }
}

function siteName() {
  try { return new URL(currentTab.url).hostname; } catch { return ''; }
}

async function changeScopeMode(mode) {
  const buttons = [...scopeBar.querySelectorAll('button')];
  for (const button of buttons) button.disabled = true;
  try {
    await volumeRequests;
    const result = await browserApi().runtime.sendMessage({ type: 'SET_SCOPE_MODE', mode, tabId: currentTab?.id });
    if (result.error) throw new Error(result.error);
    settings = await loadSettings();
    renderScope();
    if (currentTab?.id) await send({ type: 'SYNC_VOLUME_SCOPE' });
    setStatus({ all: 'Same settings in every tab', tab: 'This tab keeps its own',
      site: siteName() ? `Saved for ${siteName()}` : 'Saved per site' }[mode], 'ready');
  } catch { setStatus('Could not change where settings are saved', 'error'); }
  finally { for (const button of buttons) button.disabled = false; }
}

function showCustomInput(visible) {
  customButton.hidden = visible;
  customInput.hidden = !visible;
}

shortcutLegend.addEventListener('click', (event) => {
  if (!settings) return;
  const button = event.target.closest('[data-shortcut]');
  if (button) {
    editingShortcut = button.dataset.shortcut;
    renderShortcuts();
    setStatus('Press A–Z · Esc to cancel');
  } else if (event.target.closest('.reset-shortcuts')) {
    const shortcuts = { ...settings.shortcuts };
    for (const action of Object.keys(shortcuts)) {
      if (!['decrease', 'increase', 'reset'].includes(action) && ['KeyA', 'KeyD', 'KeyQ'].includes(shortcuts[action])) shortcuts[action] = null;
    }
    saveShortcuts({ ...shortcuts, decrease: 'KeyA', increase: 'KeyD', reset: 'KeyQ' });
  }
});

controls.addEventListener('click', (event) => {
  const preset = event.target.closest('[data-speed]');
  if (preset) { send({ type: 'SET_SPEED', speed: Number(preset.dataset.speed) }); return; }
  const volume = event.target.closest('[data-volume]');
  if (volume) { sendVolume(Number(volume.dataset.volume), true); return; }
  if (event.target.closest('#open-custom-speed')) {
    customInput.value = String(videoState.speed);
    showCustomInput(true);
    customInput.focus();
    customInput.select();
    return;
  }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action) send({ type: action });
});

customInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    showCustomInput(false);
    return;
  }
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const speed = Number(customInput.value);
  if (!customInput.value.trim() || !Number.isFinite(speed) || speed < 0.1 || speed > 16) {
    setStatus('Enter 0.1×–16×', 'error');
    customInput.focus();
    return;
  }
  showCustomInput(false);
  send({ type: 'SET_SPEED', speed });
});

slider.addEventListener('input', () => {
  previewVolume = positionToVolume(slider.value);
  showVolume(previewVolume);
  if (!volumeTimer) volumeTimer = setTimeout(() => {
    volumeTimer = null;
    sendVolume(previewVolume, false);
  }, 50);
});
slider.addEventListener('change', () => sendVolume(positionToVolume(slider.value), true));
mono.addEventListener('change', () => send({ type: 'SET_MONO', enabled: mono.checked }));

scopeBar.addEventListener('click', (event) => {
  const mode = event.target.closest('[data-scope]')?.dataset.scope;
  if (mode && settings && mode !== settings.scopeMode) changeScopeMode(mode);
});
document.querySelector('#open-settings').addEventListener('click', () => browserApi().runtime.openOptionsPage());
browserApi().storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings || !settings) return;
  if (JSON.stringify(changes.settings.newValue?.shortcuts) === JSON.stringify(changes.settings.oldValue?.shortcuts)) return;
  loadSettings().then(latest => {
    settings = { ...settings, shortcuts: latest.shortcuts };
    renderShortcuts();
  }).catch(() => setStatus('Could not sync shortcuts', 'error'));
});

document.addEventListener('keydown', (event) => {
  if (editingShortcut) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.code === 'Escape') {
      editingShortcut = null; renderShortcuts(); setStatus('Shortcut change canceled'); return;
    }
    if (event.repeat) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^Key[A-Z]$/.test(event.code)) {
      setStatus('Choose a letter A–Z without modifiers', 'error'); return;
    }
    if (Object.entries(settings.shortcuts).some(([action, code]) => action !== editingShortcut && code === event.code)) {
      setStatus('Key already used · choose another', 'error'); return;
    }
    saveShortcuts({ ...settings.shortcuts, [editingShortcut]: event.code });
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.composedPath().some((element) => element?.closest?.('input:not([type="range"]):not([type="radio"]):not([type="checkbox"]), textarea, [contenteditable], [role="textbox"]'))) return;
  const shortcut = Object.keys(settings?.shortcuts ?? {}).find((key) => settings.shortcuts[key] === event.code);
  if (!shortcut || (shortcut.startsWith('seek') && !settings.seekEnabled)) return;
  const action = {
    decrease: 'DECREASE', increase: 'INCREASE', reset: 'RESET',
    seekBackward: 'SEEK_BACKWARD', seekForward: 'SEEK_FORWARD', pip: 'TOGGLE_PIP'
  }[shortcut];
  if (event.repeat && !['INCREASE', 'DECREASE'].includes(action)) return;
  event.preventDefault();
  send({ type: action });
}, true);

try {
  [settings, currentTab] = await Promise.all([loadSettings(), activeTab()]);
  videoState = { ...videoState, speed: settings.speed, volume: settings.volume, mono: settings.mono };
  if (currentTab?.id && settings.scopeMode !== 'all') {
    const scope = await browserApi().runtime.sendMessage({ type: 'GET_VOLUME_SCOPE', tabId: currentTab.id });
    const host = siteName().toLowerCase();
    videoState = settings.scopeMode === 'tab'
      ? { ...videoState, speed: scope.speed ?? 1, volume: scope.volume ?? 1 }
      : { ...videoState, speed: settings.siteSpeeds[host] ?? 1, volume: settings.siteVolumes[host] ?? 1 };
  }
  renderShortcuts();
  renderScope();
  renderVideoState(videoState);
  if (!currentTab?.id) setStatus(WAITING);
  else if (!settings.autoDetect) setStatus('Video scan paused');
  else { setStatus('Checking…'); await detectVideo(); }
} catch { setStatus(WAITING); }
