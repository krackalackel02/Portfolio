import { describe, expect, it } from 'vitest';
import {
  formatSpotifyUri,
  isPlaylistUri,
  isTrackUri,
  parseSpotify,
  parseSpotifyUri,
  parseSpotifyUrl,
  toSpotifyOpenUrl,
  toSpotifyUri,
} from '../../../src/music/uri';

const ID = '4uLU6hMCjMI75M1A2tKUQC';
const PL = '37i9dQZF1DWWQRwui0ExPn';

describe('parseSpotifyUri', () => {
  it('parses track and playlist URIs', () => {
    expect(parseSpotifyUri(`spotify:track:${ID}`)).toEqual({ kind: 'track', id: ID });
    expect(parseSpotifyUri(` spotify:playlist:${PL} `)).toEqual({ kind: 'playlist', id: PL });
  });

  it.each([
    '',
    'spotify:album:' + ID,
    'spotify:track:',
    'spotify:track:short',
    `spotify:track:${ID}x`,
    `spotify:track:${ID.slice(0, 21)}-`,
    'spotify:playlist:<lofi-id>',
    `https://open.spotify.com/track/${ID}`,
  ])('rejects %j', (value) => {
    expect(parseSpotifyUri(value)).toBeNull();
  });
});

describe('parseSpotifyUrl', () => {
  it.each([
    [`https://open.spotify.com/track/${ID}`, 'track', ID],
    [`https://open.spotify.com/track/${ID}?si=abc123`, 'track', ID],
    [`https://open.spotify.com/playlist/${PL}/`, 'playlist', PL],
    [`https://open.spotify.com/intl-de/track/${ID}`, 'track', ID],
    [`https://open.spotify.com/embed/playlist/${PL}?utm_source=oembed`, 'playlist', PL],
  ])('parses %s', (url, kind, id) => {
    expect(parseSpotifyUrl(url)).toEqual({ kind, id });
  });

  it.each([
    'not a url',
    `http://open.spotify.com/track/${ID}`,
    `https://evil.example/track/${ID}`,
    `https://open.spotify.com.evil.example/track/${ID}`,
    `https://open.spotify.com/album/${ID}`,
    `https://open.spotify.com/track/${ID}/extra`,
    'https://open.spotify.com/track/short',
  ])('rejects %s', (url) => {
    expect(parseSpotifyUrl(url)).toBeNull();
  });
});

describe('conversions', () => {
  it('parseSpotify accepts either form', () => {
    expect(parseSpotify(`spotify:track:${ID}`)).toEqual(parseSpotify(`https://open.spotify.com/track/${ID}`));
  });

  it('toSpotifyUri canonicalises URLs and URIs', () => {
    expect(toSpotifyUri(`https://open.spotify.com/playlist/${PL}?si=x`)).toBe(`spotify:playlist:${PL}`);
    expect(toSpotifyUri(`spotify:track:${ID}`)).toBe(`spotify:track:${ID}`);
    expect(toSpotifyUri('nope')).toBeNull();
    expect(formatSpotifyUri({ kind: 'track', id: ID })).toBe(`spotify:track:${ID}`);
  });

  it('toSpotifyOpenUrl builds the public link', () => {
    expect(toSpotifyOpenUrl(`spotify:playlist:${PL}`)).toBe(`https://open.spotify.com/playlist/${PL}`);
    expect(toSpotifyOpenUrl('spotify:track:bad')).toBeNull();
  });

  it('isTrackUri and isPlaylistUri check the kind', () => {
    expect(isTrackUri(`spotify:track:${ID}`)).toBe(true);
    expect(isTrackUri(`spotify:playlist:${PL}`)).toBe(false);
    expect(isPlaylistUri(`spotify:playlist:${PL}`)).toBe(true);
    expect(isPlaylistUri(`https://open.spotify.com/playlist/${PL}`)).toBe(false);
  });
});
