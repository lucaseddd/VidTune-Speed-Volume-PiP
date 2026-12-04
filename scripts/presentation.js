import { Builder } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadExtension } from './chrome-extension.js';

// Never let Selenium Manager download or install a browser on this machine.
process.env.SE_AVOID_BROWSER_DOWNLOAD = 'true';
const folder = resolve('presentation/screenshots');
await mkdir(folder, { recursive: true });
await mkdir('work', { recursive: true });
const profile = await mkdtemp(resolve('work/presentation-profile-'));
// A drawn landscape stands in for a video, so the captures contain no third-party content.
const fixture = `<!doctype html><title>Video preview</title><body style="margin:0;background:#000"><video autoplay muted width="640" height="360" style="display:block"></video><script>
const c=document.createElement('canvas');c.width=640;c.height=360;const x=c.getContext('2d');let t=0;
function hill(color,base,height,speed){x.fillStyle=color;x.beginPath();x.moveTo(0,360);for(let i=0;i<=640;i+=8)x.lineTo(i,base-height*Math.abs(Math.sin((i+t*speed)/150)));x.lineTo(640,360);x.fill()}
(function draw(){t++;const sky=x.createLinearGradient(0,0,0,360);sky.addColorStop(0,'#1b2a52');sky.addColorStop(1,'#e08a6a');x.fillStyle=sky;x.fillRect(0,0,640,360);
x.fillStyle='#ffd9a0';x.beginPath();x.arc(470,170,42,0,7);x.fill();hill('#4a3f6b',270,90,1);hill('#2b2a4a',310,70,2);hill('#15182c',350,50,4);setTimeout(draw,50)})();
const v=document.querySelector('video');v.srcObject=c.captureStream();v.play()</script>`;
const server = createServer((_request, response) => response.end(fixture));
await new Promise(done => server.listen(0, '127.0.0.1', done));
const options = new chrome.Options().addArguments('--headless=new', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging');
options.enableBidi();
const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
try {
  const root = `chrome-extension://${await loadExtension(driver, resolve('dist-chromium'))}`;
  await driver.manage().window().setRect({ width: 800, height: 700 });
  await driver.get(`http://127.0.0.1:${server.address().port}/`);
  await driver.wait(async () => await driver.executeScript('return document.querySelector("video").currentTime > 0.5'), 5000);
  const video = await driver.findElement({ css: 'video' });
  await driver.actions().move({ origin: video }).press().perform();
  await driver.wait(async () => await driver.executeScript('return document.getElementById("vidtune-hold-badge")?.textContent.startsWith("2")'), 5000);
  await writeFile(resolve(folder, 'hold.png'), Buffer.from(await video.takeScreenshot(), 'base64'));
  await driver.actions().release().perform();
  await driver.switchTo().newWindow('tab');
  await driver.manage().window().setRect({ width: 800, height: 900 });
  await driver.get(`${root}/popup.html`);
  const ready = () => driver.wait(async () => await driver.executeScript('return document.getElementById("status").textContent === "Ready"'), 5000);
  const shot = async (selector, name) => writeFile(resolve(folder, `${name}.png`),
    Buffer.from(await driver.findElement({ css: selector }).takeScreenshot(), 'base64'));
  await ready();
  await shot('.shell', 'popup');
  await driver.findElement({ css: '[data-scope="site"]' }).click();
  await driver.wait(async () => await driver.executeScript('return document.getElementById("status").textContent.startsWith("Saved for")'), 5000);
  await shot('.shell', 'popup-per-site');
  await driver.get(`${root}/options.html`);
  await driver.wait(async () => await driver.executeScript('return document.querySelectorAll("#key-decrease option").length>1'), 5000);
  await shot('section[aria-labelledby="shortcuts-title"]', 'shortcuts');
  await shot('section[aria-labelledby="hold-title"]', 'hold-setting');
  await shot('section[aria-labelledby="site-title"]', 'site-settings');

  const data = async path => `data:image/png;base64,${(await readFile(path)).toString('base64')}`;
  const popup = await data(resolve(folder, 'popup.png'));
  const perSite = await data(resolve(folder, 'popup-per-site.png'));
  const held = await data(resolve(folder, 'hold.png'));
  const logo = `data:image/svg+xml;base64,${(await readFile('icons/icon.svg')).toString('base64')}`;
  const rows = list => `<dl>${list.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
  const scenes = [
    ['01-video-control', 'Video controls', 'Your video.', 'Your pace.', '<p>Speed up. Turn it up.<br>Keep it simple.</p>',
      [['0.1×–16×', 'speed'], ['up to 300%', 'volume'], ['Hold', 'Space or mouse for 2×'], ['PiP', 'Picture-in-Picture']], 'Compact controls. No analytics.', popup],
    ['02-save-your-way', 'Your settings', 'Save it', 'your way.', '<p>Speed and volume stay saved,<br>even after a browser restart.</p>',
      [['All tabs', 'One setting everywhere'], ['Per tab', 'Each tab on its own'], ['Per site', 'Each website remembered']], 'One click to switch.', perSite],
    ['03-every-tool', 'One panel', 'Every tool', 'has a job.', '',
      [['Speed', 'Skim lectures or catch details'], ['Boost', 'Make quiet videos loud enough'], ['Audio mono', 'Both channels in both ears'],
        ['Hold 2×', 'Skim ahead, release to return'], ['PiP', 'Watch while you do other things'], ['A · D · Q', 'Keys you can change']],
      'Your preferences stay in your browser.', popup],
    ['04-hold-for-2x', 'Hold for 2×', 'Hold to', 'skim.', '<p>Press and hold on the video.<br>Let go to return to your pace.</p>',
      [['Space', 'Hold for 2×'], ['Mouse', 'Hold on the video for 2×'], ['Tap', 'Play and pause as usual']], 'Can be turned off in Settings.', held, 600]
  ];
  for (const [index, [name, tag, title, subtitle, text, list, note, image, width = 400]] of scenes.entries()) {
    const html = `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:#f2f6ff;background:#0a0d13}#stage{width:1280px;height:800px;position:relative;overflow:hidden;background:#0a0d13}.logo{position:absolute;left:80px;top:48px;display:flex;align-items:center;gap:10px;font-size:16px;font-weight:700}.logo img{width:24px;height:24px}.page{position:absolute;right:80px;top:52px;font:13px Consolas,monospace;color:#56647c;letter-spacing:2px}.copy{position:absolute;left:80px;top:0;bottom:0;width:440px;display:flex;flex-direction:column;justify-content:center}.tag{font-size:14px;color:#8c9ab2;margin-bottom:30px}.tag:before{content:"";display:inline-block;width:20px;height:1px;background:#8c9ab2;vertical-align:middle;margin-right:12px}h1{margin:0;font-size:58px;line-height:1.08;letter-spacing:-2px;font-weight:650}h1 span{display:block;color:#6d7b92}p{font-size:20px;line-height:1.6;color:#a0b1cc;margin:24px 0 0}dl{margin:34px 0 0;width:400px}dl div{display:flex;border-top:1px solid #1d2533;padding:14px 0;font-size:15px}dl div:last-child{border-bottom:1px solid #1d2533}dt{width:128px;flex:none;color:#85b6ff;font:600 14px Consolas,monospace}dd{margin:0;color:#b6c3d8}.note{font-size:14px;color:#56647c;margin-top:34px}.hero{position:absolute;right:${width > 400 ? 80 : 130}px;top:50%;transform:translateY(-50%);width:${width}px;border:1px solid #1f2a3d;border-radius:18px;box-shadow:0 30px 80px #0008}</style><div id="stage"><div class="logo"><img src="${logo}">VidTune - Speed &amp; Volume</div><div class="page">0${index + 1} / 0${scenes.length}</div><div class="copy"><div class="tag">VidTune · ${tag}</div><h1>${title}<span>${subtitle}</span></h1>${text}${rows(list)}<div class="note">${note}</div></div><img class="hero" src="${image}"></div>`;
    const file = resolve(`work/${name}.html`);
    await writeFile(file, html);
    await driver.get(pathToFileURL(file).href);
    await driver.sendAndGetDevToolsCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await writeFile(resolve('presentation', `${name}.png`), Buffer.from(await driver.findElement({ css: '#stage' }).takeScreenshot(), 'base64'));
  }
  console.log(`Captured current UI and ${scenes.length} presentation images at 1280 × 800.`);
} finally { await driver.quit(); await new Promise(done => server.close(done)); }
