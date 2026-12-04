# Store listing — VidTune 0.9.0

Use the same text on Firefox Add-ons and Microsoft Edge Add-ons.

The store title keeps the search terms (video, speed, volume booster). The installed extension is named
"VidTune - Speed & Volume" in `manifest.json`. Edge takes its store title from the manifest.

## English (US)

Name: VidTune: Video Speed & Volume Booster

Summary: Your video. Your pace. Change speed, boost quiet audio and use Picture-in-Picture from one compact panel.

Description:
Everything you need to tune a video, in one compact panel.

• Playback speed from 0.1× to 16×: rush through slow parts or slow down to catch every detail. One-click presets, a custom value, and A / D / Q keys you can change.
• Volume boost up to 300%: hear quiet videos and podcasts clearly, or mute in one click.
• Hold for 2×: hold Space or the mouse button on a video to skim through it, release to continue.
• Audio mono: send both channels to both ears. Handy with one earbud or when a video has sound on only one side.
• Picture-in-Picture: keep the video floating while you do something else.
• Save your way: All tabs shares one speed and volume everywhere, Per tab keeps each tab independent, and Per site remembers each website. Your choices stay after you restart the browser.

No analytics. Your preferences stay in your browser. Protected (DRM) content cannot be boosted.

## Permission justification (store review forms)

- declarativeNetRequestWithHostAccess + all sites: only when the user asks for volume boost or mono on media whose server does not allow audio processing, a session rule adds Access-Control-Allow-Origin to audio/video responses of that tab. It is removed when the tab navigates or closes.
- src/media-hook.js runs in the page world to hand over players that sites never add to the page or keep inside closed components, and to perform keyboard skip through the Netflix player.

## Screenshots (1280 × 800)

1. 01-video-control.png — Your video. Your pace.
2. 02-save-your-way.png — All tabs, Per tab or Per site.
3. 03-every-tool.png — What each tool is for.
4. 04-hold-for-2x.png — Hold Space or the mouse button to skim.

Regenerate with `npm run build` followed by `node scripts/presentation.js`.
