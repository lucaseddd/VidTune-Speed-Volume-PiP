// Runs in the page's own world, for the few things the extension's isolated script cannot do.
(() => {
  const proto = globalThis.HTMLMediaElement?.prototype;
  if (!proto) return;
  // Keep the originals: pages may replace these later.
  const play = proto.play;
  const append = Element.prototype.append;
  const remove = Element.prototype.remove;
  const createElement = Document.prototype.createElement;
  const dispatch = EventTarget.prototype.dispatchEvent;
  const rootOf = Node.prototype.getRootNode;
  const Signal = globalThis.CustomEvent;

  // Some sites play from an element the extension cannot find: one never added to the page
  // (podcast players) or one inside a closed shadow root. Hand it over without moving it: a
  // temporary marker is announced in the page, then placed inside the element for an instant.
  function report(media) {
    const page = document.documentElement;
    if (!page) return;
    const marker = createElement.call(document, 'vidtune-marker');
    append.call(page, marker);
    dispatch.call(marker, new Signal('vidtune-marker', { bubbles: true }));
    append.call(media, marker);
    dispatch.call(marker, new Signal('vidtune-media'));
    remove.call(marker);
  }

  proto.play = function (...args) {
    try {
      if (!this.isConnected || rootOf.call(this) !== document) report(this);
    } catch { /* Never get in the way of the page's own playback. */ }
    return play.apply(this, args);
  };

  // Netflix stops with an error when currentTime is written directly; seek through its player.
  if (/(^|\.)netflix\.com$/.test(globalThis.location?.hostname ?? '')) {
    globalThis.addEventListener('vidtune-seek', (event) => {
      const seconds = Number(event.detail);
      if (!Number.isFinite(seconds)) return;
      try {
        const videos = globalThis.netflix.appContext.state.playerApp.getAPI().videoPlayer;
        const ids = videos.getAllPlayerSessionIds();
        const watching = ids.filter((id) => String(id).startsWith('watch'));
        const player = videos.getVideoPlayerBySessionId((watching.length ? watching : ids)[0]);
        player.seek(Math.max(0, player.getCurrentTime() + seconds * 1000));
      } catch { /* Netflix changed its player interface. */ }
    });
  }
})();
