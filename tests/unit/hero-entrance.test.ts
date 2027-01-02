import { describe, expect, it, vi } from 'vitest';
import { ENTRANCE_STORAGE_KEY, initHeroEntrance, markPlayed, MOTION_OK, shouldPlay } from '../../src/lib/hero-entrance';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

const throwing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

/** A stand-in for gsap: records matchMedia queries and runs their callbacks when `motionOk`. */
function fakeGsap(motionOk: boolean) {
  const from = vi.fn();
  const revert = vi.fn();
  const queries: string[] = [];
  const gsap = {
    from,
    matchMedia: () => ({
      add: (query: string, fn: () => void) => {
        queries.push(query);
        if (motionOk) fn();
      },
      revert,
    }),
  };
  return { gsap: gsap as never, from, revert, queries };
}

const root = (count: number) =>
  ({ querySelectorAll: () => Array.from({ length: count }, () => ({}) as HTMLElement) }) as unknown as ParentNode;

describe('shouldPlay / markPlayed', () => {
  it('plays until marked, then not again this session', () => {
    const storage = memoryStorage();
    expect(shouldPlay(storage)).toBe(true);
    markPlayed(storage);
    expect(storage.getItem(ENTRANCE_STORAGE_KEY)).toBe('1');
    expect(shouldPlay(storage)).toBe(false);
  });

  it('treats missing or blocked storage as "not played" and never throws', () => {
    expect(shouldPlay(null)).toBe(true);
    expect(shouldPlay(throwing)).toBe(true);
    expect(() => markPlayed(throwing)).not.toThrow();
  });
});

describe('initHeroEntrance', () => {
  it('animates only inside the no-preference media query, and marks it played', () => {
    const storage = memoryStorage();
    const { gsap, from, queries } = fakeGsap(true);
    initHeroEntrance(root(2), gsap, storage);
    expect(queries).toEqual([MOTION_OK]);
    expect(from).toHaveBeenCalledOnce();
    expect(from.mock.calls[0][1]).toMatchObject({ autoAlpha: 0, y: 12 });
    expect(shouldPlay(storage)).toBe(false);
  });

  it('does nothing under reduced motion, and the entrance can still play later', () => {
    const storage = memoryStorage();
    const { gsap, from } = fakeGsap(false);
    initHeroEntrance(root(2), gsap, storage);
    expect(from).not.toHaveBeenCalled();
    expect(shouldPlay(storage)).toBe(true);
  });

  it('skips when already played or when there is nothing to animate', () => {
    const played = memoryStorage();
    markPlayed(played);
    const first = fakeGsap(true);
    initHeroEntrance(root(2), first.gsap, played);
    expect(first.queries).toEqual([]);
    const second = fakeGsap(true);
    initHeroEntrance(root(0), second.gsap, memoryStorage());
    expect(second.queries).toEqual([]);
  });

  it('returns a cleanup that reverts the media query', () => {
    const { gsap, revert } = fakeGsap(true);
    initHeroEntrance(root(1), gsap, memoryStorage())();
    expect(revert).toHaveBeenCalledOnce();
  });
});
