import { describe, expect, it } from 'vitest';
import { countLabel } from '../../src/lib/count';

describe('countLabel', () => {
  it('uses the singular only for exactly one', () => {
    expect(countLabel(1, 'gig', 'gigs')).toBe('1 gig');
    expect(countLabel(0, 'gig', 'gigs')).toBe('0 gigs');
    expect(countLabel(12, 'photo', 'photos')).toBe('12 photos');
    expect(countLabel(2, 'series', 'series')).toBe('2 series');
  });
});
