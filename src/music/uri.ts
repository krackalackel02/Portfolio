/**
 * Spotify URI parsing and validation. Pure: no DOM, no network.
 * Content stores `spotify:track:<id>` and `spotify:playlist:<id>` URIs (build spec §5).
 */

export type SpotifyKind = 'track' | 'playlist';

export interface SpotifyRef {
  kind: SpotifyKind;
  /** Base62 Spotify ID, 22 characters. */
  id: string;
}

const URI_RE = /^spotify:(track|playlist):([A-Za-z0-9]{22})$/;

/** Parses a `spotify:track:` or `spotify:playlist:` URI. Returns null for anything else. */
export function parseSpotifyUri(value: string): SpotifyRef | null {
  const match = URI_RE.exec(value.trim());
  if (!match) return null;
  return { kind: match[1] as SpotifyKind, id: match[2] };
}

/** Public web link for a URI, for "Open in Spotify" and the no-JS fallback. */
export function toSpotifyOpenUrl(uri: string): string | null {
  const ref = parseSpotifyUri(uri);
  return ref ? `https://open.spotify.com/${ref.kind}/${ref.id}` : null;
}

export function isTrackUri(value: string): boolean {
  return parseSpotifyUri(value)?.kind === 'track';
}

export function isPlaylistUri(value: string): boolean {
  return parseSpotifyUri(value)?.kind === 'playlist';
}
