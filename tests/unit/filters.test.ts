import { describe, expect, it } from 'vitest';
import { filterOptions, filterSeries, filtersToQuery, parseFilters, placeOf } from '../../src/lib/filters';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const items = [
  {
    kind: 'gig' as const,
    title: 'A',
    year: 2026,
    date: d('2026-11-30'),
    artist: 'Lumen Kid',
    city: 'Sampleton',
    tags: ['live', 'blue light'],
  },
  { kind: 'series' as const, title: 'B', year: 2026, location: 'Exampleport', tags: ['landscape'] },
  {
    kind: 'gig' as const,
    title: 'C',
    year: 2025,
    date: d('2025-09-14'),
    artist: 'The Placeholders',
    city: 'Sampleton',
    tags: ['live'],
  },
  { kind: 'gig' as const, title: 'D', year: 2024, date: d('2024-01-01'), artist: 'LUMEN KID', venue: 'Fictional Club' },
];
const titles = (list: { title: string }[]) => list.map((i) => i.title);
const options = filterOptions(items);

describe('filterSeries', () => {
  it('returns everything with no filters', () => {
    expect(titles(filterSeries(items, {}))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('filters by kind, year, location, artist and tag, combined', () => {
    expect(titles(filterSeries(items, { kind: 'gig' }))).toEqual(['A', 'C', 'D']);
    expect(titles(filterSeries(items, { year: 2026 }))).toEqual(['A', 'B']);
    expect(titles(filterSeries(items, { location: 'Sampleton' }))).toEqual(['A', 'C']);
    expect(titles(filterSeries(items, { artist: 'lumen-kid' }))).toEqual(['A', 'D']);
    expect(titles(filterSeries(items, { tag: 'live' }))).toEqual(['A', 'C']);
    expect(titles(filterSeries(items, { tag: 'blue-light' }))).toEqual(['A']);
    expect(titles(filterSeries(items, { kind: 'gig', year: 2025 }))).toEqual(['C']);
    expect(titles(filterSeries(items, { kind: 'series', artist: 'lumen-kid' }))).toEqual([]);
  });

  it('placeOf: gig city, then location, then venue; series location', () => {
    expect(items.map(placeOf)).toEqual(['Sampleton', 'Exampleport', 'Sampleton', 'Fictional Club']);
    expect(placeOf({ kind: 'gig', title: 'x', year: 2026, location: 'Elsewhere', venue: 'Hall' })).toBe('Elsewhere');
    expect(placeOf({ kind: 'gig', title: 'x', year: 2026 })).toBeUndefined();
  });
});

describe('URL state', () => {
  it('parses values that exist in the options', () => {
    const params = new URLSearchParams('kind=gig&year=2026&location=Sampleton&artist=Lumen%20Kid&tag=Blue%20Light');
    expect(parseFilters(params, options)).toEqual({
      kind: 'gig',
      year: 2026,
      location: 'Sampleton',
      artist: 'lumen-kid',
      tag: 'blue-light',
    });
  });

  it('drops values that no entry has, and junk', () => {
    const params = new URLSearchParams('kind=album&year=1999&location=Atlantis&artist=nobody&tag=macro&other=1');
    expect(parseFilters(params, options)).toEqual({});
    expect(parseFilters(new URLSearchParams('year=&location=%20'), options)).toEqual({});
  });

  it('drops a kind no entry has', () => {
    const gigsOnly = filterOptions(items.filter((i) => i.kind === 'gig'));
    expect(parseFilters(new URLSearchParams('kind=series'), gigsOnly)).toEqual({});
    expect(parseFilters(new URLSearchParams('kind=gig'), gigsOnly)).toEqual({ kind: 'gig' });
  });

  it('round-trips through the query string', () => {
    const filters = {
      kind: 'gig' as const,
      year: 2025,
      location: 'Sampleton',
      artist: 'the-placeholders',
      tag: 'live',
    };
    expect(parseFilters(new URLSearchParams(filtersToQuery(filters)), options)).toEqual(filters);
    expect(filtersToQuery({})).toBe('');
  });
});

describe('filterOptions', () => {
  it('lists the values that exist, artists named as on their newest gig', () => {
    expect(options).toEqual({
      kinds: ['series', 'gig'],
      years: [2026, 2025, 2024],
      locations: ['Exampleport', 'Fictional Club', 'Sampleton'],
      artists: [
        { slug: 'lumen-kid', name: 'Lumen Kid' },
        { slug: 'the-placeholders', name: 'The Placeholders' },
      ],
      tags: [
        { slug: 'blue-light', name: 'blue light' },
        { slug: 'landscape', name: 'landscape' },
        { slug: 'live', name: 'live' },
      ],
    });
  });
});

describe('filterOptions with artist files', () => {
  it('uses the artist file name', () => {
    expect(filterOptions(items, [{ name: 'Lumen KID' }]).artists[0]).toEqual({ slug: 'lumen-kid', name: 'Lumen KID' });
  });
});
