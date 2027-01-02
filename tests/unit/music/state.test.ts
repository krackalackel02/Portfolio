import { describe, expect, it } from 'vitest';
import {
  STATE_VERSION,
  STORAGE_KEY,
  defaultPlayerState,
  getStorage,
  loadState,
  memoryStorage,
  parseState,
  saveState,
  serializeState,
  type PlayerState,
  type StorageLike,
} from '../../../src/music/state';

const TRACK = { uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'Song', artist: 'Band' };
const full: PlayerState = {
  view: 'expanded',
  pausedByUser: true,
  wasPlaying: false,
  selection: { uri: TRACK.uri, gig: 'gig', track: TRACK },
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

  it('falls back field by field', () => {
    const raw = JSON.stringify({ v: STATE_VERSION, view: 'huge', pausedByUser: 'yes', position: -1, selection: 7 });
    expect(parseState(raw, 'expanded')).toEqual(defaultPlayerState('expanded'));
  });

  it('rejects selections with invalid URIs or mismatched track info', () => {
    const bad = (selection: unknown) =>
      parseState(JSON.stringify({ v: STATE_VERSION, selection }), 'collapsed').selection;
    expect(bad({ uri: 'javascript:alert(1)', gig: null, track: null })).toBeNull();
    expect(bad({ uri: TRACK.uri, gig: 5, track: null })).toBeNull();
    expect(
      bad({ uri: TRACK.uri, gig: 'g', track: { ...TRACK, uri: 'spotify:track:0000000000000000000000' } }),
    ).toBeNull();
    expect(bad({ uri: TRACK.uri, gig: 'g', track: { uri: TRACK.uri, title: 1, artist: 'x' } })).toBeNull();
    expect(bad({ uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', gig: null, track: null })).toEqual({
      uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
      gig: null,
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
  it('chooses sessionStorage by default, localStorage on request', () => {
    const session = memoryStorage();
    const local = memoryStorage();
    const win = { sessionStorage: session, localStorage: local } as unknown as Window;
    expect(getStorage(win)).toBe(session);
    expect(getStorage(win, 'local')).toBe(local);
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
