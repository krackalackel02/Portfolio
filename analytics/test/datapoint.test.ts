import { describe, expect, it } from 'vitest';
import { geoFrom, toDataPoint } from '../src/datapoint';
import { parseEvent } from '../src/events';

describe('geoFrom', () => {
  it('keeps only the agreed geo fields', () => {
    expect(
      geoFrom({
        country: 'NL',
        city: 'Amsterdam',
        region: 'North Holland',
        continent: 'EU',
        timezone: 'Europe/Amsterdam',
        asOrganization: 'Example ISP',
        latitude: '52.37',
        postalCode: '1012',
      }),
    ).toEqual({
      country: 'NL',
      city: 'Amsterdam',
      region: 'North Holland',
      continent: 'EU',
      timezone: 'Europe/Amsterdam',
      asOrganization: 'Example ISP',
    });
  });

  it('handles a missing cf object and non-string values', () => {
    expect(geoFrom(undefined).country).toBe('');
    expect(geoFrom({ city: 42 }).city).toBe('');
    expect(geoFrom({ city: 'x'.repeat(500) }).city).toHaveLength(200);
  });
});

describe('toDataPoint', () => {
  it('follows the documented column layout', () => {
    const parsed = parseEvent({
      name: 'photo_close',
      path: '/gallery',
      age: 1500,
      slug: 'lumen-kid',
      file: 'a.jpg',
      dwell: 4200,
    });
    if (!parsed.ok) throw new Error(parsed.error);
    const p = toDataPoint(parsed.value, {
      visitId: '0123456789abcdef',
      host: 'portfolio.paulkallarackel.com',
      ua: { device: 'mobile', browser: 'Safari', os: 'iOS' },
      geo: {
        country: 'GB',
        city: 'London',
        region: 'England',
        continent: 'EU',
        timezone: 'Europe/London',
        asOrganization: 'Example ISP',
      },
      now: 10_000,
    });
    expect(p.indexes).toEqual(['0123456789abcdef']);
    expect(p.blobs).toEqual([
      'photo_close',
      '/gallery',
      'lumen-kid',
      'a.jpg',
      '',
      '',
      'GB',
      'London',
      'England',
      'EU',
      'Europe/London',
      'mobile',
      'Safari',
      'iOS',
      '',
      'Example ISP',
      'portfolio.paulkallarackel.com',
    ]);
    expect(p.doubles).toEqual([4200, 0, 0, 8500]);
  });
});
