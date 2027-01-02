import { describe, expect, it } from 'vitest';
import {
  billOf,
  coverDate,
  coverImage,
  describeFilters,
  filterGroups,
  galleryFilterOptions,
  galleryHref,
  galleryPhotos,
  lineup,
  photoArtists,
  photoCount,
  metaLine,
  placeLine,
} from '../../src/lib/gallery';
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

describe('metaLine', () => {
  it('joins the date and the place, or gives just one when the other is missing', () => {
    const when = new Date('2026-05-01T00:00:00Z');
    expect(metaLine({ kind: 'gig', year: 2026, date: when, venue: 'Hall', city: 'Town' })).toBe(
      '1 May 2026 · Hall, Town',
    );
    expect(metaLine({ kind: 'gig', year: 2026 })).toBe('2026');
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

describe('photo helpers', () => {
  it("photoArtists: the photo's own artists, else the headliner, else nobody for a series", () => {
    expect(photoArtists(lumen, lumen.images[1])).toEqual(['Opening Act']);
    expect(photoArtists(lumen, lumen.images[0])).toEqual(['Lumen Kid']);
    expect(photoArtists(harbour, harbour.images[0])).toEqual([]);
  });

  it('billOf: headliner first, then support; none for a series', () => {
    expect(billOf(lumen)).toEqual(['Lumen Kid', 'Opening Act']);
    expect(billOf(harbour)).toEqual([]);
  });

  it('lineup: headliner, support, then band with roles, each once', () => {
    const gig = {
      kind: 'gig' as const,
      artist: 'Lumen Kid',
      support: ['Opening Act', 'lumen kid'],
      band: [{ name: 'Sam Example', role: 'backing vocals' }, { name: 'Opening Act' }],
    };
    expect(lineup(gig)).toEqual([
      { name: 'Lumen Kid', slug: 'lumen-kid', billing: 'headliner' },
      { name: 'Opening Act', slug: 'opening-act', billing: 'support' },
      { name: 'Sam Example', slug: 'sam-example', billing: 'band', role: 'backing vocals' },
    ]);
    expect(billOf(gig)).toEqual(['Lumen Kid', 'Opening Act', 'Sam Example']);
    expect(lineup(harbour)).toEqual([]);
  });

  it('galleryPhotos: newest entry first, YAML order within each', () => {
    expect(galleryPhotos(GALLERY_ENTRIES).map((p) => `${p.entry.title}/${p.image.file}/${p.indexInEntry}`)).toEqual([
      'Lumen Kid/DSC00020/0',
      'Lumen Kid/DSC00021/1',
      'Harbour Walk/DSC00010/0',
      'Harbour Walk/DSC00011/1',
      'The Placeholders/DSC00001/0',
    ]);
  });

  it('galleryFilterOptions: adds support acts, even untagged, with artist-file names', () => {
    const options = galleryFilterOptions(GALLERY_ENTRIES, [{ name: 'Lumen Kid' }]);
    expect(options.artists).toEqual([
      { slug: 'lumen-kid', name: 'Lumen Kid' },
      { slug: 'opening-act', name: 'Opening Act' },
      { slug: 'the-placeholders', name: 'The Placeholders' },
      { slug: 'unseen-support', name: 'Unseen Support' },
    ]);
  });

  it('filterGroups and describeFilters only name groups with two or more values', () => {
    const options = galleryFilterOptions(GALLERY_ENTRIES);
    expect(filterGroups(options).map((g) => g.label)).toEqual(['artist', 'type', 'year', 'place']);
    expect(describeFilters(options)).toBe('artist, type, year, place or tag');
    const one = galleryFilterOptions([GALLERY_ENTRIES[2]]);
    expect(filterGroups(one).map((g) => g.label)).toEqual(['artist']);
    expect(describeFilters(one)).toBe('artist or tag');
    expect(describeFilters({ kinds: ['gig'], years: [2026], locations: [], artists: [], tags: [] })).toBeUndefined();
  });
});
