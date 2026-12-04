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
const server = createServer((_request, response) => response.end('<!doctype html><title>Video preview</title><video autoplay width="640" height="360"></video>' +
  '<script>const c=document.createElement("canvas");c.width=640;c.height=360;const x=c.getContext("2d");' +
  'setTimeout(function draw(){x.fillRect(0,0,640,360);setTimeout(draw,100)});' +
  'const v=document.querySelector("video");v.srcObject=c.captureStream();v.play()</script>'));
await new Promise(done => server.listen(0, '127.0.0.1', done));
const options = new chrome.Options().addArguments('--headless=new', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging');
options.enableBidi();
const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
try {
  const root = `chrome-extension://${await loadExtension(driver, resolve('dist-chromium'))}`;
  await driver.get(`http://127.0.0.1:${server.address().port}/`);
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
  await shot('section[aria-labelledby="site-title"]', 'site-settings');

  const data = async path => `data:image/png;base64,${(await readFile(path)).toString('base64')}`;
  const popup = await data(resolve(folder, 'popup.png'));
  const perSite = await data(resolve(folder, 'popup-per-site.png'));
  const logo = `data:image/svg+xml;base64,${(await readFile('icons/icon.svg')).toString('base64')}`;
  const rows = list => `<dl>${list.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
  const scenes = [
    ['01-video-control', 'Video controls', 'Your video.', 'Your pace.', '<p>Speed up. Turn it up.<br>Keep it simple.</p>',
      [['0.1×–16×', 'speed'], ['up to 300%', 'volume'], ['PiP', 'Picture-in-Picture']], 'Compact controls. No analytics.', popup],
    ['02-save-your-way', 'Your settings', 'Save it', 'your way.', '<p>Speed and volume stay saved,<br>even after a browser restart.</p>',
      [['All tabs', 'One setting everywhere'], ['Per tab', 'Each tab on its own'], ['Per site', 'Each website remembered']], 'One click to switch.', perSite],
    ['03-every-tool', 'One panel', 'Every tool', 'has a job.', '',
      [['Speed', 'Skim lectures or catch details'], ['Boost', 'Make quiet videos loud enough'], ['Audio mono', 'Both channels in both ears'],
        ['PiP', 'Watch while you do other things'], ['A · D · Q', 'Keys you can change']], 'Your preferences stay in your browser.', popup]
  ];
  for (const [index, [name, tag, title, subtitle, text, list, note, image]] of scenes.entries()) {
    const html = `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:#f2f6ff;background:#0a0d13}#stage{width:1280px;height:800px;position:relative;overflow:hidden;background:#0a0d13}.logo{position:absolute;left:80px;top:48px;display:flex;align-items:center;gap:10px;font-size:16px;font-weight:700}.logo img{width:24px;height:24px}.page{position:absolute;right:80px;top:52px;font:13px Consolas,monospace;color:#56647c;letter-spacing:2px}.copy{position:absolute;left:80px;top:0;bottom:0;width:440px;display:flex;flex-direction:column;justify-content:center}.tag{font-size:14px;color:#8c9ab2;margin-bottom:30px}.tag:before{content:"";display:inline-block;width:20px;height:1px;background:#8c9ab2;vertical-align:middle;margin-right:12px}h1{margin:0;font-size:58px;line-height:1.08;letter-spacing:-2px;font-weight:650}h1 span{display:block;color:#6d7b92}p{font-size:20px;line-height:1.6;color:#a0b1cc;margin:24px 0 0}dl{margin:34px 0 0;width:400px}dl div{display:flex;border-top:1px solid #1d2533;padding:14px 0;font-size:15px}dl div:last-child{border-bottom:1px solid #1d2533}dt{width:128px;flex:none;color:#85b6ff;font:600 14px Consolas,monospace}dd{margin:0;color:#b6c3d8}.note{font-size:14px;color:#56647c;margin-top:34px}.hero{position:absolute;right:130px;top:50%;transform:translateY(-50%);width:400px;border:1px solid #1f2a3d;border-radius:18px;box-shadow:0 30px 80px #0008}</style><div id="stage"><div class="logo"><img src="${logo}">VidTune</div><div class="page">0${index + 1} / 0${scenes.length}</div><div class="copy"><div class="tag">VidTune · ${tag}</div><h1>${title}<span>${subtitle}</span></h1>${text}${rows(list)}<div class="note">${note}</div></div><img class="hero" src="${image}"></div>`;
    const file = resolve(`work/${name}.html`);
    await writeFile(file, html);
    await driver.get(pathToFileURL(file).href);
    await driver.sendAndGetDevToolsCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await writeFile(resolve('presentation', `${name}.png`), Buffer.from(await driver.findElement({ css: '#stage' }).takeScreenshot(), 'base64'));
  }
  console.log('Captured current UI and three 1280 × 800 presentation images.');
} finally { await driver.quit(); await new Promise(done => server.close(done)); }
