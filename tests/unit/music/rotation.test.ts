import { describe, expect, it } from 'vitest';
import { PREVIEW_SECONDS, isTrackEnd, nextInRotation, shuffleOrder, trackAfter } from '../../../src/music/rotation';
import { baseSelection, type Selection } from '../../../src/music/select';

const t = (n: number) => ({ uri: `spotify:track:${String(n).padStart(22, 'a')}`, title: `T${n}`, artist: 'Band' });
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('shuffleOrder', () => {
  it('is a permutation of the unique URIs, using the injected RNG', () => {
    const uris = ['a', 'b', 'c', 'd', 'b'];
    const order = shuffleOrder(uris, seq(0.1, 0.7, 0.3));
    expect([...order].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(shuffleOrder(uris, seq(0.1, 0.7, 0.3))).toEqual(order);
    expect(shuffleOrder(uris, () => 0.999)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('puts the starting track first', () => {
    expect(shuffleOrder(['a', 'b', 'c'], seq(0.2, 0.8), 'c')[0]).toBe('c');
    expect(shuffleOrder(['a', 'b'], () => 0, 'zzz')).toHaveLength(2);
    expect(shuffleOrder([], () => 0)).toEqual([]);
  });
});

describe('nextInRotation', () => {
  it('walks the order and wraps around with no immediate repeat', () => {
    const order = ['a', 'b', 'c'];
    expect(nextInRotation(order, 'a')).toBe('b');
    expect(nextInRotation(order, 'b')).toBe('c');
    expect(nextInRotation(order, 'c')).toBe('a');
    expect(nextInRotation(['a', 'b'], 'b')).toBe('a');
  });

  it('starts the order for an unknown current, and stops for fewer than two tracks', () => {
    expect(nextInRotation(['a', 'b'], 'x')).toBe('a');
    expect(nextInRotation(['a', 'b'], null)).toBe('a');
    expect(nextInRotation(['a'], 'a')).toBeNull();
    expect(nextInRotation([], null)).toBeNull();
  });
});

describe('trackAfter', () => {
  const music = { tracks: [t(1), t(2), t(3)] };
  const order = [t(2).uri, t(3).uri, t(1).uri];
  const cur: Selection = { uri: t(3).uri, artist: 'g', track: t(3) };

  it('returns the next track in the order with its YAML info', () => {
    expect(trackAfter(cur, music, order)).toEqual({ uri: t(1).uri, artist: 'g', track: t(1) });
  });

  it('returns null for playlists, single tracks and unknown music', () => {
    expect(
      trackAfter(
        baseSelection({ playlist: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn' }, () => 0),
        music,
        order,
      ),
    ).toBeNull();
    expect(trackAfter(cur, { tracks: [t(3)] }, [t(3).uri])).toBeNull();
    expect(trackAfter(cur, undefined, order)).toBeNull();
    expect(trackAfter(null, music, order)).toBeNull();
  });
});

describe('isTrackEnd', () => {
  const playing = (position: number, duration = 200) => ({ paused: false, position, duration });
  const paused = (position: number, duration = 200) => ({ paused: true, position, duration });

  it('is true when playback pauses at the end', () => {
    expect(isTrackEnd(playing(199.5), paused(200))).toBe(true);
    expect(isTrackEnd(playing(199.5), paused(199.4))).toBe(true);
  });

  it('is true when the position resets to 0 right after the end', () => {
    expect(isTrackEnd(playing(199.8), paused(0))).toBe(true);
  });

  it('counts the 30-second preview ending for signed-out visitors', () => {
    expect(isTrackEnd(playing(29.8), paused(PREVIEW_SECONDS))).toBe(true);
    expect(isTrackEnd(playing(29.8, 30), paused(30, 30))).toBe(true);
  });

  it('is false for a pause mid-track (a user pause)', () => {
    expect(isTrackEnd(playing(80), paused(80))).toBe(false);
    expect(isTrackEnd(playing(10), paused(0))).toBe(false);
  });

  it('is false without a playing update before it, or while still playing', () => {
    expect(isTrackEnd(null, paused(200))).toBe(false);
    expect(isTrackEnd(paused(199), paused(200))).toBe(false);
    expect(isTrackEnd(playing(199), playing(200))).toBe(false);
    expect(isTrackEnd(playing(0, 0), paused(0, 0))).toBe(false);
  });
});
