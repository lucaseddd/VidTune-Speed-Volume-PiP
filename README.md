# VidTune - Speed & Volume

Video speed and volume from one small panel, for Firefox, Chrome and Edge.

[**Firefox Add-ons**](https://addons.mozilla.org/firefox/addon/vidtune/) · [**Microsoft Edge Add-ons**](https://microsoftedge.microsoft.com/addons/detail/iocecgnikgeoainkjndpejfgblgnkpmo) · [**Latest release**](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/latest)

<p align="center">
  <img src="presentation/screenshots/popup.png" width="400" alt="The VidTune panel: Save for, playback speed, volume boost, Audio mono and Picture-in-Picture">
</p>

## Features

| Feature | What it does |
| --- | --- |
| **Playback speed** | 0.1× to 16×, with presets and a custom value. |
| **Volume boost** | Up to 300% for quiet videos and podcasts, or mute in one click. |
| **Hold for 2×** | Hold Space or the mouse button on a video to skim ahead. |
| **Audio mono** | Both channels in both ears, for a single earbud or one-sided audio. |
| **Picture-in-Picture** | Keeps the video floating while you do something else. |

No analytics. Your preferences stay in your browser.

## Save for

Choose in the panel where your speed and volume apply:

| Mode | Behaviour |
| --- | --- |
| **All tabs** (default) | One speed and volume everywhere. Open tabs follow your changes. |
| **Per tab** | Each tab keeps its own. A new tab starts at 1× and 100%. |
| **Per site** | Each website is remembered. A new site starts at 1× and 100%. |

All three are kept after a browser restart, and your selection stays applied through pause, seek, new episodes and feeds such as Shorts and Reels. The site's own volume slider keeps working on top of the VidTune level.

## Hold for 2×

<p align="center">
  <img src="presentation/screenshots/hold.png" width="480" alt="A video playing with the 2× label shown while holding">
</p>

- Hold **Space** or the **mouse button** on a playing video for half a second, and release to return to your speed.
- A quick tap or click still plays and pauses.
- YouTube has this gesture built in, so VidTune leaves it to YouTube.
- A live stream only speeds up while there is video buffered ahead of you.
- If the video is small and Space scrolls the page, hold the mouse button instead.
- You can turn it off in Settings.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| **A** / **D** | Slower / faster, in steps of 0.1× |
| **Q** | Back to 1× |

Click a key in the panel to change it. In Settings (the gear) you can also change the step, assign keys for Picture-in-Picture and skipping backward or forward, manage saved sites and disable VidTune on a site.

## Install

**From a store:** use the Firefox or Edge link above. A new version appears there after the store reviews it.

**From the [latest release](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/latest):**

- **Chrome or Edge:** extract the Chromium ZIP, open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked** and select the folder.
- **Firefox 140 or later:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the XPI. It is unsigned, so Firefox removes it when it closes.

Reload tabs that were already open.

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab`, `scripting` | Find and control videos on the current page. |
| `storage` | Save your preferences. |
| `webNavigation` | Find players inside frames. |
| Access to all sites | Detect players, listen for shortcuts and the hold gesture, and apply saved settings. |
| `declarativeNetRequestWithHostAccess` | Used only when boost or mono needs it: adds one response header to audio and video downloads of that tab, until it navigates or closes. |

## Limitations

- Protected (DRM) audio cannot be boosted or mixed to mono.
- Sound that a page generates without an audio or video player cannot be controlled.
- Extensions cannot run on browser pages or extension stores.
- In Firefox, Picture-in-Picture needs a click on the page, using the button VidTune shows on the video.

## Development

Requires Node.js 20 or later.

~~~sh
npm ci
npm run build                      # dist/ (Firefox) and dist-chromium/
npm run package                    # archives in release/
npm test
npm run lint
npm run lint:firefox
npm run test:regression            # Chrome
npm run test:regression:firefox
node scripts/presentation.js       # regenerate the images
~~~

Build before the browser checks. They run headless against local test pages, using the browsers already installed.

---

[Changelog](CHANGELOG.md) · [Privacy policy](PRIVACY.md) · [Support and issues](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/issues)
