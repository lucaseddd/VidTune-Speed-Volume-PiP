<div align="center">

<img src="icons/icon-128.png" width="72" alt="">

# VidTune - Speed & Volume

### Make videos faster, slower or louder.

[**Firefox**](https://addons.mozilla.org/firefox/addon/vidtune/) &nbsp;·&nbsp; [**Edge**](https://microsoftedge.microsoft.com/addons/detail/iocecgnikgeoainkjndpejfgblgnkpmo) &nbsp;·&nbsp; [**Chrome (download)**](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/latest)

<img src="presentation/hero.png" width="820" alt="A video at 2× with the VidTune panel showing 1.5× speed and 200% volume">

| ⏩ Speed | 🔊 Volume | 👆 Hold for 2× |
| :---: | :---: | :---: |
| From 0.1× to 16× | Boost up to 300% | Space or mouse button |

Also **Audio mono** and **Picture-in-Picture**. No analytics.

</div>

<br>

<details>
<summary><b>How to use it</b></summary>

- Pick a speed and volume in the panel. Under **Save for**, choose where they apply: **All tabs**, **Per tab** or **Per site**. They are kept after a browser restart.
- Hold **Space** or the **mouse button** on a playing video for 2×, and release to go back. A quick tap still plays and pauses. YouTube has this built in.
- Keys: **A** slower, **D** faster, **Q** back to 1×. Change them in the panel or in Settings.

</details>

<details>
<summary><b>Install from the download</b></summary>

- **Chrome or Edge:** extract the Chromium ZIP from the [latest release](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/latest), open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked** and select the folder.
- **Firefox 140 or later:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the XPI. It is unsigned, so Firefox removes it when it closes.
- Reload tabs that were already open.

</details>

<details>
<summary><b>Permissions and limitations</b></summary>

- VidTune needs access to sites to find players, listen for your keys and apply your settings.
- When boost or mono needs it, one response header is added to audio and video downloads of that tab only. See the [privacy policy](PRIVACY.md).
- Protected (DRM) audio cannot be boosted.
- A live stream only speeds up while there is video buffered ahead.
- Browser pages and extension stores do not allow extensions.

</details>

<details>
<summary><b>For developers</b></summary>

Node.js 20 or later.

~~~sh
npm ci
npm run build
npm run package
npm test
npm run lint
npm run lint:firefox
npm run test:regression
npm run test:regression:firefox
node scripts/presentation.js
~~~

</details>

---

<div align="center">

[Changelog](CHANGELOG.md) · [Privacy](PRIVACY.md) · [Support](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/issues)

</div>
