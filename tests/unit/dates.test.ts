import { describe, expect, it } from 'vitest';
import { formatDate, isoDay } from '../../src/lib/dates';

describe('dates', () => {
  const day = new Date('2026-11-30T00:00:00Z');

  it('formatDate is long en-GB in UTC, whatever the machine time zone', () => {
    expect(formatDate(day)).toBe('30 November 2026');
    expect(formatDate(new Date('2026-01-01T00:00:00Z'))).toBe('1 January 2026');
  });

  it('isoDay is YYYY-MM-DD for <time datetime>', () => {
    expect(isoDay(day)).toBe('2026-11-30');
  });
});
