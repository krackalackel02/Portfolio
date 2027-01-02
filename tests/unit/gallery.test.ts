import { describe, expect, it } from 'vitest';
import { coverDate, coverImage, galleryHref, photoCount, placeLine } from '../../src/lib/gallery';
import { GALLERY_ENTRIES } from './gallery-fixtures';

const [placeholders, harbour, lumen] = GALLERY_ENTRIES;

describe('coverImage', () => {
  it('is the cover photo when set', () => {
    expect(coverImage(harbour).file).toBe('DSC00011');
  });

  it('falls back to the first photo', () => {
    expect(coverImage(lumen).file).toBe('DSC00020');
    expect(coverImage({ cover: 'MISSING', images: [{ file: 'A' }, { file: 'B' }] }).file).toBe('A');
  });

  it('throws with no photos', () => {
    expect(() => coverImage({ images: [] })).toThrow(/at least one photo/);
  });
});

describe('placeLine', () => {
  it('is "venue, city" for a gig, skipping what is missing', () => {
    expect(placeLine(lumen)).toBe('The Example Hall, Sampleton');
    expect(placeLine(placeholders)).toBe('Sampleton');
    expect(placeLine({ kind: 'gig' })).toBeUndefined();
    expect(placeLine({ kind: 'gig', venue: 'Hall', location: 'Elsewhere' })).toBe('Hall, Elsewhere');
  });

  it("is a series' location", () => {
    expect(placeLine(harbour)).toBe('Exampleport');
  });
});

describe('photoCount', () => {
  it('pluralises', () => {
    expect(photoCount(1)).toBe('1 photo');
    expect(photoCount(0)).toBe('0 photos');
    expect(photoCount(16)).toBe('16 photos');
  });
});

describe('coverDate and galleryHref', () => {
  it('uses the day when there is one, else the year', () => {
    expect(coverDate(lumen)).toEqual({ datetime: '2026-11-30', label: '30 November 2026' });
    expect(coverDate(harbour)).toEqual({ datetime: '2026', label: '2026' });
  });

  it('links to the series page', () => {
    expect(galleryHref('2026-11-30-concert-lumen-kid')).toBe('/gallery/2026-11-30-concert-lumen-kid/');
  });
});
