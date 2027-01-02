import { describe, expect, it } from 'vitest';
import { formatSpecs } from '../../src/lib/specs';

describe('formatSpecs', () => {
  it('returns nothing when specs are missing or empty', () => {
    expect(formatSpecs(undefined)).toEqual([]);
    expect(formatSpecs({})).toEqual([]);
  });

  it('shows only present fields, in a fixed order, with labels', () => {
    expect(formatSpecs({ iso: 3200, camera: 'ILCE-7M4', aperture: 'f/1.8' })).toEqual([
      { key: 'camera', label: 'Camera', value: 'ILCE-7M4' },
      { key: 'aperture', label: 'Aperture', value: 'f/1.8' },
      { key: 'iso', label: 'ISO', value: '3200' },
    ]);
  });

  it('omits blank values', () => {
    expect(formatSpecs({ lens: '  ', focal: '35mm' })).toEqual([
      { key: 'focal', label: 'Focal length', value: '35mm' },
    ]);
  });

  it('covers every field', () => {
    const rows = formatSpecs({
      camera: 'A',
      lens: 'B',
      focal: '35mm',
      aperture: 'f/2',
      shutter: '1/250s',
      iso: 100,
    });
    expect(rows.map((r) => r.label)).toEqual(['Camera', 'Lens', 'Focal length', 'Aperture', 'Shutter', 'ISO']);
  });
});
