/**
 * Rotation through a song list (an artist's tracks, or the base lofi tracks): the player starts
 * on a random track, then plays the rest in a shuffled order as each one finishes, wrapping
 * around. Next follows the same order.
 * Pure: randomness is injected, and track ends are read from playback updates.
 */
import { pickIndex, validTracks, type MusicSource, type Rng, type Selection } from './select';
import type { PlaybackState } from './spotify';

/** A shuffled play order of unique track URIs, starting with `first` when it's in the list. */
export function shuffleOrder(uris: readonly string[], rng: Rng, first?: string): string[] {
  const unique = [...new Set(uris)];
  for (let i = unique.length - 1; i > 0; i--) {
    const j = pickIndex(i + 1, rng);
    [unique[i], unique[j]] = [unique[j], unique[i]];
  }
  if (first && unique.includes(first)) return [first, ...unique.filter((u) => u !== first)];
  return unique;
}

/**
 * The URI after `current` in `order`, wrapping around. Null when there's nothing else to play
 * (fewer than two tracks), so a single-track list just stops. An unknown `current` starts the order.
 */
export function nextInRotation(order: readonly string[], current: string | null): string | null {
  if (order.length < 2) return null;
  const i = current ? order.indexOf(current) : -1;
  return order[(i + 1) % order.length];
}

/** The selection after the current track in the rotation, with its YAML info. */
export function trackAfter(
  current: Selection | null,
  music: MusicSource | undefined,
  order: readonly string[],
): Selection | null {
  if (!current?.track) return null;
  const uri = nextInRotation(order, current.uri);
  const track = validTracks(music).find((t) => t.uri === uri);
  return track ? { uri: track.uri, artist: current.artist, track } : null;
}

/** Signed-out visitors hear a 30-second preview; the embed stops there whatever it reports as duration. */
export const PREVIEW_SECONDS = 30;

type Playback = Pick<PlaybackState, 'paused' | 'position' | 'duration'>;

/**
 * True when the update `next` means the track finished on its own: it was playing and is now
 * paused at (or within `tolerance` seconds of) its end, or at the 30-second preview limit, or it
 * reset to 0 right after being at its end. A pause mid-track isn't an end. The player also
 * ignores pauses the user asked for, so a user pause in the last second isn't one either.
 */
export function isTrackEnd(prev: Playback | null, next: Playback, tolerance = 1): boolean {
  if (!prev || prev.paused || !next.paused) return false;
  const atEnd = (s: Playback) => s.duration > 0 && s.position >= s.duration - tolerance;
  const atPreviewLimit = Math.abs(next.position - PREVIEW_SECONDS) <= tolerance && next.duration > PREVIEW_SECONDS;
  const resetAfterEnd = next.position === 0 && atEnd(prev);
  return atEnd(next) || atPreviewLimit || resetAfterEnd;
}
