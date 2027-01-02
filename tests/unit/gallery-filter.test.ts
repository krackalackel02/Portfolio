import { describe, expect, it } from 'vitest';
import { filtersToQuery, parseFilters } from '../../src/lib/filters';
import {
  activeCount,
  entryFromDataset,
  filterAttrs,
  isFilterKey,
  keepControlled,
  optionsFromEntries,
  statusText,
  toggleFilter,
  urlFor,
} from '../../src/lib/gallery-filter';
import { GALLERY_ENTRIES } from './gallery-fixtures';

/** What the browser's dataset would give for filterAttrs (data-filter-kind -> filterKind). */
const dataset = (attrs: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(attrs).map(([key, value]) => [
      key.replace(/^data-/, '').replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
      value,
    ]),
  );

const entries = GALLERY_ENTRIES.map((entry) => entryFromDataset(dataset(filterAttrs(entry))));

describe('filterAttrs and entryFromDataset', () => {
  it('round-trip what the filters need', () => {
    expect(entries).toEqual([
      {
        kind: 'gig',
        year: 2025,
        title: 'The Placeholders',
        artist: 'the-placeholders',
        location: 'Sampleton',
        tags: ['live'],
      },
      {
        kind: 'series',
        year: 2026,
        title: 'Harbour Walk',
        artist: undefined,
        location: 'Exampleport',
        tags: ['landscape'],
      },
      {
        kind: 'gig',
        year: 2026,
        title: 'Lumen Kid',
        artist: 'lumen-kid',
        location: 'Sampleton',
        tags: ['live', 'blue-light'],
      },
    ]);
  });

  it('gives the same options as the build', () => {
    const options = optionsFromEntries(entries);
    expect(options.kinds).toEqual(['series', 'gig']);
    expect(options.years).toEqual([2026, 2025]);
    expect(options.locations).toEqual(['Exampleport', 'Sampleton']);
    expect(options.artists.map((a) => a.slug)).toEqual(['lumen-kid', 'the-placeholders']);
    expect(options.tags.map((t) => t.slug).sort()).toEqual(['blue-light', 'landscape', 'live']);
  });

  it('parses a shared URL against those options, dropping unknown values', () => {
    const options = optionsFromEntries(entries);
    expect(parseFilters(new URLSearchParams('artist=lumen-kid&year=2026&tag=nope'), options)).toEqual({
      artist: 'lumen-kid',
      year: 2026,
    });
  });
});

describe('toggleFilter', () => {
  it('sets a value, converting year and kind', () => {
    expect(toggleFilter({}, 'year', '2026')).toEqual({ year: 2026 });
    expect(toggleFilter({}, 'kind', 'series')).toEqual({ kind: 'series' });
    expect(toggleFilter({ year: 2026 }, 'artist', 'lumen-kid')).toEqual({ year: 2026, artist: 'lumen-kid' });
  });

  it('replaces another value in the same group', () => {
    expect(toggleFilter({ artist: 'a' }, 'artist', 'b')).toEqual({ artist: 'b' });
  });

  it('clears the group when the value is already set, or empty', () => {
    expect(toggleFilter({ year: 2026, tag: 'live' }, 'year', '2026')).toEqual({ tag: 'live' });
    expect(toggleFilter({ tag: 'live' }, 'tag', '')).toEqual({});
  });

  it('does not change the filters it was given', () => {
    const filters = { year: 2026 };
    toggleFilter(filters, 'year', '2026');
    expect(filters).toEqual({ year: 2026 });
  });
});

describe('statusText and activeCount', () => {
  it('counts gigs and series', () => {
    expect(statusText([{ kind: 'gig' }])).toBe('Showing 1 gig');
    expect(statusText([{ kind: 'gig' }, { kind: 'gig' }])).toBe('Showing 2 gigs');
    expect(statusText([{ kind: 'series' }])).toBe('Showing 1 series');
    expect(statusText(entries)).toBe('Showing 2 gigs and 1 series');
    expect(statusText([])).toBe('No gigs or series match these filters');
  });

  it('counts active filters', () => {
    expect(activeCount({})).toBe(0);
    expect(activeCount({ year: 2026, artist: 'x', kind: 'gig' })).toBe(3);
  });
});

describe('urlFor', () => {
  it('builds the shareable URL, keeping the hash', () => {
    expect(urlFor({ pathname: '/gallery', hash: '' }, { artist: 'lumen-kid', year: 2026 })).toBe(
      '/gallery?year=2026&artist=lumen-kid',
    );
    expect(urlFor({ pathname: '/gallery', hash: '#main' }, {})).toBe('/gallery#main');
    expect(filtersToQuery({ tag: 'blue-light' })).toBe('tag=blue-light');
  });
});

describe('keepControlled and isFilterKey', () => {
  it('drops filters the page has no control for', () => {
    expect(keepControlled({ artist: 'a', year: 2026, tag: 't' }, new Set(['artist', 'tag'] as const))).toEqual({
      artist: 'a',
      tag: 't',
    });
  });

  it('recognises filter keys', () => {
    expect(isFilterKey('artist')).toBe(true);
    expect(isFilterKey('photo')).toBe(false);
    expect(isFilterKey(undefined)).toBe(false);
  });
});
