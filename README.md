<h1 align="center">VidTune: video speed controller and volume booster</h1>

<p align="center">
A free browser extension for Firefox, Edge and Chrome that changes video playback speed from 0.1× to 16×<br>
and boosts volume up to 300%, on YouTube and other sites with HTML5 video.
</p>

<p align="center">
<a href="https://addons.mozilla.org/firefox/addon/vidtune/"><strong>Add to Firefox</strong></a>
&nbsp;&nbsp;&nbsp;
<a href="https://microsoftedge.microsoft.com/addons/detail/iocecgnikgeoainkjndpejfgblgnkpmo"><strong>Add to Edge</strong></a>
&nbsp;&nbsp;&nbsp;
<a href="#install-on-chrome"><strong>Install on Chrome</strong></a>
</p>

<p align="center">
<img src="presentation/popup.png" width="320" alt="VidTune popup with playback speed at 1.5×, volume boost at 200%, Audio mono and Picture-in-Picture">
</p>

## What you can do

| Feature | How it works |
| --- | --- |
| Change video speed | Use the − and + buttons, pick a preset, or type any value from 0.1× to 16× |
| Boost volume | Drag the slider up to 300%, or click Mute, 100%, 200% or 300% |
| Hold for 2× | Hold Space or the mouse button on a video and release to go back. YouTube has its own version of this |
| Audio mono | Hear the left and right channels in both ears |
| Picture-in-Picture | Keep the video floating over other windows |
| Choose what gets saved | One setting for all tabs, one per tab, or one per site |

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| <kbd>A</kbd> | Slower |
| <kbd>D</kbd> | Faster |
| <kbd>Q</kbd> | Back to 1× |

You can change these letters in the popup. The settings page also lets you set keys for Picture-in-Picture and for skipping backward and forward, and turn VidTune off on a specific site.

## Install on Chrome

VidTune is not on the Chrome Web Store, so you load it by hand:

1. Download the `chromium.zip` file from the [latest release](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click **Load unpacked** and select the unzipped folder.

## Privacy

VidTune does not collect or send your browsing history, video titles or account information. Your settings stay in your browser. It asks for access to all sites so it can find video players and apply your settings to them. The [privacy policy](PRIVACY.md) explains each permission.

## Limitations

Volume boost and Audio mono are not applied to DRM-protected video, because processing that audio would silence it.

Firefox needs version 140 or later.

## Build from source

You need Node.js 20 or later.

```sh
npm install
npm run build
npm test
```

The build writes the Firefox extension to `dist/` and the Chrome and Edge extension to `dist-chromium/`.

Found a bug or a site where VidTune does not work? [Open an issue](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/issues) with the page address and your browser.
