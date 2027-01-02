/**
 * Track selection (build spec §8). Pure: randomness comes from an injected `Rng`.
 *
 * Order of preference for a gig: its `music.tracks` (random pick) → its `music.playlist` →
 * the site's base playlist. The IFrame API can't list a playlist's tracks without the
 * authenticated Web API, so a playlist source plays from the embed's own start.
 */
import { isPlaylistUri, isTrackUri } from './uri';

export type Trigger = 'site' | 'event' | 'photo';

/** Returns a number in [0, 1), like Math.random. */
export type Rng = () => number;

/** A track as written in the gig YAML. Title and artist always come from here, never the API. */
export interface MusicTrack {
  uri: string;
  title: string;
  artist: string;
}

/** The `music` block of a gig (content/series/<slug>.yaml). */
export interface GigMusic {
  tracks?: readonly MusicTrack[];
  playlist?: string;
}

/** What the player has loaded. `gig` is null for the base playlist. */
export interface Selection {
  uri: string;
  gig: string | null;
  /** YAML track info, or null when a playlist is loaded (the UI shows a generic label). */
  track: MusicTrack | null;
}

/** What happened on the site that may change the track. */
export type MusicEvent =
  | { type: 'visit' }
  | { type: 'gig-page'; gig: string; music?: GigMusic }
  | { type: 'photo-open'; gig: string; music?: GigMusic };

/** Index in [0, length), clamped so a misbehaving RNG (1, NaN, negative) can't go out of range. */
export function pickIndex(length: number, rng: Rng): number {
  if (length <= 0) return -1;
  const r = rng();
  const safe = Number.isFinite(r) ? Math.min(Math.max(r, 0), 1 - Number.EPSILON) : 0;
  return Math.floor(safe * length);
}

/** Tracks with a valid `spotify:track:` URI; anything else in the YAML is ignored. */
export function validTracks(music?: GigMusic): MusicTrack[] {
  return (music?.tracks ?? []).filter((t) => isTrackUri(t.uri));
}

/** The base playlist selection. */
export function baseSelection(base: string): Selection {
  return { uri: base, gig: null, track: null };
}

/**
 * Picks what to play for a gig: a random valid track, else its playlist, else the base playlist.
 * `exclude` skips a URI (for "next") as long as another track is left.
 */
export function selectForGig(
  gig: string,
  music: GigMusic | undefined,
  base: string,
  rng: Rng,
  exclude?: string,
): Selection {
  const tracks = validTracks(music);
  const pool = tracks.length > 1 && exclude ? tracks.filter((t) => t.uri !== exclude) : tracks;
  if (pool.length > 0) {
    const track = pool[pickIndex(pool.length, rng)];
    return { uri: track.uri, gig, track };
  }
  if (music?.playlist && isPlaylistUri(music.playlist)) return { uri: music.playlist, gig, track: null };
  return baseSelection(base);
}

/**
 * Decides what to play after an event. Returns the new selection, or null to keep the current one.
 *
 * - visit: load the base playlist if nothing is loaded yet (any trigger), so the first click has
 *   something to start; otherwise keep (site: chosen once per visit).
 * - gig-page: with trigger 'event', switch to that gig unless a track from it is already loaded.
 * - photo-open: with trigger 'photo', same rule. A different gig switches, because the click is
 *   deliberate; the same gig keeps its track.
 */
export function decide(opts: {
  trigger: Trigger;
  event: MusicEvent;
  current: Selection | null;
  base: string;
  rng: Rng;
}): Selection | null {
  const { trigger, event, current, base, rng } = opts;
  if (event.type === 'visit') return current ? null : baseSelection(base);

  const wanted =
    (event.type === 'gig-page' && trigger === 'event') || (event.type === 'photo-open' && trigger === 'photo');
  if (!wanted) return current ? null : baseSelection(base);
  if (current && current.gig === event.gig) return null;
  return selectForGig(event.gig, event.music, base, rng);
}

/**
 * The "next" button: another random track from the same gig. Returns null when there's nothing
 * else to pick (a playlist, or a gig with one track); the UI disables Next then.
 */
export function nextSelection(current: Selection | null, music: GigMusic | undefined, rng: Rng): Selection | null {
  if (!current?.gig || !current.track) return null;
  const tracks = validTracks(music);
  if (tracks.length < 2) return null;
  return selectForGig(current.gig, music, current.uri, rng, current.uri);
}

/** True when Next can pick a different track. */
export function canSkip(current: Selection | null, music: GigMusic | undefined): boolean {
  return Boolean(current?.gig && current.track && validTracks(music).length > 1);
}
