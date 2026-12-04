# VidTune — Video Speed & Volume

**Your video. Your pace.** Adjust speed from **0.1× to 16×**, boost quiet audio up to **300%**, and pop videos out with Picture-in-Picture — from one compact panel.

[Get it for Firefox](https://addons.mozilla.org/firefox/addon/vidtune/) · [Microsoft Edge](https://microsoftedge.microsoft.com/addons/detail/iocecgnikgeoainkjndpejfgblgnkpmo) · [Download 0.8.63](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/tag/v0.8.63)

![VidTune: speed, volume and Picture-in-Picture](presentation/01-video-control.png)

## Tools

- **Playback speed, 0.1× to 16×:** rush through slow parts or slow down to catch details. One-click presets, a custom value, and A / D / Q keys you can change (the popup and Settings stay in sync).
- **Volume boost, up to 300%:** hear quiet videos and podcasts clearly, or mute in one click.
- **Hold for 2×:** hold Space or the mouse button on a video to skim, release to continue.
- **Audio mono:** both channels in both ears, for a single earbud or one-sided audio.
- **Picture-in-Picture:** keep the video floating while you do something else.
- **Save it your way:** **All tabs** shares one speed and volume everywhere, **Per tab** keeps each tab independent, and **Per site** remembers each website. All three survive a browser restart.

No analytics; preferences stay in your browser.

![All tabs, Per tab or Per site](presentation/02-save-your-way.png)

![Each tool and what it is for](presentation/03-every-tool.png)

## Install

Use the browser store for signed installation and automatic updates. The [release](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/tag/v0.8.63) also includes the source archive, a Chromium build ZIP and a Firefox build. The release notes identify the Firefox signing status.

Protected (DRM) videos and restricted browser pages limit playback controls; protected audio cannot be boosted.

## Changelog

### 0.9.0

- New **Save for** selector: All tabs, Per tab or Per site. It replaces the "This tab only" switch.
- All tabs now keeps volume (as well as speed) after a browser restart, and applies saved speed to new pages without needing a click.
- Open tabs follow speed and volume changes made in another tab.
- New tabs or sites in Per tab / Per site start at 1× and 100% and leave the player's own volume alone.
- Saving the Settings page no longer overwrites site values saved after it was opened.
- New ring-and-play icon.
- One fixed panel: the Basic layout, the layout picker, Smart Organize and Choose tools were removed. Audio mono and Picture-in-Picture now sit side by side.
- The popup shows "Waiting for video…" and keeps looking while it is open, instead of reporting that it could not load.
- Skip backward/forward remains available as keyboard shortcuts in Settings.
- The selected speed and volume apply to every player on the page, so feeds (Shorts, Reels), replaced players and new episodes keep them, as do pause and seek.
- The site's own volume slider is no longer overwritten: it works on top of the VidTune level. At 1× and 100% the player's own speed and volume are left alone.
- Volume boost works with audio players such as generated podcasts, including ones the page never displays, and with videos whose server does not allow audio processing. This needs two new permissions (see the privacy policy).
- Protected (DRM) players are no longer routed through audio processing, which would silence them.
- **Hold for 2×:** hold Space or the mouse button on a playing video, on players with or without that gesture of their own; release to return to your speed. A quick tap or click behaves as before, and holding Space no longer makes players flicker between play and pause. It can be turned off in Settings.
- Live streams play at 1× only while they are close to the live point, where speeding up would stall them.
- The audio engine sleeps while nothing is playing, so it no longer keeps the sound device busy.
- Players inside closed components, and players the page never displays, are found without being moved.
- Media that redirects to another server is prepared before boosting instead of going silent.
- Keyboard skip on Netflix uses Netflix's own player.
- After an extension update, the previous copy releases open pages and stops intercepting keys. Shortcuts also ignore text composition and more kinds of text fields.
- Requires Firefox 140 or later.

### 0.8.63

- Reset global volume to 100% after a browser restart; retain "This tab only" preferences for restored tabs. Explicit site profiles remain saved.
- Resume suspended audio processing after seeking and playback changes, preserving the player's volume and mute.
- Prefer videos inside the viewport and follow feed player changes on scroll.
- Apply the latest slider preview and prevent a pending preview from overriding a volume preset.
- Preserve recent volume and layout changes when saving an older Settings page.
- Fix the invalid source-map-support dependency version that prevented clean installs.
- Add regression tests for Firefox and Edge, including a full Edge shutdown/relaunch. Identical restored tabs in indistinguishable positions across windows are intentionally not matched.

### 0.8.62

- New Basic and Advanced layouts, adaptive height and a refreshed compact interface.
- Editable shortcuts synchronized with Settings, plus a one-click A/D/Q reset.
- New speed presets and an inline Custom value from 0.1× to 16×.
- Tab-only speed and volume survive video navigation without changing global preferences.
- Player volume and mute continue working with amplified audio.
- Refreshed audio switches, centered volume presets and recommended-tool reset.
- Firefox-specific packaging omits the unsupported service worker property.
- Updated screenshots and shorter product descriptions.

### 0.81

- Introduced the adaptive popup and fixes for player volume and tab settings.

## Build

Requires Node.js 20 or later.

~~~sh
npm ci
npm run build
npm run package
~~~

Firefox, Chromium and source archives are written to `release/`.

Run `npm test`, `npm run lint`, `npm run lint:firefox`, `npm run test:regression` and `npm run test:regression:firefox` after building. The regression suites use isolated headless Chrome and Firefox sessions and local media; they never download a browser. The older broad Chromium UI suite still contains pre-0.8.62 layout expectations and is not the release gate for this patch.

[Privacy](PRIVACY.md) · [Support / issues](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/issues)
