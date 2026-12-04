import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../src/content.js', import.meta.url), 'utf8');

function fakeVideo({ playing = false, width = 640, height = 360 } = {}) {
  return {
    nodeType: 1, localName: 'video', isConnected: true,
    paused: !playing, ended: false, playbackRate: 1, volume: 1, muted: false, currentTime: 50, duration: 120,
    seekable: { length: 1, start: () => 0, end: () => 120 },
    getBoundingClientRect: () => ({ width, height })
  };
}

function fixture(initialSpeed, initialVideos, extraSettings = {}, globals = {}, scope = { active: false }) {
  const page = { videos: initialVideos, listeners: new Map(), observer: null, settings: { speed: initialSpeed, autoDetect: true, ...extraSettings } };
  let onMessage;
  class Observer {
    constructor(callback) { this.callback = callback; page.observer = this; }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }
  const document = {
    documentElement: {},
    querySelectorAll: () => page.videos,
    addEventListener(name, listener) { page.listeners.set(name, listener); },
    removeEventListener(name) { page.listeners.delete(name); }
  };
  const browser = {
    storage: { local: {
      async get() { return { settings: page.settings }; },
      async set({ settings }) { page.settings = settings; }
    }, onChanged: { addListener(listener) { page.changed = listener; } } },
    runtime: { sendMessage: async () => scope, onMessage: { addListener(listener) { onMessage = listener; } } }
  };
  const context = { browser, document, MutationObserver: Observer, queueMicrotask, location: { hostname: 'example.com' }, ...globals };
  runInNewContext(source, context);
  page.browser = browser;
  page.send = (message) => new Promise((resolve) => { assert.equal(onMessage(message, {}, resolve), true); });
  return page;
}

test('a saved tab volume survives player initialization and video replacement', async () => {
  const video = fakeVideo();
  video.volume = 0.3;
  const scope = { active: true, volume: 0.61 };
  const page = fixture(1, [video], { scopeMode: 'tab', volume: 0.2 }, {}, scope);
  await page.send({ type: 'GET_STATE' });
  assert.equal(video.volume, 0.61);
  assert.equal(page.observer.active, true);
  for (const type of ['loadeddata', 'canplay', 'playing']) {
    video.volume = 0.3;
    page.listeners.get(type)({ type, target: video });
    await page.send({ type: 'GET_STATE' });
    assert.equal(video.volume, 0.61, `${type} must restore the tab's level`);
  }
  const next = fakeVideo();
  video.isConnected = false;
  next.volume = 0.3;
  page.videos = [next];
  page.observer.callback([{ addedNodes: [next], removedNodes: [video] }]);
  await page.send({ type: 'GET_STATE' });
  assert.equal(next.volume, 0.61);
  assert.equal(page.settings.volume, 0.2);
});

test('a tab saved at 100% leaves the player volume to the player', async () => {
  const video = fakeVideo();
  video.volume = 0.3;
  const page = fixture(1, [video], { scopeMode: 'tab' }, {}, { active: true, volume: 1, speed: 1.5 });
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(video.volume, 0.3);
  assert.equal(video.playbackRate, 1.5);
  assert.equal(state.volume, 1);
});

function audioFixture(video, settings = {}, globals = {}) {
  const nodes = [];
  const contexts = [];
  let sourceCount = 0;
  class AudioContext {
    constructor() { contexts.push(this); }
    state = 'running';
    currentTime = 0;
    destination = {};
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    createGain() {
      const node = {
        connect() {}, disconnect() {},
        gain: { value: 1, cancelScheduledValues() {}, setTargetAtTime(value) { this.value = value; } }
      };
      nodes.push(node);
      return node;
    }
    createDynamicsCompressor() {
      return { connect() {}, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} };
    }
    createMediaElementSource() { sourceCount++; return { connect() {} }; }
  }
  video.srcObject = {};
  const page = fixture(1, [video], settings, { AudioContext, setTimeout, clearTimeout, ...globals });
  return { page, contexts, gain: () => nodes[0].gain.value, sourceCount: () => sourceCount };
}

test('seeking resumes the existing audio graph without losing boost or player volume', async () => {
  const video = fakeVideo({ playing: true });
  const { page, contexts, gain, sourceCount } = audioFixture(video, { volume: 2 });
  await page.send({ type: 'GET_STATE' });
  video.volume = 0.4;
  for (const type of ['seeking', 'seeked', 'playing']) {
    contexts[0].state = 'suspended';
    page.listeners.get(type)?.({ type, target: video });
    await new Promise(setImmediate);
    assert.equal(contexts[0].state, 'running', type);
    assert.equal(gain(), 8);
    assert.equal(video.volume, 0.4);
    assert.equal((await page.send({ type: 'GET_STATE' })).boostUnavailable, false);
  }
  assert.equal(sourceCount(), 1);
});

test('blocked audio resume reports failure and retries on a page gesture', async () => {
  const video = fakeVideo({ playing: true });
  const { page, contexts, gain, sourceCount } = audioFixture(video, { volume: 2 });
  await page.send({ type: 'GET_STATE' });
  contexts[0].state = 'suspended';
  video.volume = 0.4;
  contexts[0].resume = async () => { throw new Error('gesture required'); };
  page.listeners.get('playing')({ type: 'playing', target: video });
  await new Promise(setImmediate);
  assert.equal((await page.send({ type: 'GET_STATE' })).boostUnavailable, true);
  contexts[0].resume = async () => { contexts[0].state = 'running'; };
  page.listeners.get('pointerdown')?.({});
  await new Promise(setImmediate);
  assert.equal((await page.send({ type: 'GET_STATE' })).boostUnavailable, false);
  assert.equal(gain(), 8);
  assert.equal(sourceCount(), 1);
  assert.equal(video.volume, 0.4);
});

test('every feed video gets the setting and the popup follows the one on screen', async () => {
  const old = fakeVideo({ playing: true });
  const current = fakeVideo();
  old.getBoundingClientRect = () => ({ left: 0, right: 640, top: -500, bottom: -140, width: 640, height: 360 });
  current.getBoundingClientRect = () => ({ left: 0, right: 640, top: 0, bottom: 360, width: 640, height: 360 });
  const page = fixture(1.5, [old, current], {}, { innerWidth: 1000, innerHeight: 800 });
  await page.send({ type: 'GET_STATE' });
  assert.equal(current.playbackRate, 1.5);
  assert.equal(old.playbackRate, 1.5);
  const next = fakeVideo({ playing: true });
  page.videos.push(next);
  page.listeners.get('scroll')?.({});
  await new Promise(setImmediate);
  assert.equal(next.playbackRate, 1.5);
  assert.equal(next.defaultPlaybackRate, 1.5, 'a reused player keeps the speed on its next source');
});

test('boost follows a replaced playing video on one shared audio context', async () => {
  const old = fakeVideo({ playing: true });
  const { page, contexts, gain, sourceCount } = audioFixture(old, { volume: 2 });
  await page.send({ type: 'GET_STATE' });
  const next = fakeVideo({ playing: true });
  next.srcObject = {};
  old.isConnected = false;
  page.videos = [next];
  page.observer.callback([{ addedNodes: [next], removedNodes: [old] }]);
  await new Promise(setImmediate);
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(state.volume, 2);
  assert.equal(state.boostUnavailable, false);
  assert.equal(gain(), 8);
  assert.equal(sourceCount(), 2);
  assert.equal(contexts.length, 1);
});

test('tab-only speed restores on navigation and never changes global or site speeds', async () => {
  const scope = { active: true, volume: 0.61, speed: 1.75 };
  for (let navigation = 0; navigation < 2; navigation++) {
    const video = fakeVideo();
    const page = fixture(1.25, [video], { scopeMode: 'tab', siteSpeeds: { 'example.com': 1.5 } }, {}, scope);
    await page.send({ type: 'GET_STATE' });
    assert.equal(video.playbackRate, 1.75);
    assert.equal(video.volume, 0.61);
    await page.send({ type: 'SET_SPEED', speed: 2 });
    assert.equal(video.playbackRate, 2);
    assert.equal(page.settings.speed, 1.25);
    assert.equal(page.settings.siteSpeeds['example.com'], 1.5);
  }
});

test('player volume and mute keep the boost without delayed jumps on media events', async () => {
  const video = fakeVideo({ playing: true });
  const { page, gain, sourceCount } = audioFixture(video);
  await page.send({ type: 'SET_VOLUME', volume: 2 });
  assert.equal(gain(), 8);

  for (const level of [0.25, 0, 0.6, 1]) {
    video.volume = level;
    for (const type of ['play', 'loadedmetadata', 'loadstart']) {
      page.listeners.get(type)({ type, target: video });
      await page.send({ type: 'GET_STATE' });
      assert.equal(video.volume, level, `${type} must preserve the player volume`);
      assert.equal(gain(), 8);
    }
    await page.send({ type: 'SET_SPEED', speed: 1.5 });
    assert.equal(video.volume, level);
  }
  video.volume = 0.4;
  video.muted = true;
  page.listeners.get('play')({ type: 'play', target: video });
  assert.equal((await page.send({ type: 'GET_STATE' })).volume, 2);
  assert.equal(video.volume, 0.4);
  assert.equal(video.muted, true);
  video.muted = false;
  assert.equal((await page.send({ type: 'GET_STATE' })).volume, 2);
  assert.equal(gain(), 8);
  assert.equal(sourceCount(), 1);
});

test('the player volume is never overwritten while Web Audio carries the selected level', async () => {
  const video = fakeVideo({ playing: true });
  video.volume = 0.2;
  const { page, gain, sourceCount } = audioFixture(video, { volume: 2 });
  await page.send({ type: 'GET_STATE' });
  assert.equal(video.volume, 0.2);
  assert.equal(gain(), 8);
  video.volume = 0.3;
  for (const [volume, expected] of [[3, 32], [0.5, 0.5], [1, 1], [2, 8]]) {
    const state = await page.send({ type: 'SET_VOLUME', volume });
    assert.equal(state.volume, volume);
    assert.equal(gain(), expected);
    assert.equal(video.volume, 0.3);
  }
  video.volume = 0.9;
  page.listeners.get('playing')({ type: 'playing', target: video });
  await new Promise(setImmediate);
  assert.equal(video.volume, 0.9);
  assert.equal(sourceCount(), 1);
});

test('saved speed covers every player and follows a dynamic replacement', async () => {
  const largePaused = fakeVideo({ width: 1200, height: 700 });
  const smallPlaying = fakeVideo({ playing: true, width: 480, height: 270 });
  const page = fixture(1.5, [largePaused, smallPlaying]);
  const first = await page.send({ type: 'GET_STATE' });
  assert.equal(first.count, 2);
  assert.equal(smallPlaying.playbackRate, 1.5);
  assert.equal(largePaused.playbackRate, 1.5);
  assert.equal(page.observer.active, true);

  const replacement = fakeVideo({ playing: true });
  smallPlaying.isConnected = false;
  page.videos = [replacement];
  page.observer.callback([{ addedNodes: [replacement], removedNodes: [smallPlaying] }]);
  await new Promise(queueMicrotask);
  assert.equal(replacement.playbackRate, 1.5);
});

test('hidden playing media does not steal the popup from the visible player', async () => {
  const hidden = fakeVideo({ playing: true, width: 0, height: 0 });
  const visible = fakeVideo();
  visible.currentTime = 10;
  const page = fixture(1, [hidden, visible]);
  await page.send({ type: 'SEEK_FORWARD' });
  assert.equal(visible.currentTime, 20);
  assert.equal(hidden.currentTime, 50);
});

test('player speed resets are corrected with a bounded retry budget', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1.5, [video]);
  await page.send({ type: 'GET_STATE' });
  for (let i = 0; i < 6; i++) {
    video.playbackRate = 1;
    page.listeners.get('ratechange')({ type: 'ratechange', target: video });
    assert.equal(video.playbackRate, i < 5 ? 1.5 : 1);
  }
  await page.send({ type: 'SET_SPEED', speed: 2 });
  video.playbackRate = 1;
  page.listeners.get('ratechange')({ type: 'ratechange', target: video });
  assert.equal(video.playbackRate, 2);
});

test('shortcut-style messages persist speed and reset idle monitoring', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1, [video]);
  assert.equal(page.observer, null);
  // Only the passive DRM and hidden-player listeners exist before any control is used.
  const idle = [...page.listeners.keys()];
  assert.deepEqual(idle, ['encrypted', 'emptied', 'vidtune-marker']);
  assert.equal((await page.send({ type: 'INCREASE' })).speed, 1.1);
  assert.equal(page.settings.speed, 1.1);
  assert.equal(page.observer.active, true);
  assert.equal((await page.send({ type: 'RESET' })).speed, 1);
  assert.equal(page.settings.speed, 1);
  assert.equal(page.observer.active, false);
  assert.deepEqual([...page.listeners.keys()], idle);
});

test('repeated speed messages apply each 0.1× step in order', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1, [video]);
  const changes = await Promise.all([
    page.send({ type: 'INCREASE' }),
    page.send({ type: 'INCREASE' }),
    page.send({ type: 'INCREASE' })
  ]);
  assert.deepEqual(changes.map(({ speed }) => speed), [1.1, 1.2, 1.3]);
  assert.equal(video.playbackRate, 1.3);
  assert.equal(page.settings.speed, 1.3);
});

test('custom speed step, site profile and seek range are applied', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1, [video], { scopeMode: 'site', speedStep: 0.2, seekSeconds: 15, siteSpeeds: { 'example.com': 1.5 } });
  assert.equal((await page.send({ type: 'GET_STATE' })).speed, 1.5);
  assert.equal((await page.send({ type: 'INCREASE' })).speed, 1.7);
  assert.equal(page.settings.siteSpeeds['example.com'], 1.7);
  assert.equal(page.settings.speed, 1);
  await page.send({ type: 'SEEK_FORWARD' });
  assert.equal(video.currentTime, 65);
  await page.send({ type: 'SEEK_BACKWARD' });
  assert.equal(video.currentTime, 50);
  video.currentTime = 118;
  await page.send({ type: 'SEEK_FORWARD' });
  assert.equal(video.currentTime, 120);
});

test('per-site mode leaves an unsaved site at the player default and drops default entries', async () => {
  const video = fakeVideo();
  video.volume = 0.4;
  const page = fixture(1.5, [video], { scopeMode: 'site', volume: 2, siteSpeeds: { 'other.example': 3 } });
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(state.speed, 1);
  assert.equal(video.volume, 0.4);
  await page.send({ type: 'SET_SPEED', speed: 2 });
  assert.equal(page.settings.siteSpeeds['example.com'], 2);
  await page.send({ type: 'RESET' });
  assert.equal(page.settings.siteSpeeds['example.com'], undefined);
  assert.equal(page.settings.siteSpeeds['other.example'], 3);
  assert.equal(page.settings.speed, 1.5);
});

test('per-tab mode starts a new tab at 1× and leaves the player volume alone', async () => {
  const video = fakeVideo();
  video.volume = 0.4;
  const page = fixture(2, [video], { scopeMode: 'tab', volume: 3 });
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(state.speed, 1);
  assert.equal(video.playbackRate, 1);
  assert.equal(video.volume, 0.4);
});

test('all-tabs mode follows speed saved by another tab and a mode change', async () => {
  const video = fakeVideo();
  const page = fixture(1.5, [video]);
  await page.send({ type: 'GET_STATE' });
  const change = async (patch) => {
    const oldValue = page.settings;
    page.settings = { ...oldValue, ...patch };
    page.changed({ settings: { oldValue, newValue: page.settings } }, 'local');
    await page.send({ type: 'GET_STATE' });
  };
  await change({ speed: 2.5 });
  assert.equal(video.playbackRate, 2.5);
  await change({ scopeMode: 'site' });
  assert.equal(video.playbackRate, 1);
  await change({ scopeMode: 'all' });
  assert.equal(video.playbackRate, 2.5);
});

test('low saved volume follows video replacement and can be reset to 100%', async () => {
  const first = fakeVideo();
  const page = fixture(1, [first], { volume: 0.0004 });
  assert.equal((await page.send({ type: 'GET_STATE' })).volume, 0.0004);
  assert.equal(first.volume, 0.0004);
  assert.equal(page.observer.active, true);
  const replacement = fakeVideo();
  first.isConnected = false;
  page.videos = [replacement];
  page.observer.callback([{ addedNodes: [replacement], removedNodes: [first] }]);
  await new Promise(queueMicrotask);
  assert.equal(replacement.volume, 0.0004);
  await page.send({ type: 'SET_VOLUME', volume: 1 });
  assert.equal(replacement.volume, 1);
  assert.equal(page.settings.volume, 1);
  assert.equal(page.observer.active, false);
});

test('volume preview applies without saving and explicit adjustment unmutes', async () => {
  const video = fakeVideo();
  video.muted = true;
  const page = fixture(1, [video]);
  assert.equal((await page.send({ type: 'GET_STATE' })).volume, 1);
  await page.send({ type: 'PREVIEW_VOLUME', volume: 0.01 });
  assert.equal(video.volume, 0.01);
  assert.equal(video.muted, false);
  assert.equal(page.settings.volume, undefined);
  await page.send({ type: 'SET_VOLUME', volume: 0 });
  assert.equal(page.settings.volume, 0);
});

test('unavailable boost keeps native audio at 100% and reports the limitation', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1, [video]);
  const result = await page.send({ type: 'SET_VOLUME', volume: 3 });
  assert.equal(result.volume, 1);
  assert.equal(result.boostUnavailable, true);
  assert.equal(video.volume, 1);
  assert.equal(page.settings.volume, 3);
});

test('boost waits for a paused video without delaying the popup response', async () => {
  const video = fakeVideo();
  const page = fixture(1, [video]);
  const result = await page.send({ type: 'SET_VOLUME', volume: 3 });
  assert.equal(result.volume, 3);
  assert.equal(result.boostPending, true);
  assert.equal(video.volume, 1);
});

test('a podcast audio player gets the speed and the boost', async () => {
  const audio = fakeVideo({ playing: true, width: 0, height: 0 });
  audio.localName = 'audio';
  const { page, gain } = audioFixture(audio, { volume: 3 });
  audio.duration = 900;
  const state = await page.send({ type: 'SET_SPEED', speed: 1.5 });
  assert.equal(state.hasVideo, true);
  assert.equal(audio.playbackRate, 1.5);
  assert.equal(gain(), 32);
  assert.equal(state.pipAvailable, false);
});

test('short notification sounds are not treated as players', async () => {
  const blip = fakeVideo({ playing: true });
  blip.localName = 'audio';
  blip.duration = 2;
  const page = fixture(2, [blip]);
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(state.hasVideo, false);
  assert.equal(blip.playbackRate, 1);
});

test('at 1× the player speed menu is left alone, and a chosen speed is held', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1, [video], { volume: 0.5 });
  await page.send({ type: 'GET_STATE' });
  video.playbackRate = 1.25;
  for (const type of ['ratechange', 'pause', 'seeked', 'playing']) {
    page.listeners.get(type)({ type, target: video });
    await page.send({ type: 'GET_STATE' });
    assert.equal(video.playbackRate, 1.25, type);
  }
  await page.send({ type: 'SET_SPEED', speed: 2 });
  for (const type of ['ratechange', 'pause', 'seeked', 'playing']) {
    video.playbackRate = 1.25;
    page.listeners.get(type)({ type, target: video });
    await page.send({ type: 'GET_STATE' });
    assert.equal(video.playbackRate, 2, type);
  }
  await page.send({ type: 'RESET' });
  assert.equal(video.playbackRate, 1);
  assert.equal(video.defaultPlaybackRate, 1);
});

test('without Web Audio a lowered level returns the player its own volume afterwards', async () => {
  const video = fakeVideo({ playing: true });
  video.volume = 0.7;
  const page = fixture(1, [video]);
  await page.send({ type: 'SET_VOLUME', volume: 0.25 });
  assert.equal(video.volume, 0.25);
  await page.send({ type: 'SET_VOLUME', volume: 1 });
  assert.equal(video.volume, 0.7);
});

test('protected video is never routed, so it cannot turn silent', async () => {
  const video = fakeVideo({ playing: true });
  const { page, sourceCount } = audioFixture(video, { volume: 2 });
  video.mediaKeys = {};
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(sourceCount(), 0);
  assert.equal(state.boostUnavailable, true);
});

function timers() {
  const pending = [];
  return {
    setTimeout(callback, ms) { const timer = { callback, ms }; pending.push(timer); return timer; },
    clearTimeout(timer) { const index = pending.indexOf(timer); if (index >= 0) pending.splice(index, 1); },
    run(ms) { for (const timer of pending.filter((item) => item.ms === ms)) { this.clearTimeout(timer); timer.callback(); } }
  };
}

test('pressing and holding the video for 2x is respected and the selection returns on release', async () => {
  const video = fakeVideo({ playing: true });
  const clock = { time: 1000, now() { return this.time; } };
  const fake = timers();
  const page = fixture(1.5, [video], {}, { Date: clock, setTimeout: fake.setTimeout, clearTimeout: fake.clearTimeout.bind(fake) });
  await page.send({ type: 'GET_STATE' });
  const press = { type: 'pointerdown', isTrusted: true, button: 0, composedPath: () => [video] };
  const change = async (rate) => {
    video.playbackRate = rate;
    page.listeners.get('ratechange')({ type: 'ratechange', target: video });
    await new Promise(setImmediate);
  };
  page.listeners.get('pointerdown')(press);
  clock.time += 100;
  await change(2);
  assert.equal(video.playbackRate, 1.5, 'a quick click does not unlock the speed');
  page.listeners.get('pointerup')({ type: 'pointerup' });
  clock.time += 5000;
  page.listeners.get('pointerdown')(press);
  clock.time += 700;
  await change(2);
  page.listeners.get('playing')({ type: 'playing', target: video });
  await new Promise(setImmediate);
  assert.equal(video.playbackRate, 2);
  page.listeners.get('pointerup')({ type: 'pointerup' });
  fake.run(80);
  assert.equal(video.playbackRate, 1.5);
  await change(2);
  assert.equal(video.playbackRate, 1.5, 'without a hold the selection stays locked');
});

test('a live stream plays at 1× only while it is close to the live point', async () => {
  const video = fakeVideo({ playing: true });
  let edge = 80;
  video.duration = Infinity;
  video.buffered = { length: 1, end: () => edge };
  const page = fixture(1.5, [video]);
  await page.send({ type: 'GET_STATE' });
  assert.equal(video.playbackRate, 1.5);
  const tick = (type = 'timeupdate') => page.listeners.get(type)({ type, target: video });
  edge = 51;
  tick();
  assert.equal(video.playbackRate, 1);
  tick('ratechange');
  assert.equal(video.playbackRate, 1);
  edge = 56;
  tick();
  assert.equal(video.playbackRate, 1, 'small buffer wobble does not toggle the speed');
  edge = 70;
  tick();
  assert.equal(video.playbackRate, 1.5);
  assert.equal((await page.send({ type: 'GET_STATE' })).speed, 1.5);
});

test('the audio engine sleeps while paused and wakes with playback', async () => {
  const video = fakeVideo({ playing: true });
  const fake = timers();
  const { page, contexts, gain } = audioFixture(video, { volume: 2 },
    { setTimeout: fake.setTimeout, clearTimeout: fake.clearTimeout.bind(fake) });
  await page.send({ type: 'GET_STATE' });
  fake.run(8000);
  assert.equal(contexts[0].state, 'running', 'never while playing');
  video.paused = true;
  page.listeners.get('pause')({ type: 'pause', target: video });
  await new Promise(setImmediate);
  fake.run(8000);
  assert.equal(contexts[0].state, 'suspended');
  video.paused = false;
  page.listeners.get('play')({ type: 'play', target: video });
  await new Promise(setImmediate);
  assert.equal(contexts[0].state, 'running');
  assert.equal(gain(), 8);
});

test('a copy left behind by an extension update releases the page and stops', async () => {
  const video = fakeVideo({ playing: true });
  const page = fixture(1.5, [video]);
  page.browser.runtime.id = 'vidtune';
  await page.send({ type: 'GET_STATE' });
  assert.equal(video.playbackRate, 1.5);
  const listener = page.listeners.get('ratechange');
  delete page.browser.runtime.id;
  listener({ type: 'ratechange', target: video });
  assert.equal(video.playbackRate, 1);
  assert.equal(page.observer.active, false);
});

test('a player that reported DRM is never routed', async () => {
  const video = fakeVideo({ playing: true });
  const { page, sourceCount } = audioFixture(video, { volume: 2 });
  page.listeners.get('encrypted')({ target: video });
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(sourceCount(), 0);
  assert.equal(state.boostUnavailable, true);
});

test('a player outside the document is adopted without being added to it', async () => {
  const audio = fakeVideo({ playing: true, width: 0, height: 0 });
  const heard = new Map();
  Object.assign(audio, { localName: 'audio', isConnected: false, duration: 900,
    addEventListener(name, listener) { heard.set(name, [...heard.get(name) ?? [], listener]); } });
  const page = fixture(1.5, []);
  let announce;
  const marker = { addEventListener(_name, listener) { announce = listener; }, parentNode: audio };
  page.listeners.get('vidtune-marker')({ target: marker });
  announce();
  const state = await page.send({ type: 'GET_STATE' });
  assert.equal(state.hasVideo, true);
  assert.equal(audio.playbackRate, 1.5);
  audio.playbackRate = 1;
  for (const listener of heard.get('ratechange')) listener({ type: 'ratechange', target: audio });
  assert.equal(audio.playbackRate, 1.5);
});

test('a player from a closed component is forgotten once the page removes it', async () => {
  const video = fakeVideo({ playing: true });
  const heard = new Map();
  video.addEventListener = (name, listener) => heard.set(name, [...heard.get(name) ?? [], listener]);
  const page = fixture(1.5, []);
  let announce;
  page.listeners.get('vidtune-marker')({ target: { addEventListener(_name, listener) { announce = listener; }, parentNode: video } });
  announce();
  assert.equal((await page.send({ type: 'GET_STATE' })).hasVideo, true);
  video.isConnected = false;
  video.paused = true;
  for (const listener of heard.get('pause')) listener({ type: 'pause', target: video });
  await new Promise(setImmediate);
  assert.equal((await page.send({ type: 'GET_STATE' })).hasVideo, false);
});

test('keyboard seeking on Netflix goes through its player instead of currentTime', async () => {
  const video = fakeVideo({ playing: true });
  const sent = [];
  class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } }
  const page = fixture(1, [video], {}, { location: { hostname: 'www.netflix.com' }, CustomEvent,
    window: { dispatchEvent: (event) => sent.push(event) } });
  await page.send({ type: 'SEEK_BACKWARD' });
  assert.equal(video.currentTime, 50);
  assert.deepEqual([sent[0].type, sent[0].detail], ['vidtune-seek', -10]);
});

test('the page hook seeks the Netflix watch session', async () => {
  const hook = await readFile(new URL('../src/media-hook.js', import.meta.url), 'utf8');
  let listener;
  const seeks = [];
  const player = { getCurrentTime: () => 60000, seek: (time) => seeks.push(time) };
  const videoPlayer = { getAllPlayerSessionIds: () => ['preview-1', 'watch-2'],
    getVideoPlayerBySessionId: (id) => id === 'watch-2' ? player : null };
  class Media { play() {} }
  runInNewContext(hook, {
    HTMLMediaElement: Media, Element: class { append() {} remove() {} }, Document: class { createElement() {} },
    EventTarget: class { dispatchEvent() {} }, Node: class { getRootNode() {} }, location: { hostname: 'www.netflix.com' },
    addEventListener: (_name, callback) => { listener = callback; },
    netflix: { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer }) } } } }
  });
  listener({ detail: 10 });
  assert.deepEqual(seeks, [70000]);
});

async function holdFixture(video, options = {}) {
  const code = await readFile(new URL('../src/hold.js', import.meta.url), 'utf8');
  const listeners = new Map();
  const fake = timers();
  const context = {
    browser: { runtime: {} }, location: { hostname: options.host ?? 'www.twitch.tv' }, innerWidth: 1000, innerHeight: 700,
    document: { activeElement: null, fullscreenElement: null }, Date, Math,
    setTimeout: fake.setTimeout, clearTimeout: fake.clearTimeout.bind(fake),
    window: { addEventListener: (name, listener) => listeners.set(name, listener) },
    __vidTuneFindMedia: () => [video]
  };
  runInNewContext(code, context);
  const fire = (name, extra = {}) => {
    const event = { isTrusted: true, code: 'Space', repeat: false, button: 0, clientX: 100, clientY: 100,
      composedPath: () => [], stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...extra };
    listeners.get(name)?.(event);
    return event;
  };
  return { listeners, fake, fire, context };
}

function holdVideo() {
  const video = fakeVideo({ playing: true });
  const heard = new Map();
  Object.assign(video, {
    addEventListener: (name, listener) => heard.set(name, listener), removeEventListener: (name) => heard.delete(name),
    play() { this.paused = false; return Promise.resolve(); },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 640, bottom: 360, width: 640, height: 360 })
  });
  return video;
}

test('holding Space speeds up, blocks key repeats and restores the speed on release', async () => {
  const video = holdVideo();
  video.playbackRate = 1.25;
  const { fire, fake } = await holdFixture(video);
  fire('keydown');
  video.paused = true;
  assert.equal(fire('keydown', { repeat: true }).stopped, true);
  fake.run(500);
  assert.deepEqual([video.paused, video.playbackRate], [false, 2]);
  assert.equal(fire('keyup').stopped, true);
  assert.equal(video.playbackRate, 1.25);
});

test('a tap, and Space on a page that only scrolls, are left to the page', async () => {
  const video = holdVideo();
  video.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200 });
  const { fire, fake } = await holdFixture(video);
  fire('keydown');
  assert.equal(fire('keyup').stopped, false);
  fire('keydown');
  assert.equal(fire('keydown', { repeat: true }).stopped, false);
  fake.run(500);
  assert.equal(video.playbackRate, 1);
});

test('a live stream is only sped up while there is something ahead', async () => {
  const video = holdVideo();
  let edge = 51;
  video.duration = Infinity;
  video.buffered = { length: 1, end: () => edge };
  const { fire, fake } = await holdFixture(video);
  fire('pointerdown');
  fake.run(500);
  assert.equal(video.playbackRate, 1);
  fire('pointerup');
  edge = 70;
  fire('pointerdown');
  fake.run(500);
  assert.equal(video.playbackRate, 2);
  fire('pointerup');
  assert.equal(video.playbackRate, 1);
  assert.equal(fire('click').stopped, true);
});

test('YouTube keeps its own gesture, and the setting or a disabled site turns holding off', async () => {
  const youtube = await holdFixture(holdVideo(), { host: 'www.youtube.com' });
  assert.equal(youtube.listeners.size, 0);
  const video = holdVideo();
  const off = await holdFixture(video);
  off.context.__vidTuneHoldAllowed = () => false;
  off.fire('pointerdown');
  off.fake.run(500);
  assert.equal(video.playbackRate, 1);
});
