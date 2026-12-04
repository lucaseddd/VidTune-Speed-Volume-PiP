# Changelog

## 0.9.0

### New

- **Save for** selector: All tabs, Per tab or Per site. It replaces the "This tab only" switch.
- **Hold for 2×** with Space or the mouse button, with a Settings toggle.
- New name, **VidTune - Speed & Volume**, and a new ring-and-play icon.
- One fixed panel: the Basic layout, the layout picker, Smart Organize and Choose tools were removed. Audio mono and Picture-in-Picture sit side by side.

### Fixed and improved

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

### Changed requirements

- Two new permissions: `declarativeNetRequestWithHostAccess` and access to all sites.
- Firefox 140 or later.

## 0.8.63

- Reset global volume to 100% after a browser restart; retain "This tab only" preferences for restored tabs. Explicit site profiles remain saved.
- Resume suspended audio processing after seeking and playback changes, preserving the player's volume and mute.
- Prefer videos inside the viewport and follow feed player changes on scroll.
- Apply the latest slider preview and prevent a pending preview from overriding a volume preset.
- Preserve recent volume and layout changes when saving an older Settings page.
- Fix the invalid source-map-support dependency version that prevented clean installs.
- Add regression tests for Firefox and Edge, including a full Edge shutdown/relaunch.

## 0.8.62

- New Basic and Advanced layouts, adaptive height and a refreshed compact interface.
- Editable shortcuts synchronized with Settings, plus a one-click A/D/Q reset.
- New speed presets and an inline Custom value from 0.1× to 16×.
- Tab-only speed and volume survive video navigation without changing global preferences.
- Player volume and mute continue working with amplified audio.

## 0.81

- Introduced the adaptive popup and fixes for player volume and tab settings.
