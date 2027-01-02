/**
 * Spotify URI parsing and validation. Pure: no DOM, no network.
 *
 * Accepts `spotify:track:<id>` / `spotify:playlist:<id>` URIs and open.spotify.com URLs
 * (with or without an `intl-xx/` or `embed/` segment and query string).
 */

export type SpotifyKind = 'track' | 'playlist';

export interface SpotifyRef {
  kind: SpotifyKind;
  /** Base62 Spotify ID, 22 characters. */
  id: string;
}

const ID_RE = /^[A-Za-z0-9]{22}$/;
const URI_RE = /^spotify:(track|playlist):([A-Za-z0-9]{22})$/;
const OPEN_HOST = 'open.spotify.com';

/** Parses a `spotify:track:` or `spotify:playlist:` URI. Returns null for anything else. */
export function parseSpotifyUri(value: string): SpotifyRef | null {
  const match = URI_RE.exec(value.trim());
  if (!match) return null;
  return { kind: match[1] as SpotifyKind, id: match[2] };
}

/** Parses an open.spotify.com track or playlist URL. Returns null for anything else. */
export function parseSpotifyUrl(value: string): SpotifyRef | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== OPEN_HOST) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // Drop an optional locale prefix (intl-de) and embed segment.
  while (parts.length > 2 && (/^intl-[a-z-]+$/i.test(parts[0]) || parts[0] === 'embed')) parts.shift();
  if (parts.length !== 2) return null;
  const [kind, id] = parts;
  if ((kind !== 'track' && kind !== 'playlist') || !ID_RE.test(id)) return null;
  return { kind, id };
}

/** Parses either a Spotify URI or an open.spotify.com URL. */
export function parseSpotify(value: string): SpotifyRef | null {
  return parseSpotifyUri(value) ?? parseSpotifyUrl(value);
}

/** Canonical `spotify:<kind>:<id>` form. */
export function formatSpotifyUri(ref: SpotifyRef): string {
  return `spotify:${ref.kind}:${ref.id}`;
}

/** Converts a URI or open.spotify.com URL to a canonical URI, or null if it isn't one. */
export function toSpotifyUri(value: string): string | null {
  const ref = parseSpotify(value);
  return ref ? formatSpotifyUri(ref) : null;
}

/** Public web link for a URI or URL, for "Open in Spotify" and the no-JS fallback. */
export function toSpotifyOpenUrl(value: string): string | null {
  const ref = parseSpotify(value);
  return ref ? `https://${OPEN_HOST}/${ref.kind}/${ref.id}` : null;
}

export function isTrackUri(value: string): boolean {
  return parseSpotifyUri(value)?.kind === 'track';
}

export function isPlaylistUri(value: string): boolean {
  return parseSpotifyUri(value)?.kind === 'playlist';
}
