import { describe, expect, it, vi } from 'vitest';
import {
  DARK_QUERY,
  THEME_COLOR,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  otherTheme,
  parseTheme,
  readStoredTheme,
  resolveTheme,
  toggleState,
  writeStoredTheme,
} from '../../src/lib/theme';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

const throwing = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

describe('parseTheme', () => {
  it('accepts light and dark only', () => {
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    for (const bad of ['', 'Dark', 'system', null, undefined, 1]) expect(parseTheme(bad)).toBeNull();
  });
});

describe('readStoredTheme', () => {
  it('reads a valid stored choice', () => {
    expect(readStoredTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'dark' }))).toBe('dark');
  });

  it('ignores invalid values, missing storage and storage that throws', () => {
    expect(readStoredTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'sepia' }))).toBeNull();
    expect(readStoredTheme(memoryStorage())).toBeNull();
    expect(readStoredTheme(undefined)).toBeNull();
    expect(readStoredTheme(throwing)).toBeNull();
  });
});

describe('writeStoredTheme', () => {
  it('persists the choice so the next read returns it', () => {
    const storage = memoryStorage();
    expect(writeStoredTheme(storage, 'dark')).toBe(true);
    expect(readStoredTheme(storage)).toBe('dark');
  });

  it('returns false instead of throwing when storage is unavailable', () => {
    expect(writeStoredTheme(throwing, 'light')).toBe(false);
    expect(writeStoredTheme(null, 'light')).toBe(false);
  });
});

describe('resolveTheme', () => {
  it('follows the system when nothing is stored', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
  });

  it('lets a stored choice override the system', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('toggle state', () => {
  it('keeps a fixed name, reports dark as pressed and names the next mode', () => {
    expect(otherTheme('light')).toBe('dark');
    expect(toggleState('light')).toEqual({ label: 'Dark theme', pressed: false, title: 'Switch to dark theme' });
    expect(toggleState('dark')).toEqual({ label: 'Dark theme', pressed: true, title: 'Switch to light theme' });
  });
});

describe('THEME_INIT_SCRIPT', () => {
  /** Runs the inline script against fake globals and returns the data-theme it set. */
  function run(stored: string | null | 'throw', systemDark: boolean): string | undefined {
    return runWithMetas(stored, systemDark).theme;
  }

  function runWithMetas(stored: string | null | 'throw', systemDark: boolean) {
    const attrs: Record<string, string> = {};
    const metas = [{ content: 'unset' }, { content: 'unset' }].map((m) => ({
      ...m,
      setAttribute(name: string, value: string) {
        if (name === 'content') this.content = value;
      },
    }));
    const localStorage =
      stored === 'throw' ? throwing : memoryStorage(stored === null ? {} : { [THEME_STORAGE_KEY]: stored });
    const matchMedia = vi.fn((query: string) => ({ matches: query === DARK_QUERY && systemDark }));
    const document = {
      documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      querySelectorAll: (selector: string) => (selector === 'meta[name="theme-color"]' ? metas : []),
    };
    new Function('window', 'document', 'localStorage', THEME_INIT_SCRIPT)({ matchMedia }, document, localStorage);
    return { theme: attrs['data-theme'], metas: metas.map((m) => m.content) };
  }

  it('points both theme-color metas at the resolved theme', () => {
    expect(runWithMetas('dark', false).metas).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    expect(runWithMetas(null, false).metas).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });

  it('matches resolveTheme for every stored value and system preference', () => {
    for (const stored of [null, 'light', 'dark', 'bogus'] as const) {
      for (const systemDark of [true, false]) {
        expect(run(stored, systemDark), `${stored}/${systemDark}`).toBe(resolveTheme(parseTheme(stored), systemDark));
      }
    }
  });

  it('falls back to the system when storage throws', () => {
    expect(run('throw', true)).toBe('dark');
    expect(run('throw', false)).toBe('light');
  });
});
