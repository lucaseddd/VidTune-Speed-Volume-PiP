# VidTune Privacy Policy

Last updated: 4 December 2026

VidTune is a browser extension that controls video and audio playback speed, audio level, mono audio, Picture in Picture, and optional seeking.

## Information and storage

VidTune does not collect, sell, or transmit browsing history, video titles, media content, or account information to the developer. Settings are stored locally by the browser. Speed and volume are kept after a browser restart. In Per site mode, the extension saves the website hostname with its speed and volume. In Per tab mode, it saves the page URL, tab position, volume and speed locally so it can recognize a restored tab after a browser restart. Closing an individual tab deletes its saved entry; closing the browser window preserves it for restoration. Identical pages in indistinguishable positions across windows are not automatically matched.

The extension reads page and frame information when needed to find and control video players, apply saved site preferences, and route commands to the correct frame. Only URLs of tabs with Per tab values are stored locally for restoration; they are never transmitted to the developer. A small content script listens for the configured keyboard shortcuts on pages where it can run.

## Audio boost compatibility

Before processing media hosted by the site itself, VidTune may send a `HEAD` request to the media address to learn whether it redirects to another server.

When volume boost or mono audio is requested for cross-origin media, VidTune may make an unauthenticated CORS compatibility request to the media host so the browser can process that video's audio. Depending on the host, this may be a `HEAD` request or a one-byte `GET` request whose response body is cancelled. The request is sent to the host serving the media, without credentials. Audio is processed locally by the browser and is not uploaded to VidTune or its developer.

If the media host does not allow audio processing, VidTune adds an `Access-Control-Allow-Origin` response header to audio and video downloads of that one tab, then reloads the player. This relaxes the browser's cross-origin protection for media files only (not for other page requests) and ends when the tab loads another page or is closed. The reload is anonymous (no cookies for the other host); if it fails, the original player source is restored.

## Audio players the page does not display

Some sites play from a player that is never added to the page, or that is hidden inside a closed component. A small script running in the page hands such a player to the extension when it starts, using a temporary empty element, so speed and volume can be applied to it. On Netflix the same script performs the keyboard skip through Netflix's player. It reads no page content.

## Permissions

- `activeTab` and `scripting` let VidTune find and control videos on the active page, including pages already open when the extension is used.
- `storage` saves user preferences locally.
- `webNavigation` lets VidTune identify accessible frames on demand when a control is used.
- `declarativeNetRequestWithHostAccess` and access to all sites let VidTune add the media header described under Audio boost compatibility.
- Page access is required for video detection, configured shortcuts, site-specific settings, and players inside frames.

## Changes and contact

This policy may be updated when VidTune's behavior changes. The current version is published in the [VidTune GitHub repository](https://github.com/lucaseddd/VidTune-Speed-Volume-PiP/blob/main/PRIVACY.md). Contact the developer through the repository's Issues page with privacy questions.

