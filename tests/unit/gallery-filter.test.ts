import { describe, expect, it } from 'vitest';
import { filtersToQuery, parseFilters } from '../../src/lib/filters';
import { galleryFilterOptions, galleryPhotos } from '../../src/lib/gallery';
import {
  activeCount,
  entryFromDataset,
  filterAttrs,
  isFilterKey,
  matchesEntry,
  statusText,
  toggleFilter,
  untaggedArtist,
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

// Every photo, newest entry first, as the /gallery grid renders them.
const photos = galleryPhotos(GALLERY_ENTRIES);
const entries = photos.map((p) => entryFromDataset(dataset(filterAttrs(p.entry, p.artists))));
const files = (filters: Parameters<typeof matchesEntry>[1]) =>
  photos.filter((_, i) => matchesEntry(entries[i], filters)).map((p) => p.image.file);
const options = galleryFilterOptions(GALLERY_ENTRIES, [{ name: 'Lumen Kid' }]);

describe('filterAttrs and entryFromDataset', () => {
  it('round-trip one photo', () => {
    expect(entries[1]).toEqual({
      kind: 'gig',
      year: 2026,
      title: 'Lumen Kid',
      artists: ['opening-act'],
      location: 'Sampleton',
      tags: ['live', 'blue-light'],
    });
  });

  it("defaults to the entry's whole bill for a cover", () => {
    const lumen = GALLERY_ENTRIES[2];
    expect(entryFromDataset(dataset(filterAttrs(lumen))).artists).toEqual(['lumen-kid', 'opening-act']);
  });
});

describe('matchesEntry, per photo', () => {
  it('shows every photo with no filters', () => {
    expect(files({})).toEqual(['DSC00020', 'DSC00021', 'DSC00010', 'DSC00011', 'DSC00001']);
  });

  it('the artist filter keeps only the photos that artist is in', () => {
    expect(files({ artist: 'lumen-kid' })).toEqual(['DSC00020']);
    expect(files({ artist: 'opening-act' })).toEqual(['DSC00021']);
    expect(files({ artist: 'the-placeholders' })).toEqual(['DSC00001']);
  });

  it('filters by kind, year, place and tag, combined', () => {
    expect(files({ kind: 'series' })).toEqual(['DSC00010', 'DSC00011']);
    expect(files({ year: 2025 })).toEqual(['DSC00001']);
    expect(files({ location: 'Exampleport' })).toEqual(['DSC00010', 'DSC00011']);
    expect(files({ tag: 'live' })).toEqual(['DSC00020', 'DSC00021', 'DSC00001']);
    expect(files({ tag: 'live', year: 2026 })).toEqual(['DSC00020', 'DSC00021']);
    expect(files({ artist: 'lumen-kid', kind: 'series' })).toEqual([]);
  });
});

describe('untaggedArtist', () => {
  it('names a support act with no tagged photos', () => {
    expect(untaggedArtist(entries, { artist: 'unseen-support' }, options)).toBe('Unseen Support');
  });

  it('is undefined when the artist has photos, or no artist is set', () => {
    expect(untaggedArtist(entries, { artist: 'opening-act', year: 2025 }, options)).toBeUndefined();
    expect(untaggedArtist(entries, { tag: 'live' }, options)).toBeUndefined();
  });
});

describe('parseFilters against the page options', () => {
  it('keeps values the page offers, dropping unknown ones', () => {
    expect(parseFilters(new URLSearchParams('artist=opening-act&year=2026&tag=nope'), options)).toEqual({
      artist: 'opening-act',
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
  it('counts photos, or says why there are none', () => {
    expect(statusText(1)).toBe('Showing 1 photo');
    expect(statusText(43)).toBe('Showing 43 photos');
    expect(statusText(0)).toBe('No photos match these filters');
    expect(statusText(0, 'Unseen Support')).toBe('No photos of Unseen Support tagged yet');
  });

  it('counts active filters', () => {
    expect(activeCount({})).toBe(0);
    expect(activeCount({ year: 2026, artist: 'x', kind: 'gig' })).toBe(3);
  });
});

describe('urlFor', () => {
  it('builds the shareable URL, keeping the hash', () => {
    expect(urlFor({ pathname: '/gallery/', search: '', hash: '' }, { artist: 'lumen-kid', year: 2026 })).toBe(
      '/gallery/?year=2026&artist=lumen-kid',
    );
    expect(urlFor({ pathname: '/gallery/', search: '?junk=1', hash: '#main' }, {})).toBe('/gallery/#main');
  });

  it("keeps the photo view's ?photo= after the filters", () => {
    expect(urlFor({ pathname: '/gallery/', search: '?photo=gig%2FDSC1&artist=x', hash: '' }, { artist: 'x' })).toBe(
      '/gallery/?artist=x&photo=gig%2FDSC1',
    );
    expect(filtersToQuery({ tag: 'blue-light' })).toBe('tag=blue-light');
  });
});

describe('isFilterKey', () => {
  it('recognises filter keys', () => {
    expect(isFilterKey('artist')).toBe(true);
    expect(isFilterKey('photo')).toBe(false);
    expect(isFilterKey(undefined)).toBe(false);
  });
});
