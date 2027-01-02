/**
 * Typed wrapper around the Spotify IFrame API (https://developer.spotify.com/documentation/embeds).
 *
 * `loadIframeApi` injects the script once, only when called (the player calls it after the first
 * user interaction), and resolves with the API object passed to `window.onSpotifyIframeApiReady`.
 * `createPlayerController` wraps the embed controller in a smaller interface, so the rest of the
 * player (and its tests, through ./testing.ts) never depends on Spotify's shapes.
 */

import { toSpotifyOpenUrl } from './uri';

export const IFRAME_API_SRC = 'https://open.spotify.com/embed/iframe-api/v1';

/** `playback_update` payload from the embed. Times are milliseconds. */
export interface SpotifyPlaybackData {
  isPaused: boolean;
  isBuffering: boolean;
  duration: number;
  position: number;
}

/** The embed controller Spotify hands to `createController`'s callback. */
export interface SpotifyEmbedController {
  /** `theme: 'dark'` switches the embed to its dark theme for the loaded item. */
  loadUri(uri: string, preferVideo?: boolean, startAt?: number, theme?: 'dark'): void;
  play(): void;
  pause(): void;
  resume(): void;
  togglePlay(): void;
  seek(seconds: number): void;
  destroy(): void;
  addListener(event: 'ready', cb: () => void): void;
  addListener(event: 'playback_update', cb: (e: { data: SpotifyPlaybackData }) => void): void;
  removeListener?(event: string, cb: (...args: never[]) => void): void;
}

export interface SpotifyCreateOptions {
  uri: string;
  /** A full open.spotify.com URL; takes precedence over `uri`. Used to carry `?theme=0` (dark). */
  url?: string;
  width?: number | string;
  height?: number | string;
}

/** The object passed to `window.onSpotifyIframeApiReady`. */
export interface SpotifyIframeApi {
  createController(
    element: HTMLElement,
    options: SpotifyCreateOptions,
    callback: (controller: SpotifyEmbedController) => void,
  ): void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyIframeApi) => void;
  }
}

/** Normalised playback state. Times are seconds. */
export interface PlaybackState {
  paused: boolean;
  buffering: boolean;
  position: number;
  duration: number;
}

/** What the player uses. Both collapsed and expanded controls call these same methods. */
export interface PlayerController {
  load(uri: string, startAtSeconds?: number): void;
  play(): void;
  pause(): void;
  /** Subscribes to playback updates; returns an unsubscribe function. */
  onUpdate(cb: (state: PlaybackState) => void): () => void;
  destroy(): void;
}

export interface LoadApiOptions {
  win?: Window;
  doc?: Document;
  src?: string;
  /** Rejects if the API isn't ready in time (blocked by an extension, offline). Default 10s. */
  timeoutMs?: number;
}

const pending = new WeakMap<Window, Promise<SpotifyIframeApi>>();

/** Loads the IFrame API once per window. Rejects on script error or timeout, and can be retried. */
export function loadIframeApi(options: LoadApiOptions = {}): Promise<SpotifyIframeApi> {
  const win = options.win ?? window;
  const doc = options.doc ?? win.document;
  const existing = pending.get(win);
  if (existing) return existing;

  const promise = new Promise<SpotifyIframeApi>((resolve, reject) => {
    const previous = win.onSpotifyIframeApiReady;
    const timer = win.setTimeout(() => fail(new Error('Spotify IFrame API timed out')), options.timeoutMs ?? 10_000);
    const script = doc.createElement('script');

    function fail(error: Error) {
      win.clearTimeout(timer);
      pending.delete(win);
      script.remove();
      reject(error);
    }

    win.onSpotifyIframeApiReady = (api) => {
      win.clearTimeout(timer);
      previous?.(api);
      resolve(api);
    };
    script.src = options.src ?? IFRAME_API_SRC;
    script.async = true;
    script.addEventListener('error', () => fail(new Error('Spotify IFrame API failed to load')));
    doc.head.append(script);
  });
  pending.set(win, promise);
  return promise;
}

export function toPlaybackState(data: SpotifyPlaybackData): PlaybackState {
  return {
    paused: data.isPaused,
    buffering: data.isBuffering,
    position: data.position / 1000,
    duration: data.duration / 1000,
  };
}

/**
 * Whether the embed should use Spotify's dark theme, read each time it's created or loads a track.
 * The IFrame API can't switch theme on a loaded item, so a theme change applies from the next track.
 */
export type DarkQuery = () => boolean;

/** The first item's URL with Spotify's dark embed theme (`?theme=0`), or null for a bad URI. */
export function darkEmbedUrl(uri: string): string | null {
  const url = toSpotifyOpenUrl(uri);
  return url ? `${url}?theme=0` : null;
}

/** Wraps a Spotify embed controller. */
export function wrapController(embed: SpotifyEmbedController, isDark: DarkQuery = () => false): PlayerController {
  const listeners = new Set<(state: PlaybackState) => void>();
  embed.addListener('playback_update', (e) => {
    const state = toPlaybackState(e.data);
    for (const cb of listeners) cb(state);
  });
  return {
    load: (uri, startAt) =>
      isDark() ? embed.loadUri(uri, false, startAt, 'dark') : embed.loadUri(uri, false, startAt),
    play: () => embed.play(),
    pause: () => embed.pause(),
    onUpdate(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    destroy() {
      listeners.clear();
      embed.destroy();
    },
  };
}

/**
 * Creates the embed in `element` (Spotify replaces it with an iframe) and resolves once it's ready.
 */
export function createPlayerController(
  api: SpotifyIframeApi,
  element: HTMLElement,
  uri: string,
  isDark: DarkQuery = () => false,
): Promise<PlayerController> {
  const url = isDark() ? darkEmbedUrl(uri) : null;
  return new Promise((resolve) => {
    api.createController(element, { uri, ...(url ? { url } : {}), width: '100%', height: 80 }, (embed) => {
      embed.addListener('ready', () => resolve(wrapController(embed, isDark)));
    });
  });
}
