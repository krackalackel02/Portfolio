import { describe, expect, it } from 'vitest';
import {
  baseSelection,
  decide,
  parseMusic,
  parseTrack,
  pickIndex,
  selectForArtist,
  validTracks,
  type MusicSource,
  type Selection,
} from '../../../src/music/select';

const BASE_PL = 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn';
const ARTIST_PL = 'spotify:playlist:0000000000000000000000';
const t = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'a')}`, title: `T${n}`, artist: 'Band' });
const lofi = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'b')}`, title: `L${n}`, artist: 'Lofi' });
const BASE: MusicSource = { tracks: [lofi(1), lofi(2)], playlist: BASE_PL };
const three: MusicSource = { tracks: [t(1), t(2), t(3)] };
const fixed = (r: number) => () => r;

describe('pickIndex', () => {
  it('maps [0,1) onto indices', () => {
    expect(pickIndex(3, fixed(0))).toBe(0);
    expect(pickIndex(3, fixed(0.5))).toBe(1);
    expect(pickIndex(3, fixed(0.99))).toBe(2);
  });

  it('clamps a misbehaving RNG and handles empty lists', () => {
    expect(pickIndex(3, fixed(1))).toBe(2);
    expect(pickIndex(3, fixed(-1))).toBe(0);
    expect(pickIndex(3, fixed(Number.NaN))).toBe(0);
    expect(pickIndex(0, fixed(0.5))).toBe(-1);
  });
});

describe('baseSelection', () => {
  it('picks a random base track with the injected RNG', () => {
    expect(baseSelection(BASE, fixed(0.9))).toEqual({ uri: lofi(2).uri, artist: null, track: lofi(2) });
  });

  it('falls back to the base playlist, then to nothing', () => {
    expect(baseSelection({ tracks: [], playlist: BASE_PL }, fixed(0))).toEqual({
      uri: BASE_PL,
      artist: null,
      track: null,
    });
    expect(baseSelection({}, fixed(0))).toEqual({ uri: '', artist: null, track: null });
  });
});

describe('selectForArtist', () => {
  it('picks a random track using the injected RNG', () => {
    expect(selectForArtist('a', three, BASE, fixed(0.5))).toEqual({ uri: t(2).uri, artist: 'a', track: t(2) });
    expect(selectForArtist('a', three, BASE, fixed(0.9)).track).toEqual(t(3));
  });

  it('falls back to the artist playlist when there are no tracks', () => {
    expect(selectForArtist('a', { tracks: [], playlist: ARTIST_PL }, BASE, fixed(0))).toEqual({
      uri: ARTIST_PL,
      artist: 'a',
      track: null,
    });
  });

  it('falls back to the base music when there is neither', () => {
    const base = baseSelection(BASE, fixed(0));
    expect(selectForArtist('a', undefined, BASE, fixed(0))).toEqual(base);
    expect(selectForArtist('a', {}, BASE, fixed(0))).toEqual(base);
    expect(selectForArtist('a', { playlist: 'spotify:playlist:bad' }, BASE, fixed(0))).toEqual(base);
  });

  it('ignores tracks with invalid URIs', () => {
    const music = { tracks: [{ uri: 'spotify:track:bad', title: 'x', artist: 'y' }], playlist: ARTIST_PL };
    expect(validTracks(music)).toEqual([]);
    expect(selectForArtist('a', music, BASE, fixed(0)).uri).toBe(ARTIST_PL);
  });
});

describe('decide', () => {
  const artistA: Selection = { uri: t(1).uri, artist: 'a', track: t(1) };
  const base = baseSelection(BASE, fixed(0));

  it('visit loads the base music once, for every trigger', () => {
    for (const trigger of ['site', 'event', 'photo'] as const) {
      expect(decide({ trigger, event: { type: 'visit' }, current: null, base: BASE, rng: fixed(0) })).toEqual(base);
      expect(decide({ trigger, event: { type: 'visit' }, current: artistA, base: BASE, rng: fixed(0) })).toBeNull();
    }
  });

  it("photo trigger: opening a photo switches to that photo's artist", () => {
    const sel = decide({
      trigger: 'photo',
      event: { type: 'photo-open', artist: 'b', music: three },
      current: base,
      base: BASE,
      rng: fixed(0.5),
    });
    expect(sel).toEqual({ uri: t(2).uri, artist: 'b', track: t(2) });
  });

  it('photo trigger: the same artist keeps its track, another artist switches', () => {
    const args = { trigger: 'photo' as const, current: artistA, base: BASE, rng: fixed(0.9) };
    expect(decide({ ...args, event: { type: 'photo-open', artist: 'a', music: three } })).toBeNull();
    expect(decide({ ...args, event: { type: 'photo-open', artist: 'b', music: three } })?.artist).toBe('b');
  });

  it('photo trigger ignores page events', () => {
    expect(
      decide({
        trigger: 'photo',
        event: { type: 'page', artist: 'b', music: three },
        current: artistA,
        base: BASE,
        rng: fixed(0),
      }),
    ).toBeNull();
  });

  it('event trigger switches on the page, not on photos', () => {
    const args = { trigger: 'event' as const, current: base, base: BASE, rng: fixed(0) };
    expect(decide({ ...args, event: { type: 'page', artist: 'b', music: three } })?.track).toEqual(t(1));
    expect(decide({ ...args, event: { type: 'photo-open', artist: 'b', music: three } })).toBeNull();
  });

  it('site trigger never leaves the base music', () => {
    const args = { trigger: 'site' as const, current: base, base: BASE, rng: fixed(0) };
    expect(decide({ ...args, event: { type: 'page', artist: 'b', music: three } })).toBeNull();
    expect(decide({ ...args, event: { type: 'photo-open', artist: 'b', music: three } })).toBeNull();
  });

  it('an unwanted event with nothing loaded loads the base music', () => {
    expect(
      decide({ trigger: 'site', event: { type: 'photo-open', artist: 'b' }, current: null, base: BASE, rng: fixed(0) }),
    ).toEqual(base);
  });

  it('an artist with no music falls back to the base music', () => {
    expect(
      decide({
        trigger: 'photo',
        event: { type: 'photo-open', artist: 'b' },
        current: null,
        base: BASE,
        rng: fixed(0),
      }),
    ).toEqual(base);
  });
});

describe('parseMusic and parseTrack', () => {
  it('keeps valid tracks and a string playlist', () => {
    expect(parseMusic({ tracks: [t(1), null, { uri: 1 }, { ...t(2), title: 5 }], playlist: ARTIST_PL })).toEqual({
      tracks: [t(1)],
      playlist: ARTIST_PL,
    });
  });

  it.each([null, 'abc', 42, [], undefined])('returns undefined for %j', (value) => {
    expect(parseMusic(value)).toBeUndefined();
  });

  it('drops non-array tracks and non-string playlists', () => {
    const base = baseSelection(BASE, fixed(0));
    expect(parseMusic({ tracks: 'abc', playlist: 7 })).toEqual({ tracks: [] });
    expect(selectForArtist('a', parseMusic({ tracks: 'abc' }), BASE, fixed(0))).toEqual(base);
    expect(selectForArtist('a', parseMusic({ tracks: [null] }), BASE, fixed(0))).toEqual(base);
  });

  it('parseTrack needs a track URI; title and artist are optional strings', () => {
    expect(parseTrack(t(1))).toEqual(t(1));
    expect(parseTrack({ uri: t(1).uri })).toEqual({ uri: t(1).uri });
    expect(parseTrack({ uri: t(1).uri, title: 'Only title' })).toEqual({ uri: t(1).uri, title: 'Only title' });
    expect(parseTrack({ uri: 1 })).toBeNull();
    expect(parseTrack({ ...t(1), uri: ARTIST_PL })).toBeNull();
    expect(parseTrack({ ...t(1), artist: null })).toBeNull();
    expect(parseTrack({ ...t(1), title: 5 })).toBeNull();
  });
});
