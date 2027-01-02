/**
 * Player state persisted across pages (build spec §8: sessionStorage, inside try/catch,
 * invalid values fall back to `defaultState`). Storage is injected so tests never touch a browser.
 */
import { isTrackUri, parseSpotifyUri } from './uri';
import type { MusicTrack, Selection } from './select';

export const STORAGE_KEY = 'portfolio:music';
export const STATE_VERSION = 1;

export type ViewState = 'collapsed' | 'expanded';

export interface PlayerState {
  view: ViewState;
  /**
   * The user pressed Pause. The IFrame API has no mute or volume control, so this is the spec's
   * "mute state": while true, nothing autostarts on later pages.
   */
  pausedByUser: boolean;
  /** Music was playing when the state was saved, so the next page's first click resumes it. */
  wasPlaying: boolean;
  selection: Selection | null;
  /** Last known position in seconds, if the embed reported one. */
  position: number | null;
}

/** The subset of the Web Storage API the player uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageKind = 'session' | 'local';

export function defaultPlayerState(view: ViewState): PlayerState {
  return { view, pausedByUser: false, wasPlaying: false, selection: null, position: null };
}

/**
 * Returns `window.sessionStorage` (default, per spec) or `localStorage`, or null when the browser
 * blocks storage (private mode, disabled cookies), which throws on access.
 */
export function getStorage(win: Pick<Window, 'sessionStorage' | 'localStorage'>, kind: StorageKind = 'session') {
  try {
    const storage: StorageLike = kind === 'local' ? win.localStorage : win.sessionStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTrack(value: unknown): MusicTrack | null {
  if (!isRecord(value)) return null;
  const { uri, title, artist } = value;
  if (typeof uri !== 'string' || !isTrackUri(uri) || typeof title !== 'string' || typeof artist !== 'string') {
    return null;
  }
  return { uri, title, artist };
}

function parseSelection(value: unknown): Selection | null {
  if (!isRecord(value)) return null;
  const { uri, gig, track } = value;
  if (typeof uri !== 'string' || !parseSpotifyUri(uri)) return null;
  if (gig !== null && typeof gig !== 'string') return null;
  const parsedTrack = track === null ? null : parseTrack(track);
  if (track !== null && (!parsedTrack || parsedTrack.uri !== uri)) return null;
  return { uri, gig, track: parsedTrack };
}

/**
 * Validates a stored JSON string. Each field falls back on its own, so one bad value doesn't
 * reset the rest; a wrong version or unparseable JSON resets everything.
 */
export function parseState(raw: string | null, view: ViewState): PlayerState {
  const fallback = defaultPlayerState(view);
  if (!raw) return fallback;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (!isRecord(data) || data.v !== STATE_VERSION) return fallback;
  const position = data.position;
  return {
    view: data.view === 'collapsed' || data.view === 'expanded' ? data.view : view,
    pausedByUser: typeof data.pausedByUser === 'boolean' ? data.pausedByUser : false,
    wasPlaying: typeof data.wasPlaying === 'boolean' ? data.wasPlaying : false,
    selection: parseSelection(data.selection),
    position: typeof position === 'number' && Number.isFinite(position) && position >= 0 ? position : null,
  };
}

export function serializeState(state: PlayerState): string {
  return JSON.stringify({ v: STATE_VERSION, ...state });
}

/** Reads state; any storage error gives the defaults. */
export function loadState(storage: StorageLike | null, view: ViewState): PlayerState {
  if (!storage) return defaultPlayerState(view);
  try {
    return parseState(storage.getItem(STORAGE_KEY), view);
  } catch {
    return defaultPlayerState(view);
  }
}

/** Writes state. Returns false (never throws) if storage is missing, full or blocked. */
export function saveState(storage: StorageLike | null, state: PlayerState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeState(state));
    return true;
  } catch {
    return false;
  }
}

/** In-memory storage for tests and for browsers that block Web Storage. */
export function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
  };
}
