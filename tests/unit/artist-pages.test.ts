import { describe, expect, it } from 'vitest';
import { artistPages, billingNote } from '../../src/lib/artist-pages';
import { seriesSchema, type Series } from '../../src/lib/content-schema';
import { GALLERY_ENTRIES } from './gallery-fixtures';

const photo = (file: string, artists?: string[]) => ({
  file,
  width: 2400,
  height: 1600,
  sizes: [800, 1600, 2400],
  alt: 'A made-up photo',
  ...(artists ? { artists } : {}),
});

// A made-up gig with a band: one photo of the headliner, one with a backing singer, one of her alone.
const banded: Series = seriesSchema.parse({
  kind: 'gig',
  title: 'Lumen Kid',
  slug: '2026-12-05-concert-lumen-kid',
  year: 2026,
  artist: 'Lumen Kid',
  band: [{ name: 'Sam Example', role: 'backing vocals' }, { name: 'Alex Sample' }],
  city: 'Sampleton',
  date: '2026-12-05',
  description: 'A made-up encore.',
  tags: [],
  images: [photo('DSC00030'), photo('DSC00031', ['Lumen Kid', 'Sam Example']), photo('DSC00032', ['Sam Example'])],
});

const entries = [...GALLERY_ENTRIES, banded];
const pages = artistPages(entries);
const page = (slug: string) => pages.find((p) => p.slug === slug)!;
const files = (slug: string) => page(slug).photos.map((p) => p.image.file);

describe('artistPages', () => {
  it('gives everyone on a lineup or in a photo a page, in name order', () => {
    expect(pages.map((p) => p.name)).toEqual([
      'Alex Sample',
      'Lumen Kid',
      'Opening Act',
      'Sam Example',
      'The Placeholders',
      'Unseen Support',
    ]);
  });

  it('shows only the photos the artist is in, newest gig first', () => {
    expect(files('lumen-kid')).toEqual(['DSC00030', 'DSC00031', 'DSC00020']);
    expect(files('opening-act')).toEqual(['DSC00021']);
    expect(files('sam-example')).toEqual(['DSC00031', 'DSC00032']);
    expect(files('unseen-support')).toEqual([]);
  });

  it('lists their gigs with how they were billed and how many photos they are in', () => {
    const gigs = (slug: string) =>
      page(slug).gigs.map((g) => ({ slug: g.entry.slug, billing: g.billing, role: g.role, photos: g.photos }));
    expect(gigs('lumen-kid')).toEqual([
      { slug: '2026-12-05-concert-lumen-kid', billing: 'headliner', role: undefined, photos: 2 },
      { slug: '2026-11-30-concert-lumen-kid', billing: 'headliner', role: undefined, photos: 1 },
    ]);
    expect(gigs('sam-example')).toEqual([
      { slug: '2026-12-05-concert-lumen-kid', billing: 'band', role: 'backing vocals', photos: 2 },
    ]);
    expect(gigs('unseen-support')).toEqual([
      { slug: '2025-09-14-concert-the-placeholders', billing: 'support', role: undefined, photos: 0 },
    ]);
  });

  it('lists a gig where someone is only tagged, with no billing', () => {
    const tagged = seriesSchema.parse({
      ...banded,
      band: undefined,
      slug: '2026-12-06-concert-lumen-kid',
      date: '2026-12-06',
    });
    const [gig] = artistPages([tagged]).find((p) => p.slug === 'sam-example')!.gigs;
    expect(gig.billing).toBeUndefined();
    expect(gig.photos).toBe(2);
  });

  it('names a page from the artist file, else the headline spelling', () => {
    const spelled = seriesSchema.parse({ ...banded, band: [{ name: 'LUMEN KID' }] });
    expect(artistPages([spelled]).map((p) => p.name)).toEqual(['Lumen Kid', 'Sam Example']);
    expect(artistPages([spelled], [{ name: 'Sam Example' }, { name: 'Lumen kid' }]).map((p) => p.name)).toEqual([
      'Lumen kid',
      'Sam Example',
    ]);
  });
});

describe('billingNote', () => {
  it('says support or the band role; nothing for a headliner or a tag', () => {
    expect(billingNote({ billing: 'support' })).toBe('support');
    expect(billingNote({ billing: 'band', role: 'backing vocals' })).toBe('backing vocals');
    expect(billingNote({ billing: 'band' })).toBe('band');
    expect(billingNote({ billing: 'headliner' })).toBeUndefined();
    expect(billingNote({})).toBeUndefined();
  });
});
