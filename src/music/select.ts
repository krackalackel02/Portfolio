/**
 * Track selection (build spec §8). Pure: randomness comes from an injected `Rng`.
 *
 * Song lists are per artist (`content/artists/<slug>.yaml` → `music`). For an artist: a random
 * track from its `tracks` → its `playlist` → the site's base music. The base music
 * (`features.music.base`) has the same shape: a random track from its `tracks`, else its playlist.
 * The IFrame API can't list a playlist's tracks without the signed-in Web API, so a playlist
 * plays from the embed's own start.
 */
import { isPlaylistUri, isTrackUri } from './uri';

export type Trigger = 'site' | 'event' | 'photo';

/** Returns a number in [0, 1), like Math.random. */
export type Rng = () => number;

/**
 * A track as written in the YAML or config. Title and artist always come from here, never the
 * API. Both are optional, matching `trackSchema` in src/lib/content-schema.ts.
 */
export interface MusicTrack {
  uri: string;
  title?: string;
  artist?: string;
}

/** A song list: an artist's `music` block, or the site's base music. */
export interface MusicSource {
  tracks?: readonly MusicTrack[];
  playlist?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const optionalString = (value: unknown) => value === undefined || typeof value === 'string';

/**
 * Validates one track from untrusted input (page JSON, storage): a track URI, plus an optional
 * string title and artist. Missing fields stay missing, so valid content passes through unchanged.
 */
export function parseTrack(value: unknown): MusicTrack | null {
  if (!isRecord(value)) return null;
  const { uri, title, artist } = value;
  if (typeof uri !== 'string' || !isTrackUri(uri) || !optionalString(title) || !optionalString(artist)) return null;
  return {
    uri,
    ...(title !== undefined ? { title: title as string } : {}),
    ...(artist !== undefined ? { artist: artist as string } : {}),
  };
}

/**
 * Validates a song list from untrusted input. Keeps only valid tracks and a string playlist;
 * anything else becomes undefined, so selection falls back to the base music.
 */
export function parseMusic(value: unknown): MusicSource | undefined {
  if (!isRecord(value)) return undefined;
  const tracks = Array.isArray(value.tracks)
    ? value.tracks.map(parseTrack).filter((t): t is MusicTrack => t !== null)
    : [];
  const playlist = typeof value.playlist === 'string' ? value.playlist : undefined;
  return { tracks, ...(playlist ? { playlist } : {}) };
}

/** What the player has loaded. `artist` is null for the base music. */
export interface Selection {
  uri: string;
  artist: string | null;
  /** YAML track info, or null when a playlist is loaded (the UI shows a generic label). */
  track: MusicTrack | null;
}

/** What happened on the site that may change the track. */
export type MusicEvent =
  | { type: 'visit' }
  /** A page with an artist's music opened (a gig or artist page). */
  | { type: 'page'; artist: string; title?: string; music?: MusicSource }
  /** The maximised view opened a photo by this artist. */
  | { type: 'photo-open'; artist: string; title?: string; music?: MusicSource };

/** Index in [0, length), clamped so a misbehaving RNG (1, NaN, negative) can't go out of range. */
export function pickIndex(length: number, rng: Rng): number {
  if (length <= 0) return -1;
  const r = rng();
  const safe = Number.isFinite(r) ? Math.min(Math.max(r, 0), 1 - Number.EPSILON) : 0;
  return Math.floor(safe * length);
}

/** Tracks with a valid `spotify:track:` URI; anything else is ignored. */
export function validTracks(music?: MusicSource): MusicTrack[] {
  return (music?.tracks ?? []).filter((t) => isTrackUri(t.uri));
}

/** A random track from a list, else its playlist, else null. */
function pick(music: MusicSource | undefined, artist: string | null, rng: Rng): Selection | null {
  const tracks = validTracks(music);
  if (tracks.length > 0) {
    const track = tracks[pickIndex(tracks.length, rng)];
    return { uri: track.uri, artist, track };
  }
  if (music?.playlist && isPlaylistUri(music.playlist)) return { uri: music.playlist, artist, track: null };
  return null;
}

/**
 * The base music: a random track, else the playlist. If the config has neither (a broken
 * config), it returns a selection with an empty URI, which the player treats as nothing to play.
 */
export function baseSelection(base: MusicSource, rng: Rng): Selection {
  return pick(base, null, rng) ?? { uri: '', artist: null, track: null };
}

/** Picks what to play for an artist: a random valid track, else its playlist, else the base music. */
export function selectForArtist(
  artist: string,
  music: MusicSource | undefined,
  base: MusicSource,
  rng: Rng,
): Selection {
  return pick(music, artist, rng) ?? baseSelection(base, rng);
}

/**
 * Decides what to play after an event. Returns the new selection, or null to keep the current one.
 *
 * - visit: load the base music if nothing is loaded yet (any trigger), so the first click has
 *   something to start; otherwise keep (site: chosen once per visit).
 * - page: with trigger 'event', switch to that artist unless a track by them is already loaded.
 * - photo-open: with trigger 'photo', same rule. A different artist switches, because the click
 *   is deliberate; the same artist keeps its track.
 */
export function decide(opts: {
  trigger: Trigger;
  event: MusicEvent;
  current: Selection | null;
  base: MusicSource;
  rng: Rng;
}): Selection | null {
  const { trigger, event, current, base, rng } = opts;
  if (event.type === 'visit') return current ? null : baseSelection(base, rng);

  const wanted = (event.type === 'page' && trigger === 'event') || (event.type === 'photo-open' && trigger === 'photo');
  if (!wanted) return current ? null : baseSelection(base, rng);
  if (current && current.artist === event.artist) return null;
  return selectForArtist(event.artist, event.music, base, rng);
}
