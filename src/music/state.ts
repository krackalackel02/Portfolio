/**
 * Player state persisted across pages (build spec §8: sessionStorage, inside try/catch,
 * invalid values fall back to `defaultState`). Storage is injected so tests never touch a browser.
 */
import { parseSpotifyUri } from './uri';
import { parseTrack, type Selection } from './select';

export const STORAGE_KEY = 'portfolio:music';
/**
 * v2 dropped v1's unused `wasPlaying` and keyed selections by artist instead of gig. v1 data still
 * loads: its view and pause state are kept, and its gig-keyed selection falls back to none.
 */
export const STATE_VERSION = 2;
const READABLE_VERSIONS: readonly unknown[] = [1, STATE_VERSION];

export type ViewState = 'collapsed' | 'expanded';

export interface PlayerState {
  view: ViewState;
  /**
   * The user pressed Pause. The IFrame API has no mute or volume control, so this is the spec's
   * "mute state": while true, nothing autostarts on later pages.
   */
  pausedByUser: boolean;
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

export function defaultPlayerState(view: ViewState): PlayerState {
  return { view, pausedByUser: false, selection: null, position: null };
}

/**
 * Returns `window.sessionStorage` (per spec), or null when the browser blocks storage
 * (private mode, disabled cookies), which throws on access.
 */
export function getStorage(win: Pick<Window, 'sessionStorage'>): StorageLike | null {
  try {
    return win.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSelection(value: unknown): Selection | null {
  if (!isRecord(value)) return null;
  const { uri, artist, track } = value;
  if (typeof uri !== 'string' || !parseSpotifyUri(uri)) return null;
  if (artist !== null && typeof artist !== 'string') return null;
  const parsedTrack = track === null ? null : parseTrack(track);
  if (track !== null && (!parsedTrack || parsedTrack.uri !== uri)) return null;
  return { uri, artist, track: parsedTrack };
}

/**
 * Validates a stored JSON string. Each field falls back on its own, so one bad value doesn't
 * reset the rest; an unknown version or unparseable JSON resets everything.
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
  if (!isRecord(data) || !READABLE_VERSIONS.includes(data.v)) return fallback;
  const position = data.position;
  return {
    view: data.view === 'collapsed' || data.view === 'expanded' ? data.view : view,
    pausedByUser: typeof data.pausedByUser === 'boolean' ? data.pausedByUser : false,
    selection: parseSelection(data.selection),
    position: typeof position === 'number' && Number.isFinite(position) && position >= 0 ? position : null,
  };
}

export function serializeState(state: PlayerState): string {
  const { view, pausedByUser, selection, position } = state;
  return JSON.stringify({ v: STATE_VERSION, view, pausedByUser, selection, position });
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
