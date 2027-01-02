import { describe, expect, it } from 'vitest';
import {
  STATE_VERSION,
  STORAGE_KEY,
  defaultPlayerState,
  getStorage,
  loadState,
  parseState,
  saveState,
  serializeState,
  type PlayerState,
  type StorageLike,
} from '../../../src/music/state';
import { memoryStorage } from '../../../src/music/testing';

const TRACK = { uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'Song', artist: 'Band' };
const full: PlayerState = {
  view: 'expanded',
  pausedByUser: true,
  selection: { uri: TRACK.uri, artist: 'Band', track: TRACK },
  position: 42.5,
};

describe('parseState', () => {
  it('round-trips a valid state with a version key', () => {
    const raw = serializeState(full);
    expect(JSON.parse(raw).v).toBe(STATE_VERSION);
    expect(parseState(raw, 'collapsed')).toEqual(full);
  });

  it.each([null, '', 'not json', '[]', '42', JSON.stringify({ ...full, v: 999 }), JSON.stringify(full)])(
    'falls back to defaults for %j',
    (raw) => {
      expect(parseState(raw, 'collapsed')).toEqual(defaultPlayerState('collapsed'));
    },
  );

  it('reads v1 data: keeps view and pause state, drops wasPlaying and the gig-keyed selection', () => {
    const v1 = JSON.stringify({
      v: 1,
      view: 'expanded',
      pausedByUser: true,
      wasPlaying: true,
      selection: { uri: TRACK.uri, gig: 'some-gig', track: TRACK },
      position: 42.5,
    });
    expect(parseState(v1, 'collapsed')).toEqual({ ...full, selection: null });
    expect(JSON.parse(serializeState(full))).not.toHaveProperty('wasPlaying');
  });

  it('falls back field by field', () => {
    const raw = JSON.stringify({ v: STATE_VERSION, view: 'huge', pausedByUser: 'yes', position: -1, selection: 7 });
    expect(parseState(raw, 'expanded')).toEqual(defaultPlayerState('expanded'));
  });

  it('rejects selections with invalid URIs or mismatched track info', () => {
    const bad = (selection: unknown) =>
      parseState(JSON.stringify({ v: STATE_VERSION, selection }), 'collapsed').selection;
    expect(bad({ uri: 'javascript:alert(1)', artist: null, track: null })).toBeNull();
    expect(bad({ uri: TRACK.uri, artist: 5, track: null })).toBeNull();
    expect(
      bad({ uri: TRACK.uri, artist: 'g', track: { ...TRACK, uri: 'spotify:track:0000000000000000000000' } }),
    ).toBeNull();
    expect(bad({ uri: TRACK.uri, artist: 'g', track: { uri: TRACK.uri, title: 1, artist: 'x' } })).toBeNull();
    expect(bad({ uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', artist: null, track: null })).toEqual({
      uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
      artist: null,
      track: null,
    });
  });
});

describe('loadState and saveState', () => {
  it('saves to and loads from the injected storage', () => {
    const storage = memoryStorage();
    expect(saveState(storage, full)).toBe(true);
    expect(storage.data.has(STORAGE_KEY)).toBe(true);
    expect(loadState(storage, 'collapsed')).toEqual(full);
  });

  it('never throws when storage is missing or throws', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    expect(loadState(null, 'expanded')).toEqual(defaultPlayerState('expanded'));
    expect(loadState(throwing, 'collapsed')).toEqual(defaultPlayerState('collapsed'));
    expect(saveState(null, full)).toBe(false);
    expect(saveState(throwing, full)).toBe(false);
  });
});

describe('getStorage', () => {
  it('uses sessionStorage', () => {
    const session = memoryStorage();
    expect(getStorage({ sessionStorage: session } as unknown as Window)).toBe(session);
  });

  it('returns null when access throws', () => {
    const win = {
      get sessionStorage(): Storage {
        throw new Error('SecurityError');
      },
    } as unknown as Window;
    expect(getStorage(win)).toBeNull();
  });
});
