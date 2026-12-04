import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { Builder } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import firefox from 'selenium-webdriver/firefox.js';
import { installTestAddons } from './firefox-addons.js';
import { loadExtension } from './chrome-extension.js';

// Never let Selenium Manager download or install a browser on this machine.
process.env.SE_AVOID_BROWSER_DOWNLOAD = 'true';
process.env.SE_CACHE_PATH = resolve('work/selenium-cache');
process.env.SE_AVOID_STATS = 'true';
await mkdir(process.env.SE_CACHE_PATH, { recursive: true });
const wav = Buffer.alloc(44 + 480000, 128);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36);
wav.writeUInt32LE(480000, 40);
const server = createServer((request, response) => {
  if (request.url === '/tone.wav') {
    response.writeHead(200, { 'content-type': 'audio/wav' }); response.end(wav); return;
  }
  if (request.url.startsWith('/media/')) {
    // A third-party media server: byte ranges, but no CORS headers at all.
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Number(range[2]) : wav.length - 1;
    response.writeHead(range ? 206 : 200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes',
      'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${wav.length}` } : {}) });
    response.end(wav.subarray(start, end + 1));
    return;
  }
  if (request.url.startsWith('/redirect/')) {
    // Looks like this site's media, but is served by another one without CORS headers.
    response.writeHead(302, { location: `http://localhost:${server.address().port}/media/redirected.wav` });
    response.end();
    return;
  }
  if (request.url === '/players') {
    const far = `http://localhost:${server.address().port}/media/`;
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(`<!doctype html><title>Players</title><body>
      <button id="podcast">podcast</button><button id="movie">movie</button><button id="reel">reel</button>
      <button id="closed">closed</button><button id="holder">holder</button><button id="redirected">redirected</button><button id="plain">plain</button>
      <script>
      document.querySelector('#podcast').onclick = async () => {
        // Never added to the page, like podcast players built with new Audio().
        window.pod = new Audio();
        pod.src = URL.createObjectURL(await (await fetch('/tone.wav')).blob());
        pod.loop = true; await pod.play();
      };
      function add(id, src) {
        const v = document.createElement('video');
        v.id = id; v.width = 400; v.height = 240; v.controls = true; v.loop = true; v.src = src;
        document.body.append(v); return v.play();
      }
      document.querySelector('#movie').onclick = () => add('movie-player', '${far}first.wav');
      document.querySelector('#reel').onclick = () => {
        document.querySelectorAll('video').forEach((v) => { v.pause(); v.style.display = 'none'; });
        add('reel-player', '/tone.wav');
      };
      document.querySelector('#plain').onclick = () => {
        // Like many players: every Space keydown toggles, and a layer over the video toggles on click.
        const box = document.createElement('div'), layer = document.createElement('div');
        const v = document.createElement('video');
        box.style.cssText = 'position:relative;width:480px;height:270px';
        layer.id = 'layer'; layer.style.cssText = 'position:absolute;inset:0';
        v.id = 'plain-player'; v.width = 480; v.height = 270; v.loop = true; v.src = '/tone.wav';
        box.append(v, layer); document.body.prepend(box);
        const toggle = () => { v.paused ? v.play() : v.pause(); };
        window.keys = { down: 0, repeat: 0, up: 0, click: 0 };
        document.addEventListener('keydown', (e) => { if (e.code !== 'Space') return; e.preventDefault(); keys[e.repeat ? 'repeat' : 'down']++; toggle(); });
        document.addEventListener('keyup', (e) => { if (e.code === 'Space') keys.up++; });
        layer.addEventListener('click', () => { keys.click++; toggle(); });
        document.activeElement.blur();
        return v.play();
      };
      document.querySelector('#redirected').onclick = () => add('redirect-player', '/redirect/video.wav');
      document.querySelector('#closed').onclick = () => {
        const host = document.createElement('div');
        document.body.append(host);
        const v = window.closedVideo = document.createElement('video');
        v.width = 300; v.height = 200; v.loop = true; v.src = '/tone.wav';
        host.attachShadow({ mode: 'closed' }).append(v);
        return v.play();
      };
      document.querySelector('#holder').onclick = () => {
        add('hold-player', '/tone.wav');
        const v = document.querySelector('#hold-player');
        v.controls = false;
        let timer, previous;
        v.onpointerdown = () => { timer = setTimeout(() => { previous = v.playbackRate; v.playbackRate = 2; }, 500); };
        v.onpointerup = () => { clearTimeout(timer); if (previous) { v.playbackRate = previous; previous = null; } };
      };
      </script>`);
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<!doctype html><title>VidTune regression</title><body><video id="main" controls width="400" height="240" src="/tone.wav" loop></video></body>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const useFirefox = process.argv.includes('--firefox');
const profile = useFirefox ? null : await mkdtemp(resolve('work/regression-profile-'));
let driver;
let chromeExtension;
// Branded Chrome ignores --load-extension, so the unpacked build is loaded over the DevTools pipe.
async function startChrome() {
  const options = new chrome.Options().addArguments('--headless=new', '--no-first-run', '--restore-last-session',
    `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging');
  options.enableBidi();
  const browser = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
  chromeExtension = `chrome-extension://${await loadExtension(browser, resolve('dist-chromium'))}`;
  return browser;
}
try {
  if (useFirefox) {
    driver = await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options()
      .setBinary('C:\\Program Files\\Mozilla Firefox\\firefox.exe').addArguments('-headless', '-no-remote'))
      .setFirefoxService(new firefox.ServiceBuilder().addArguments('--allow-system-access')).build();
    await installTestAddons(driver);
  } else {
    driver = await startChrome();
  }
  await driver.get(`http://127.0.0.1:${server.address().port}/`);
  const page = await driver.getWindowHandle();
  await driver.findElement({ id: 'main' }).click();
  await driver.executeScript('return document.querySelector("video").play()');
  let extensionUrl;
  if (useFirefox) {
    await driver.setContext(firefox.Context.CHROME);
    const uuid = await driver.executeScript("return JSON.parse(Services.prefs.getStringPref('extensions.webextensions.uuids'))['vidtune@vidtune.local']");
    await driver.setContext(firefox.Context.CONTENT);
    extensionUrl = `moz-extension://${uuid}`;
  } else {
    extensionUrl = chromeExtension;
  }
  await driver.switchTo().newWindow('tab');
  let popup = await driver.getWindowHandle();
  await driver.get(`${extensionUrl}/popup.html`);
  async function command(message, runtime = false) {
    await driver.switchTo().window(popup);
    const result = await driver.executeAsyncScript(`const done=arguments[arguments.length-1];
      const api=globalThis.browser??globalThis.chrome, message=arguments[0], runtime=arguments[1];
      import(api.runtime.getURL('src/browser.js')).then(async ({activeTab,sendToVideo})=>{
        const tab=await activeTab();
        return runtime ? api.runtime.sendMessage({...message,tabId:tab.id}) : sendToVideo(tab.id,message);
      }).then(done,error=>done({error:String(error)}));`, message, runtime);
    if (result?.error) throw new Error(result.error);
    return result;
  }
  assert.equal((await command({ type: 'SET_VOLUME', volume: 2 })).boostUnavailable, false);
  for (const type of ['SEEK_FORWARD', 'SEEK_BACKWARD']) {
    await command({ type });
    await driver.switchTo().window(page);
    await driver.wait(async () => await driver.executeScript('return !document.querySelector("video").seeking'), 5000);
    const state = await command({ type: 'GET_STATE' });
    assert.equal(state.volume, 2);
    assert.equal(state.boostUnavailable, false);
  }
  console.log('PASS: real seeking preserves boost');
  await command({ type: 'SET_SCOPE_MODE', mode: 'tab' }, true);
  await command({ type: 'SYNC_VOLUME_SCOPE' });
  await command({ type: 'SET_VOLUME', volume: 2.5 });
  await command({ type: 'SET_SPEED', speed: 1.5 });
  await driver.switchTo().window(page);
  await driver.navigate().refresh();
  await driver.findElement({ id: 'main' }).click();
  await driver.executeScript('return document.querySelector("video").play()');
  await driver.wait(async () => (await command({ type: 'GET_STATE' })).volume === 2.5, 5000);
  assert.equal((await command({ type: 'GET_STATE' })).speed, 1.5);
  console.log('PASS: marked tab preserves volume and speed across navigation');
  await driver.switchTo().window(page);
  await driver.executeScript(`const old=document.querySelector('video');
    old.style.position='absolute';old.style.top='-1000px';
    const next=document.createElement('video');next.id='next';next.width=400;next.height=240;
    next.src='/tone.wav';next.controls=true;document.body.append(next);`);
  await command({ type: 'SET_SPEED', speed: 1.75 });
  await driver.switchTo().window(page);
  assert.equal(await driver.executeScript('return document.querySelector("#next").playbackRate'), 1.75);
  await driver.findElement({ id: 'next' }).click();
  await driver.executeScript('return document.querySelector("#next").play()');
  await driver.wait(async () => {
    const state = await command({ type: 'GET_STATE' });
    return state.volume === 2.5 && !state.boostUnavailable;
  }, 5000);
  console.log('PASS: feed player selection and boost transfer');
  await driver.executeScript(`const slider=document.querySelector('#volume-slider');
    for(const value of [20,60]) {slider.value=value;slider.dispatchEvent(new Event('input',{bubbles:true}));}`);
  await driver.wait(async () => (await command({ type: 'GET_STATE' })).volume === 0.36, 5000);
  await driver.executeScript(`const slider=document.querySelector('#volume-slider');
    slider.value=20;slider.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('[data-volume="2"]').click();`);
  await driver.executeAsyncScript('setTimeout(arguments[arguments.length-1], 100)');
  assert.equal((await command({ type: 'GET_STATE' })).volume, 2);
  await command({ type: 'SET_VOLUME', volume: 2.5 });
  console.log('PASS: rapid slider preview uses the latest value and cannot overwrite a preset');
  await driver.get(`${extensionUrl}/options.html`);
  await driver.wait(async () => await driver.executeScript('return !!document.querySelector("#speed-step").value'), 5000);
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
    api.storage.local.get('settings').then(({settings})=>
      api.storage.local.set({settings:{...settings,volume:0.42}})).then(done);`);
  await driver.executeScript('document.querySelector("#settings-form").requestSubmit()');
  await driver.wait(async () => (await driver.findElement({ id: 'feedback' }).getText()) === 'Settings saved.', 5000);
  const saved = await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
    api.storage.local.get('settings').then(({settings})=>done(settings));`);
  assert.equal(saved.volume, 0.42);
  assert.equal(saved.scopeMode, 'tab');
  console.log('PASS: saving an older Settings page preserves newer volume and mode choices');
  await driver.get(`${extensionUrl}/popup.html`);
  if (!useFirefox) {
    // Chrome stops an idle extension worker. Clear session data as well, so the new worker
    // has to rebuild the tab's selection. (Forcing the stop over DevTools hangs the harness.)
    await driver.executeAsyncScript(`const done=arguments[arguments.length-1];
      chrome.storage.session.clear().then(done);`);
    await driver.get('about:blank');
    await driver.manage().setTimeouts({ script: 60000 });
    await driver.executeAsyncScript('setTimeout(arguments[arguments.length-1], 45000)');
    const targets = await driver.sendAndGetDevToolsCommand('Target.getTargets', {});
    assert.equal(targets.targetInfos.filter((target) => target.type === 'service_worker').length, 0);
    await driver.get(`${extensionUrl}/popup.html`);
    const woken = await command({ type: 'GET_VOLUME_SCOPE' }, true);
    assert.equal(woken.active, true);
    assert.equal(woken.volume, 2.5);
    console.log('PASS: the saved tab survives Chrome stopping the idle extension worker');
    await driver.executeAsyncScript(`const done=arguments[arguments.length-1];
      chrome.storage.local.get('settings').then(({settings})=>
        chrome.storage.local.set({settings:{...settings,volume:2.2,speed:1.8}})).then(done);`);
    await driver.quit();
    driver = null;
    driver = await startChrome();
    const handles = await driver.getAllWindowHandles();
    let restoredPage;
    for (const handle of handles) {
      await driver.switchTo().window(handle);
      if ((await driver.getCurrentUrl()).startsWith(`http://127.0.0.1:${server.address().port}/`)) restoredPage = handle;
    }
    assert.ok(restoredPage, 'browser restored the video tab');
    await driver.switchTo().window(restoredPage);
    await driver.switchTo().newWindow('tab');
    popup = await driver.getWindowHandle();
    await driver.get(`${extensionUrl}/popup.html`);
    const restartedScope = await command({ type: 'GET_VOLUME_SCOPE' }, true);
    assert.equal(restartedScope.active, true);
    assert.equal(restartedScope.volume, 2.5);
    const kept = await driver.executeAsyncScript(`const done=arguments[arguments.length-1];
      chrome.storage.local.get('settings').then(({settings})=>done([settings.volume,settings.speed]));`);
    assert.deepEqual(kept, [2.2, 1.8]);
    console.log('PASS: full browser shutdown/relaunch restores the saved tab and keeps the all-tabs values');
  }
  // A newly opened page must follow the selected mode without any click or shortcut.
  async function switchMode(mode) {
    await driver.switchTo().window(popup);
    await driver.get(`${extensionUrl}/popup.html`);
    await driver.wait(async () => await driver.executeScript('return document.querySelector("#status").textContent !== "Checking…"'), 5000);
    await driver.executeScript('document.querySelector(`[data-scope="${arguments[0]}"]`).click()', mode);
    await driver.wait(async () => await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
      api.storage.local.get('settings').then(({settings})=>done(settings.scopeMode));`) === mode, 5000);
  }
  async function newPageRate(host, expected) {
    await driver.switchTo().window(popup);
    await driver.switchTo().newWindow('tab');
    await driver.get(`http://${host}:${server.address().port}/`);
    await driver.executeAsyncScript('setTimeout(arguments[arguments.length-1], 1200)');
    assert.equal(await driver.executeScript('return document.querySelector("video").playbackRate'), expected);
    await driver.close();
    await driver.switchTo().window(popup);
  }
  await driver.switchTo().window(popup);
  await driver.get(`${extensionUrl}/popup.html`);
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
    api.storage.local.get('settings').then(({settings})=>
      api.storage.local.set({settings:{...settings,scopeMode:'all',speed:1.8,volume:1,siteSpeeds:{localhost:2.5},siteVolumes:{}}})).then(done);`);
  await newPageRate('127.0.0.1', 1.8);
  await newPageRate('localhost', 1.8);
  console.log('PASS: All tabs applies the saved speed to new pages on any site');
  await switchMode('tab');
  await newPageRate('127.0.0.1', 1);
  console.log('PASS: Per tab starts new tabs at 1×');
  await switchMode('site');
  // Switching seeds the site that was in use; keep only the profile under test.
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
    api.storage.local.get('settings').then(({settings})=>
      api.storage.local.set({settings:{...settings,siteSpeeds:{localhost:2.5},siteVolumes:{}}})).then(done);`);
  await newPageRate('localhost', 2.5);
  await newPageRate('127.0.0.1', 1);
  console.log('PASS: Per site applies each site its own speed');
  const sleep = (ms) => driver.executeAsyncScript('setTimeout(arguments[1], arguments[0])', ms);
  async function openPlayers(patch) {
    await driver.switchTo().window(popup);
    await driver.get(`${extensionUrl}/popup.html`);
    await driver.executeAsyncScript(`const done=arguments[arguments.length-1],api=globalThis.browser??globalThis.chrome;
      api.storage.local.get('settings').then(({settings})=>
        api.storage.local.set({settings:{...settings,mono:false,siteSpeeds:{},siteVolumes:{},...arguments[0]}})).then(done);`, patch);
    await driver.switchTo().newWindow('tab');
    await driver.get(`http://127.0.0.1:${server.address().port}/players`);
    await sleep(500);
    return driver.getWindowHandle();
  }
  async function onPage(handle, script) {
    await driver.switchTo().window(handle);
    return driver.executeScript(script);
  }
  async function until(handle, script, label) {
    await driver.switchTo().window(handle);
    await driver.wait(async () => await driver.executeScript(script), 15000, label);
  }
  async function stateOf(handle) {
    await driver.switchTo().window(handle);
    return command({ type: 'GET_STATE' });
  }

  const podcast = await openPlayers({ scopeMode: 'all', speed: 1.5, volume: 3 });
  await driver.findElement({ id: 'podcast' }).click();
  await until(podcast, 'return !!window.pod && !pod.paused && pod.playbackRate === 1.5', 'hidden audio gets the speed');
  await sleep(800);
  let state = await stateOf(podcast);
  assert.deepEqual([state.hasVideo, state.volume, state.boostUnavailable], [true, 3, false]);
  console.log('PASS: an audio player that is never on the page gets speed and boost');

  const movie = await openPlayers({ scopeMode: 'all', speed: 1.5, volume: 3 });
  await driver.findElement({ id: 'movie' }).click();
  await until(movie, `const v=document.querySelector('#movie-player');
    return v.crossOrigin==='anonymous' && !v.error && v.readyState>=2 && !v.paused && v.playbackRate===1.5`, 'cross-origin movie is prepared');
  await sleep(800);
  state = await stateOf(movie);
  assert.deepEqual([state.volume, state.boostUnavailable], [3, false]);
  console.log('PASS: boost works for a video whose server sends no CORS headers');

  await onPage(movie, "const v=document.querySelector('#movie-player');v.volume=0.3;v.playbackRate=1");
  await sleep(800);
  assert.deepEqual(await onPage(movie, "const v=document.querySelector('#movie-player');return [v.volume,v.playbackRate]"), [0.3, 1.5]);
  state = await stateOf(movie);
  assert.deepEqual([state.volume, state.speed], [3, 1.5]);
  console.log('PASS: player volume stays the user\'s and the chosen speed is held');

  await onPage(movie, "const v=document.querySelector('#movie-player');v.pause();v.currentTime=30");
  await sleep(400);
  await onPage(movie, "document.querySelector('#movie-player').currentTime=5");
  await onPage(movie, "return document.querySelector('#movie-player').play()");
  await sleep(600);
  state = await stateOf(movie);
  assert.deepEqual([state.volume, state.speed, state.boostUnavailable, state.playing], [3, 1.5, false, true]);
  console.log('PASS: pause, seek back and forward keep the selection');

  await onPage(movie, "const v=document.querySelector('#movie-player');v.src=v.src.replace('first','episode-two');v.play()");
  await until(movie, `const v=document.querySelector('#movie-player');
    return v.currentSrc.includes('episode-two') && !v.error && !v.paused && v.playbackRate===1.5`, 'next episode keeps playing');
  state = await stateOf(movie);
  assert.equal(state.boostUnavailable, false);
  console.log('PASS: a new episode in the same player keeps speed and boost');

  await driver.switchTo().window(movie);
  for (let swipe = 0; swipe < 3; swipe++) {
    await onPage(movie, "document.querySelector('#reel-player')?.remove()");
    await driver.findElement({ id: 'reel' }).click();
    await until(movie, "const v=document.querySelector('#reel-player');return !!v && !v.paused && v.playbackRate===1.5", 'reel gets the speed');
    await sleep(300);
    state = await stateOf(movie);
    assert.deepEqual([state.volume, state.speed, state.boostUnavailable], [3, 1.5, false]);
    await driver.switchTo().window(movie);
  }
  console.log('PASS: scrolling to new feed videos keeps speed and boost');

  // Switch modes from the popup while the tab is playing, then check this and a new tab.
  await stateOf(movie);
  await switchMode('tab');
  await sleep(500);
  state = await stateOf(movie);
  assert.deepEqual([state.volume, state.speed], [3, 1.5]);
  await command({ type: 'SET_SPEED', speed: 2 });
  await command({ type: 'SET_VOLUME', volume: 1.5 });
  await until(movie, "return document.querySelector('#reel-player').playbackRate===2", 'tab speed applies');
  await driver.switchTo().window(popup);
  await driver.switchTo().newWindow('tab');
  await driver.get(`http://127.0.0.1:${server.address().port}/players`);
  const fresh = await driver.getWindowHandle();
  await driver.findElement({ id: 'reel' }).click();
  await sleep(800);
  state = await stateOf(fresh);
  assert.deepEqual([state.volume, state.speed], [1, 1]);
  await switchMode('all');
  await until(movie, "return document.querySelector('#reel-player').playbackRate===1.5", 'all-tabs value returns');
  await until(fresh, "return document.querySelector('#reel-player').playbackRate===1.5", 'all tabs follow');
  console.log('PASS: switching modes updates open tabs, and a new Per tab page starts at defaults');

  const closed = await openPlayers({ scopeMode: 'all', speed: 1.5, volume: 2 });
  await driver.findElement({ id: 'closed' }).click();
  await until(closed, 'return !!window.closedVideo && !closedVideo.paused && closedVideo.playbackRate === 1.5', 'closed player gets the speed');
  await onPage(closed, 'closedVideo.playbackRate = 1');
  await until(closed, 'return closedVideo.playbackRate === 1.5', 'closed player keeps the speed');
  await sleep(500);
  state = await stateOf(closed);
  assert.deepEqual([state.hasVideo, state.boostUnavailable], [true, false]);
  console.log('PASS: a player inside a closed component gets speed and boost');

  const held = await openPlayers({ scopeMode: 'all', speed: 1.5, volume: 1 });
  await driver.findElement({ id: 'holder' }).click();
  await until(held, "const v=document.querySelector('#hold-player');return !!v && !v.paused && v.playbackRate===1.5", 'held player ready');
  await driver.actions().move({ origin: await driver.findElement({ id: 'hold-player' }) }).press().perform();
  await sleep(1300);
  assert.equal(await onPage(held, "return document.querySelector('#hold-player').playbackRate"), 2);
  await driver.actions().release().perform();
  await sleep(400);
  assert.equal(await onPage(held, "return document.querySelector('#hold-player').playbackRate"), 1.5);
  await onPage(held, "document.querySelector('#hold-player').playbackRate = 2");
  await until(held, "return document.querySelector('#hold-player').playbackRate === 1.5", 'locked again');
  console.log('PASS: press-and-hold 2x works and the selection returns on release');

  const redirected = await openPlayers({ scopeMode: 'all', speed: 1, volume: 3 });
  await driver.findElement({ id: 'redirected' }).click();
  await until(redirected, `const v=document.querySelector('#redirect-player');
    return !!v && v.crossOrigin==='anonymous' && !v.error && v.readyState>=2 && !v.paused`, 'redirected media is prepared');
  await sleep(600);
  state = await stateOf(redirected);
  assert.deepEqual([state.volume, state.boostUnavailable], [3, false]);
  console.log('PASS: media redirected to another server is prepared instead of muted');

  for (const speed of [1, 1.5]) {
    const plain = await openPlayers({ scopeMode: 'all', speed, volume: 1 });
    const read = () => onPage(plain, "const v=document.querySelector('#plain-player');return [v.paused,v.playbackRate]");
    await driver.findElement({ id: 'plain' }).click();
    await until(plain, `const v=document.querySelector('#plain-player');return !!v && !v.paused && v.playbackRate===${speed}`, 'plain player ready');
    await driver.actions().keyDown(' ').keyUp(' ').perform();
    await sleep(250);
    assert.equal((await read())[0], true, 'a tap still pauses');
    await driver.actions().keyDown(' ').keyUp(' ').perform();
    await sleep(700);
    assert.deepEqual(await read(), [false, speed]);
    await driver.actions().keyDown(' ').perform();
    for (let i = 0; i < 4; i++) { await sleep(220); await driver.actions().keyDown(' ').perform(); }
    assert.deepEqual(await read(), [false, 2]);
    assert.deepEqual(await onPage(plain, 'return [keys.down, keys.repeat]'), [3, 0], 'repeats never reach the player');
    await driver.actions().keyUp(' ').perform();
    await sleep(700);
    assert.deepEqual(await read(), [false, speed]);
    console.log(`PASS: holding Space gives 2× and returns to ${speed}× without pausing`);

    const layer = await driver.findElement({ id: 'layer' });
    await driver.actions().move({ origin: layer }).press().perform();
    await sleep(900);
    assert.deepEqual(await read(), [false, 2]);
    await driver.actions().release().perform();
    await sleep(700);
    assert.deepEqual(await read(), [false, speed]);
    assert.equal(await onPage(plain, 'return keys.click'), 0, 'the release is not a click');
    await driver.actions().move({ origin: await driver.findElement({ id: 'layer' }) }).click().perform();
    await sleep(300);
    assert.equal((await read())[0], true, 'a quick click still pauses');
    console.log(`PASS: holding the mouse gives 2× and returns to ${speed}× without pausing`);
  }

  await driver.switchTo().window(popup);
  const labels = await driver.executeScript('return document.querySelector(".shell").textContent');
  assert.doesNotMatch(labels, /Layout|Basic|Advanced|Smart Organize|Choose tools|could not load/);
  console.log('PASS: popup shows only the fixed tools');
  console.log(`${useFirefox ? 'Firefox' : 'Chrome'} regression checks passed.`);
} finally {
  if (driver) await driver.quit();
  await new Promise((done) => server.close(done));
}
