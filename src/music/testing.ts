/**
 * A fake Spotify IFrame API for unit, component and e2e tests. No network: it records calls and
 * lets a test push playback updates. Not imported by site code, so it never ships.
 */
import type { StorageLike } from './state';
import type { SpotifyEmbedController, SpotifyIframeApi, SpotifyPlaybackData } from './spotify';

export type FakeCall = { method: string; args: unknown[] };

export interface FakeEmbed extends SpotifyEmbedController {
  calls: FakeCall[];
  element: HTMLElement;
  /** Sends a `playback_update` to listeners. */
  emit(data: Partial<SpotifyPlaybackData>): void;
  /** When true, `play()` emits a playing update; when false it's silently refused. */
  allowPlay: boolean;
}

export interface FakeApi extends SpotifyIframeApi {
  embeds: FakeEmbed[];
}

/**
 * Builds a fake API. `createController` replaces the element with an `<iframe>`, as Spotify does,
 * and fires `ready` on the next microtask.
 */
export function createFakeApi(options: { allowPlay?: boolean } = {}): FakeApi {
  const embeds: FakeEmbed[] = [];
  return {
    embeds,
    createController(element, opts, callback) {
      const ready: Array<() => void> = [];
      const updates: Array<(e: { data: SpotifyPlaybackData }) => void> = [];
      const iframe = element.ownerDocument.createElement('iframe');
      iframe.src = `about:blank#${opts.uri}`;
      element.replaceWith(iframe);
      let data: SpotifyPlaybackData = { isPaused: true, isBuffering: false, duration: 0, position: 0 };
      const record = (method: string, ...args: unknown[]) => embed.calls.push({ method, args });
      const embed: FakeEmbed = {
        calls: [],
        element: iframe,
        allowPlay: options.allowPlay ?? true,
        emit(next) {
          data = { ...data, ...next };
          for (const cb of updates) cb({ data });
        },
        loadUri: (...args) => record('loadUri', ...args),
        play() {
          record('play');
          if (embed.allowPlay) embed.emit({ isPaused: false });
        },
        pause() {
          record('pause');
          embed.emit({ isPaused: true });
        },
        resume() {
          record('resume');
          if (embed.allowPlay) embed.emit({ isPaused: false });
        },
        togglePlay() {
          record('togglePlay');
          if (data.isPaused && embed.allowPlay) embed.emit({ isPaused: false });
          else embed.emit({ isPaused: true });
        },
        seek: (...args) => record('seek', ...args),
        destroy: () => record('destroy'),
        addListener(event: string, cb: (...args: never[]) => void) {
          if (event === 'ready') ready.push(cb as () => void);
          if (event === 'playback_update') updates.push(cb as (e: { data: SpotifyPlaybackData }) => void);
        },
      } as FakeEmbed;
      embeds.push(embed);
      callback(embed);
      queueMicrotask(() => ready.forEach((cb) => cb()));
    },
  };
}

/** In-memory Web Storage stand-in. */
export function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
  };
}
