import { describe, expect, it } from 'vitest';
import { sortEvents, sortSeries } from '../../src/lib/sort';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('sortSeries', () => {
  it('newest first by date, else by year', () => {
    const items = [
      { title: 'Old gig', year: 2025, date: d('2025-09-14') },
      { title: 'Dateless 2026', year: 2026 },
      { title: 'New gig', year: 2026, date: d('2026-11-30') },
      { title: 'Dateless 2024', year: 2024 },
    ];
    expect(sortSeries(items).map((s) => s.title)).toEqual(['New gig', 'Dateless 2026', 'Old gig', 'Dateless 2024']);
  });

  it('breaks ties by title and does not mutate the input', () => {
    const items = [
      { title: 'B', year: 2026 },
      { title: 'A', year: 2026 },
    ];
    expect(sortSeries(items).map((s) => s.title)).toEqual(['A', 'B']);
    expect(items[0].title).toBe('B');
  });
});

describe('sortEvents', () => {
  it('newest first, missing dates last in title order', () => {
    const items = [
      { title: 'Z undated' },
      { title: 'Older', date: d('2025-01-01') },
      { title: 'A undated' },
      { title: 'Newer', date: d('2026-05-10') },
    ];
    expect(sortEvents(items).map((e) => e.title)).toEqual(['Newer', 'Older', 'A undated', 'Z undated']);
  });

  it('handles an empty list', () => {
    expect(sortEvents([])).toEqual([]);
  });
});
