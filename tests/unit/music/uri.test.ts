import { describe, expect, it } from 'vitest';
import { isPlaylistUri, isTrackUri, parseSpotifyUri, toSpotifyOpenUrl } from '../../../src/music/uri';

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

describe('helpers', () => {
  it('toSpotifyOpenUrl builds the public link', () => {
    expect(toSpotifyOpenUrl(`spotify:playlist:${PL}`)).toBe(`https://open.spotify.com/playlist/${PL}`);
    expect(toSpotifyOpenUrl(`spotify:track:${ID}`)).toBe(`https://open.spotify.com/track/${ID}`);
    expect(toSpotifyOpenUrl('spotify:track:bad')).toBeNull();
  });

  it('isTrackUri and isPlaylistUri check the kind', () => {
    expect(isTrackUri(`spotify:track:${ID}`)).toBe(true);
    expect(isTrackUri(`spotify:playlist:${PL}`)).toBe(false);
    expect(isPlaylistUri(`spotify:playlist:${PL}`)).toBe(true);
    expect(isPlaylistUri(`https://open.spotify.com/playlist/${PL}`)).toBe(false);
  });
});
