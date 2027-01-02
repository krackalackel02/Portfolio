import type { Page, Request } from '@playwright/test';
import { IFRAME_API_SRC } from '../../../src/music/spotify';

/** Spotify's hosts: the IFrame API and embeds (open.spotify.com) and their assets (*.scdn.co). */
export const SPOTIFY_HOST_RE = /^https?:\/\/([a-z0-9-]+\.)*(spotify\.com|scdn\.co)(:\d+)?\//i;

/**
 * Stands in for the embed, so tests and screenshots never load Spotify. A plain box in the block colours,
 * labelled as a placeholder, with a lang and title so axe has nothing to flag inside it.
 */
export const PLACEHOLDER_SRCDOC =
  '<!doctype html><html lang="en"><head><title>Spotify embed placeholder</title>' +
  '<meta name="color-scheme" content="light dark"><style>' +
  'body{margin:0;height:80px;display:flex;align-items:center;justify-content:center;' +
  'background:#f2f1ee;color:#111;font:12px ui-monospace,monospace}' +
  '@media (prefers-color-scheme:dark){body{background:#1c1c1c;color:#ececec}}' +
  '</style></head><body>Spotify embed (placeholder)</body></html>';

/**
 * A fake IFrame API script. Like Spotify's, it calls `window.onSpotifyIframeApiReady(api)`, and
 * `createController` replaces the element with an iframe and fires `ready`. play() and pause() emit
 * `playback_update`, and every call is logged on `window.__spotifyCalls`.
 */
function fakeApiScript(): string {
  // Plain JavaScript in a string, so the test transpiler can't add helpers the page doesn't have.
  return `(() => {
  const placeholder = ${JSON.stringify(PLACEHOLDER_SRCDOC)};
  window.__spotifyCalls = window.__spotifyCalls || [];
  const log = (method) => window.__spotifyCalls.push(method);
  // Like Safari after an iframe reload: once a page swap has happened, play() is refused until the
  // visitor clicks or presses a key again. (Browsers with moveBefore() never reload the embed.)
  let swappedAt = 0;
  let gestureAt = 0;
  document.addEventListener('astro:after-swap', () => { swappedAt = performance.now(); });
  for (const type of ['pointerdown', 'keydown']) {
    document.addEventListener(type, () => { gestureAt = performance.now(); }, true);
  }
  const mayPlay = () => !swappedAt || gestureAt > swappedAt;
  const api = {
    createController(element, options, callback) {
      window.__spotifyOptions = options;
      const iframe = document.createElement('iframe');
      iframe.srcdoc = placeholder;
      element.replaceWith(iframe);
      const listeners = { ready: [], playback_update: [] };
      let data = { isPaused: true, isBuffering: false, duration: 180000, position: 0 };
      const emit = (isPaused) => {
        data = { ...data, isPaused };
        for (const cb of listeners.playback_update) cb({ data: { ...data } });
      };
      callback({
        loadUri(uri, preferVideo, startAt) { log('loadUri'); data = { ...data, position: (startAt || 0) * 1000 }; },
        play() { log('play'); if (mayPlay()) emit(false); else log('refused'); },
        pause() { log('pause'); emit(true); },
        resume() { log('resume'); if (mayPlay()) emit(false); },
        togglePlay() { emit(!data.isPaused); },
        seek() {},
        destroy() { log('destroy'); iframe.remove(); },
        addListener(event, cb) { (listeners[event] = listeners[event] || []).push(cb); },
      });
      setTimeout(() => listeners.ready.forEach((cb) => cb()), 0);
    },
  };
  if (window.onSpotifyIframeApiReady) window.onSpotifyIframeApiReady(api);
})();`;
}

/**
 * Routes every Spotify request: the IFrame API gets the fake script, anything else is aborted, so no
 * test reaches the real network. Returns the list of Spotify requests the page made.
 */
export async function stubSpotify(page: Page): Promise<Request[]> {
  const requests: Request[] = [];
  const script = fakeApiScript();
  await page.route(SPOTIFY_HOST_RE, (route) => {
    requests.push(route.request());
    if (route.request().url().startsWith(IFRAME_API_SRC)) {
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: script });
    }
    return route.abort();
  });
  return requests;
}

/** The embed calls the fake API has seen on this page. */
export const spotifyCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spotifyCalls?: string[] }).__spotifyCalls ?? []);

/** The options the page passed to the last `createController` (uri, and theme when dark). */
export const spotifyOptions = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spotifyOptions?: { uri: string; theme?: string } }).__spotifyOptions);
