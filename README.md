# VidTune - Speed & Volume

**Your video. Your pace.** Change playback speed from **0.1× to 16×**, boost quiet audio up to **300%**, hold to skim at **2×** and pop videos out with Picture-in-Picture, all from one compact panel. For Firefox, Chrome and Edge.

[**Firefox Add-ons**](https://addons.mozilla.org/firefox/addon/vidtune/) · [**Microsoft Edge Add-ons**](https://microsoftedge.microsoft.com/addons/detail/iocecgnikgeoainkjndpejfgblgnkpmo) · [**Download 0.9.0**](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/tag/v0.9.0)

> Stores publish an update only after their own review. If a store still shows an older version, use the files from the release.

![VidTune panel: speed, volume, hold for 2× and Picture-in-Picture](presentation/01-video-control.png)

## What you get

| Tool | What it is for |
| --- | --- |
| **Playback speed, 0.1× to 16×** | Rush through slow parts or slow down to catch details. Presets, a custom value, and keys you can change. |
| **Volume boost, up to 300%** | Hear quiet videos and generated podcasts clearly, or mute in one click. |
| **Hold for 2×** | Hold Space or the mouse button on a video to skim ahead; release to return to your speed. |
| **Audio mono** | Both channels in both ears, for a single earbud or one-sided audio. |
| **Picture-in-Picture** | Keep the video floating while you do something else. |
| **Save for** | Choose where your speed and volume apply: all tabs, each tab or each site. |

No analytics. Your preferences stay in your browser.

## Save your way

![All tabs, Per tab or Per site](presentation/02-save-your-way.png)

| Mode | Behaviour |
| --- | --- |
| **All tabs** (default) | One speed and volume everywhere. Open tabs follow your changes. |
| **Per tab** | Each tab keeps its own. A new tab starts at 1× and 100%. |
| **Per site** | Each website is remembered. A new site starts at 1× and 100%. |

All three are kept after a browser restart. Your selection stays applied through pause, seek, new episodes and scrolling through feeds such as Shorts and Reels. The site's own volume slider keeps working on top of the VidTune level, and at 1× and 100% VidTune leaves the player alone.

## Hold for 2×

![Hold on the video to play at 2×](presentation/04-hold-for-2x.png)

- Hold **Space** or the **mouse button** on a playing video for half a second. A small **2×** label shows while you hold.
- A quick tap or click still plays and pauses as the site intends, and holding Space no longer makes a player flicker between the two.
- YouTube has this gesture built in, so VidTune stays out of its way there.
- A live stream can only run faster while there is video buffered ahead of you. At the live point VidTune says so instead of stalling the stream.
- On a page where the video is small and the player does not use Space, Space keeps scrolling the page; hold the mouse button instead.
- Turn it off in **Settings → Hold for 2×**.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| **A** / **D** | Slower / faster, in steps of 0.1× (the step is adjustable) |
| **Q** | Back to 1× |
| Unassigned | Picture-in-Picture, skip backward and skip forward (choose letters in Settings) |

Shortcuts do not run while you type in a field. Click a key in the panel, or open Settings, to change it.

## Settings

The gear in the panel opens Settings: speed step, shortcuts, hold for 2×, skip length, a speed and volume for each saved site, and an option to disable VidTune on a site.

![Hold for 2× setting](presentation/screenshots/hold-setting.png)

![Each tool and what it is for](presentation/03-every-tool.png)

## Install

**From a store** (signed, with automatic updates): use the Firefox or Edge link above.

**From the [release](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/tag/v0.9.0)**:

- **Chrome or Edge:** extract the Chromium ZIP, open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose **Load unpacked** and select the extracted folder.
- **Firefox 140 or later:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the XPI. This package is unsigned, so Firefox removes it when it closes.

Reload tabs that were already open after installing or updating.

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab`, `scripting` | Find and control videos on the current page. |
| `storage` | Save your preferences in the browser. |
| `webNavigation` | Find players inside frames. |
| Access to all sites | Detect players, listen for your shortcuts and the hold gesture, and apply saved settings. |
| `declarativeNetRequestWithHostAccess` | Only when boost or mono needs it for media whose server blocks audio processing: adds one response header to audio and video downloads of that tab, until it navigates or closes. |

Details are in the [privacy policy](PRIVACY.md).

## Limitations

- Protected (DRM) audio cannot be boosted or mixed to mono.
- Pages that generate sound without an audio or video player cannot be controlled.
- Browser pages and extension stores do not allow extensions to run.
- In Firefox, Picture-in-Picture needs a click on the page: use the button VidTune shows on the video.

## Changelog

### 0.9.0

**New**

- **Save for** selector: All tabs, Per tab or Per site. It replaces the "This tab only" switch.
- **Hold for 2×** with Space or the mouse button, with a Settings toggle.
- New name, **VidTune - Speed & Volume**, and a new ring-and-play icon.
- One fixed panel: the Basic layout, the layout picker, Smart Organize and Choose tools were removed. Audio mono and Picture-in-Picture sit side by side.

**Fixed and improved**

- The selected speed and volume apply to every player on the page, so feeds, replaced players and new episodes keep them, as do pause and seek.
- All tabs keeps volume as well as speed after a browser restart and applies to new pages without a click. Open tabs follow changes made in another tab.
- The site's own volume slider is no longer overwritten.
- Volume boost works with audio players such as generated podcasts, including ones the page never displays, with players inside closed components, and with media whose server does not allow audio processing.
- Protected (DRM) players are left out of audio processing, which would silence them. Media that redirects to another server is prepared first.
- Live streams play at 1× while they are close to the live point.
- The popup shows "Waiting for video…" and keeps looking instead of reporting that it could not load.
- Saving Settings no longer overwrites site values saved after the page was opened.
- The audio engine sleeps while nothing is playing.
- Keyboard skip on Netflix goes through Netflix's player.
- After an extension update, the previous copy releases open pages. Shortcuts also ignore text composition and more kinds of text fields.

**Changed requirements**

- Two new permissions: `declarativeNetRequestWithHostAccess` and access to all sites.
- Firefox 140 or later.

### 0.8.63

- Reset global volume to 100% after a browser restart; retain "This tab only" preferences for restored tabs. Explicit site profiles remain saved.
- Resume suspended audio processing after seeking and playback changes, preserving the player's volume and mute.
- Prefer videos inside the viewport and follow feed player changes on scroll.
- Apply the latest slider preview and prevent a pending preview from overriding a volume preset.
- Preserve recent volume and layout changes when saving an older Settings page.
- Fix the invalid source-map-support dependency version that prevented clean installs.
- Add regression tests for Firefox and Edge, including a full Edge shutdown/relaunch.

### 0.8.62

- New Basic and Advanced layouts, adaptive height and a refreshed compact interface.
- Editable shortcuts synchronized with Settings, plus a one-click A/D/Q reset.
- New speed presets and an inline Custom value from 0.1× to 16×.
- Tab-only speed and volume survive video navigation without changing global preferences.
- Player volume and mute continue working with amplified audio.

### 0.81

- Introduced the adaptive popup and fixes for player volume and tab settings.

## Build and test

Requires Node.js 20 or later.

~~~sh
npm ci
npm run build      # dist/ (Firefox) and dist-chromium/
npm run package    # Firefox, Chromium and source archives in release/
~~~

~~~sh
npm test
npm run lint
npm run lint:firefox
npm run test:regression
npm run test:regression:firefox
node scripts/presentation.js   # regenerate the images
~~~

Build before the browser checks. The regression suites use isolated headless Chrome and Firefox sessions with local test pages and never download a browser. The older broad Chromium UI suite still expects the pre-0.8.62 layout and is not a release gate.

## Links

[Privacy](PRIVACY.md) · [Support and issues](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/issues)
