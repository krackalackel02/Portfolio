import { describe, expect, it } from 'vitest';
import { filterOptions, filterSeries, filtersToQuery, parseFilters, placeOf } from '../../src/lib/filters';

const items = [
  { kind: 'gig' as const, title: 'A', year: 2026, artist: 'Lumen Kid', city: 'Sampleton' },
  { kind: 'series' as const, title: 'B', year: 2026, location: 'Exampleport' },
  { kind: 'gig' as const, title: 'C', year: 2025, artist: 'The Placeholders', city: 'Sampleton' },
];
const titles = (list: { title: string }[]) => list.map((i) => i.title);

describe('filterSeries', () => {
  it('returns everything with no filters', () => {
    expect(titles(filterSeries(items, {}))).toEqual(['A', 'B', 'C']);
  });

  it('filters by kind, year, location and artist, combined', () => {
    expect(titles(filterSeries(items, { kind: 'gig' }))).toEqual(['A', 'C']);
    expect(titles(filterSeries(items, { year: 2026 }))).toEqual(['A', 'B']);
    expect(titles(filterSeries(items, { location: 'Sampleton' }))).toEqual(['A', 'C']);
    expect(titles(filterSeries(items, { artist: 'lumen-kid' }))).toEqual(['A']);
    expect(titles(filterSeries(items, { kind: 'gig', year: 2025 }))).toEqual(['C']);
    expect(titles(filterSeries(items, { kind: 'series', artist: 'lumen-kid' }))).toEqual([]);
  });

  it('placeOf uses a gig city and a series location', () => {
    expect(items.map(placeOf)).toEqual(['Sampleton', 'Exampleport', 'Sampleton']);
  });
});

describe('URL state', () => {
  it('parses known filters and ignores junk', () => {
    expect(parseFilters(new URLSearchParams('kind=gig&year=2026&location=Sampleton&artist=Lumen%20Kid'))).toEqual({
      kind: 'gig',
      year: 2026,
      location: 'Sampleton',
      artist: 'lumen-kid',
    });
    expect(parseFilters(new URLSearchParams('kind=album&year=26&location=%20&other=1'))).toEqual({});
  });

  it('round-trips through the query string', () => {
    const filters = { kind: 'series' as const, year: 2024, location: 'Exampleport', artist: 'lumen-kid' };
    expect(parseFilters(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
    expect(filtersToQuery({})).toBe('');
  });
});

describe('filterOptions', () => {
  it('lists the values that exist', () => {
    expect(filterOptions(items)).toEqual({
      kinds: ['series', 'gig'],
      years: [2026, 2025],
      locations: ['Exampleport', 'Sampleton'],
      artists: [
        { slug: 'lumen-kid', name: 'Lumen Kid' },
        { slug: 'the-placeholders', name: 'The Placeholders' },
      ],
    });
  });
});
