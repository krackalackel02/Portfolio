import { describe, expect, it } from 'vitest';
import { formatSpecs, specsLine } from '../../src/lib/specs';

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

describe('specsLine', () => {
  it('is focal · aperture · shutter · iso, without the camera or lens', () => {
    expect(
      specsLine({
        camera: 'DSC-RX100M7A',
        lens: '24-200mm',
        focal: '72mm',
        aperture: 'f/4.5',
        shutter: '1/250s',
        iso: 3200,
      }),
    ).toBe('72mm · f/4.5 · 1/250 · iso 3200');
  });

  it('shows only the fields present, in the same order', () => {
    expect(specsLine({ iso: 800, aperture: 'f/2.8' })).toBe('f/2.8 · iso 800');
    expect(specsLine({ shutter: '2s' })).toBe('2s');
  });

  it('is undefined with no specs, or only the camera and lens', () => {
    expect(specsLine(undefined)).toBeUndefined();
    expect(specsLine({})).toBeUndefined();
    expect(specsLine({ camera: 'DSC-RX100M7A', lens: '24-200mm' })).toBeUndefined();
    expect(specsLine({ focal: '  ' })).toBeUndefined();
  });

  it('normalises "F4", "1/250 s" and "ISO 200"', () => {
    expect(specsLine({ aperture: 'F4', shutter: '1/250 s', iso: 'ISO 200' })).toBe('f4 · 1/250 · iso 200');
  });
});
