import { describe, expect, it } from 'vitest';
import {
  baseSelection,
  canSkip,
  decide,
  nextSelection,
  pickIndex,
  selectForGig,
  validTracks,
  type GigMusic,
  type Selection,
} from '../../../src/music/select';

const BASE = 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn';
const GIG_PL = 'spotify:playlist:0000000000000000000000';
const t = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'a')}`, title: `T${n}`, artist: 'Band' });
const three: GigMusic = { tracks: [t(1), t(2), t(3)] };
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

describe('selectForGig', () => {
  it('picks a random track using the injected RNG', () => {
    expect(selectForGig('gig', three, BASE, fixed(0.5))).toEqual({ uri: t(2).uri, gig: 'gig', track: t(2) });
    expect(selectForGig('gig', three, BASE, fixed(0.9)).track).toEqual(t(3));
  });

  it('falls back to the gig playlist when there are no tracks', () => {
    expect(selectForGig('gig', { tracks: [], playlist: GIG_PL }, BASE, fixed(0))).toEqual({
      uri: GIG_PL,
      gig: 'gig',
      track: null,
    });
  });

  it('falls back to the base playlist when there is neither', () => {
    expect(selectForGig('gig', undefined, BASE, fixed(0))).toEqual(baseSelection(BASE));
    expect(selectForGig('gig', {}, BASE, fixed(0))).toEqual(baseSelection(BASE));
    expect(selectForGig('gig', { playlist: 'spotify:playlist:bad' }, BASE, fixed(0))).toEqual(baseSelection(BASE));
  });

  it('ignores tracks with invalid URIs', () => {
    const music = { tracks: [{ uri: 'spotify:track:bad', title: 'x', artist: 'y' }], playlist: GIG_PL };
    expect(validTracks(music)).toEqual([]);
    expect(selectForGig('gig', music, BASE, fixed(0)).uri).toBe(GIG_PL);
  });

  it('excludes a URI when another track is left', () => {
    expect(selectForGig('gig', three, BASE, fixed(0), t(1).uri).track).toEqual(t(2));
    expect(selectForGig('gig', { tracks: [t(1)] }, BASE, fixed(0), t(1).uri).track).toEqual(t(1));
  });
});

describe('decide', () => {
  const gigA: Selection = { uri: t(1).uri, gig: 'a', track: t(1) };

  it('visit loads the base playlist once, for every trigger', () => {
    for (const trigger of ['site', 'event', 'photo'] as const) {
      expect(decide({ trigger, event: { type: 'visit' }, current: null, base: BASE, rng: fixed(0) })).toEqual(
        baseSelection(BASE),
      );
      expect(decide({ trigger, event: { type: 'visit' }, current: gigA, base: BASE, rng: fixed(0) })).toBeNull();
    }
  });

  it('photo trigger: opening a photo switches to that gig', () => {
    const sel = decide({
      trigger: 'photo',
      event: { type: 'photo-open', gig: 'b', music: three },
      current: baseSelection(BASE),
      base: BASE,
      rng: fixed(0.5),
    });
    expect(sel).toEqual({ uri: t(2).uri, gig: 'b', track: t(2) });
  });

  it('photo trigger: the same gig keeps its track, another gig switches', () => {
    const args = { trigger: 'photo' as const, current: gigA, base: BASE, rng: fixed(0.9) };
    expect(decide({ ...args, event: { type: 'photo-open', gig: 'a', music: three } })).toBeNull();
    expect(decide({ ...args, event: { type: 'photo-open', gig: 'b', music: three } })?.gig).toBe('b');
  });

  it('photo trigger ignores gig pages', () => {
    expect(
      decide({
        trigger: 'photo',
        event: { type: 'gig-page', gig: 'b', music: three },
        current: gigA,
        base: BASE,
        rng: fixed(0),
      }),
    ).toBeNull();
  });

  it('event trigger switches on the gig page, not on photos', () => {
    const args = { trigger: 'event' as const, current: baseSelection(BASE), base: BASE, rng: fixed(0) };
    expect(decide({ ...args, event: { type: 'gig-page', gig: 'b', music: three } })?.track).toEqual(t(1));
    expect(decide({ ...args, event: { type: 'photo-open', gig: 'b', music: three } })).toBeNull();
  });

  it('site trigger never leaves the base playlist', () => {
    const args = { trigger: 'site' as const, current: baseSelection(BASE), base: BASE, rng: fixed(0) };
    expect(decide({ ...args, event: { type: 'gig-page', gig: 'b', music: three } })).toBeNull();
    expect(decide({ ...args, event: { type: 'photo-open', gig: 'b', music: three } })).toBeNull();
  });

  it('an unwanted event with nothing loaded loads the base playlist', () => {
    expect(
      decide({ trigger: 'site', event: { type: 'photo-open', gig: 'b' }, current: null, base: BASE, rng: fixed(0) }),
    ).toEqual(baseSelection(BASE));
  });

  it('a gig with no music falls back through playlist to base', () => {
    const sel = decide({
      trigger: 'photo',
      event: { type: 'photo-open', gig: 'b' },
      current: null,
      base: BASE,
      rng: fixed(0),
    });
    expect(sel).toEqual(baseSelection(BASE));
  });
});

describe('nextSelection and canSkip', () => {
  const cur: Selection = { uri: t(1).uri, gig: 'a', track: t(1) };

  it('picks a different track from the same gig', () => {
    const next = nextSelection(cur, three, fixed(0));
    expect(next?.gig).toBe('a');
    expect(next?.uri).not.toBe(cur.uri);
    expect(canSkip(cur, three)).toBe(true);
  });

  it('returns null for playlists, single tracks and unknown music', () => {
    expect(nextSelection(baseSelection(BASE), three, fixed(0))).toBeNull();
    expect(nextSelection(cur, { tracks: [t(1)] }, fixed(0))).toBeNull();
    expect(nextSelection(cur, undefined, fixed(0))).toBeNull();
    expect(nextSelection(null, three, fixed(0))).toBeNull();
    expect(canSkip(baseSelection(BASE), three)).toBe(false);
    expect(canSkip(cur, undefined)).toBe(false);
  });
});
