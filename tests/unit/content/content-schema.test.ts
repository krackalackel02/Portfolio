import { describe, expect, it } from 'vitest';
import type { z } from 'astro/zod';
import {
  eventSchema,
  imageSchema,
  pageSchema,
  seriesSchema,
  siteSchema,
  specsSchema,
} from '../../../src/lib/content-schema';
import { fixture, FIXTURES, readDir, readFrontMatter, type Raw } from './fixtures';

/** "path: message" for every issue, or [] when the data is valid. */
function problems(schema: z.ZodType, data: unknown): string[] {
  const result = schema.safeParse(data);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}

const clone = <T>(value: T): T => structuredClone(value);
const gig = () => fixture('series/2026-11-30-concert-lumen-kid.yaml');
const series = () => fixture('series/2026-05-02-harbour-walk.yaml');
const firstImage = (entry: Raw) => (entry.images as Raw[])[0];

describe('valid fixtures', () => {
  it.each(readDir(new URL('series/', FIXTURES)).map((e) => [e.id, e.data]))('series %s passes', (_id, data) => {
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it.each(readDir(new URL('events/', FIXTURES)).map((e) => [e.id, e.data]))('event %s passes', (_id, data) => {
    expect(problems(eventSchema, data)).toEqual([]);
  });

  it('site.yaml passes', () => {
    expect(problems(siteSchema, fixture('site.yaml'))).toEqual([]);
  });

  it('licensing front matter passes', () => {
    expect(problems(pageSchema, readFrontMatter(new URL('pages/licensing.md', FIXTURES)))).toEqual([]);
  });

  it('parses a gig into typed data with defaults', () => {
    const data = seriesSchema.parse(gig());
    expect(data.kind).toBe('gig');
    if (data.kind !== 'gig') return;
    expect(data.date).toEqual(new Date('2026-11-30T00:00:00Z'));
    expect(data.images[0].download).toBe(true);
    expect(data.images[0].decorative).toBe(false);
    expect(data.images[1].download).toBe(false);
    expect(data.images[0].specs?.iso).toBe(3200);
    expect(data.music?.tracks).toHaveLength(1);
  });

  it('a decorative image gets alt ""', () => {
    const data = seriesSchema.parse(series());
    expect(data.images[1]).toMatchObject({ decorative: true, alt: '' });
  });

  it('accepts a quoted ISO date string', () => {
    const data = gig();
    data.date = '2026-11-30';
    expect(seriesSchema.parse(data).date).toEqual(new Date('2026-11-30T00:00:00Z'));
  });
});

describe('series: required fields', () => {
  it.each(['kind', 'title', 'slug', 'year', 'description', 'images'])('missing %s fails', (field) => {
    const data = series();
    delete data[field];
    const found = problems(seriesSchema, data);
    expect(found.length).toBeGreaterThan(0);
    if (field !== 'kind') expect(found).toContainEqual(expect.stringMatching(new RegExp(`^${field}: .*required`)));
  });

  it('a series without location fails', () => {
    const data = series();
    delete data.location;
    expect(problems(seriesSchema, data)).toEqual(['location: is required']);
  });

  it.each(['artist', 'venue', 'city', 'date'])('a gig without %s fails', (field) => {
    const data = gig();
    delete data[field];
    expect(problems(seriesSchema, data)).toEqual([`${field}: is required`]);
  });

  it('an unknown kind fails', () => {
    const data = series();
    data.kind = 'album';
    expect(problems(seriesSchema, data)).toEqual([expect.stringContaining('kind must be "series" or "gig"')]);
  });

  it('an empty images list fails', () => {
    const data = series();
    data.images = [];
    expect(problems(seriesSchema, data)).toEqual(['images: needs at least one photo']);
  });

  it('music is only allowed on a gig', () => {
    const data = series();
    data.music = { playlist: 'spotify:playlist:abc' };
    expect(problems(seriesSchema, data).join()).toMatch(/music/);
  });

  it('a typo in a field name fails instead of being dropped', () => {
    const data = series();
    data.descripton = 'oops';
    expect(problems(seriesSchema, data).join()).toMatch(/descripton/);
  });

  it('year must match the date', () => {
    const data = gig();
    data.year = 2025;
    expect(problems(seriesSchema, data)).toEqual(['year: is 2025 but date is in 2026']);
  });

  it('a date with a time fails', () => {
    const data = gig();
    data.date = new Date('2026-11-30T20:00:00Z');
    expect(problems(seriesSchema, data)).toEqual(['date: must be a date like 2026-03-12 (no time)']);
  });

  it.each(['2026-02-30', '30-11-2026', 'soon'])('an invalid date string %s fails', (date) => {
    const data = gig();
    data.date = date;
    expect(problems(seriesSchema, data)).toEqual(['date: must be a date like 2026-03-12 (no time)']);
  });

  it('the same file listed twice fails', () => {
    const data = series();
    (data.images as Raw[])[1].file = 'IMG_0412';
    expect(problems(seriesSchema, data)).toEqual(['images.1.file: "IMG_0412" is listed twice']);
  });
});

describe('slugs', () => {
  it.each(['Tidal-Light', 'tidal_light', 'tidal--light', '-tidal', 'tidal-', 'tidal light', ''])(
    'bad slug "%s" fails',
    (slug) => {
      const data = series();
      data.slug = slug;
      const found = problems(seriesSchema, data);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((p) => p.startsWith('slug: '))).toBe(true);
    },
  );

  it.each(['tidal-light', '2026-11-30-concert-lumen-kid', 'a1'])('good slug "%s" passes', (slug) => {
    const data = series();
    data.slug = slug;
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it('an event linking to a bad slug fails', () => {
    expect(problems(eventSchema, { title: 'x', series: 'Not A Slug' })).toEqual([expect.stringMatching(/^series: /)]);
  });
});

describe('images', () => {
  it.each(['file', 'width', 'height', 'sizes'])('missing %s fails with a clear message', (field) => {
    const data = series();
    delete firstImage(data)[field];
    expect(problems(seriesSchema, data)).toEqual([`images.0.${field}: is required`]);
  });

  it('missing alt fails unless decorative', () => {
    const data = series();
    delete firstImage(data).alt;
    expect(problems(seriesSchema, data)).toEqual([
      'images.0.alt: is required: describe what is visible (or set decorative: true)',
    ]);
  });

  it('blank alt fails', () => {
    const data = series();
    firstImage(data).alt = '   ';
    expect(problems(seriesSchema, data)).toEqual([expect.stringMatching(/^images\.0\.alt: is required/)]);
  });

  it('decorative: true without alt passes with alt ""', () => {
    const image = { file: 'A', width: 800, height: 600, sizes: [800], decorative: true };
    expect(imageSchema.parse(image).alt).toBe('');
  });

  it('decorative: true with real alt text fails', () => {
    const image = { file: 'A', width: 800, height: 600, sizes: [800], decorative: true, alt: 'Something' };
    expect(problems(imageSchema, image)).toEqual(['alt: must be "" when decorative: true']);
  });

  it('empty sizes fails', () => {
    const data = series();
    firstImage(data).sizes = [];
    expect(problems(seriesSchema, data)).toEqual(['images.0.sizes: needs at least one width, e.g. [800, 1600, 2400]']);
  });

  it('a size wider than the photo fails', () => {
    const image = { file: 'A', width: 1200, height: 800, sizes: [800, 1600], alt: 'x' };
    expect(problems(imageSchema, image)).toEqual([
      'sizes.1: 1600 is wider than width 1200; sync.py never makes sizes wider than the photo',
    ]);
  });

  it('a repeated size fails', () => {
    const image = { file: 'A', width: 1600, height: 800, sizes: [800, 800], alt: 'x' };
    expect(problems(imageSchema, image)).toEqual(['sizes: lists a width twice']);
  });

  it.each(['IMG_0412.jpg', 'IMG 0412', 'a/b'])('file "%s" fails', (file) => {
    const image = { file, width: 800, height: 600, sizes: [800], alt: 'x' };
    expect(problems(imageSchema, image)).toEqual([expect.stringMatching(/^file: must be the base name/)]);
  });

  it.each([0, -1, 1.5, '800'])('width %s fails', (width) => {
    const image = { file: 'A', width, height: 600, sizes: [800], alt: 'x' };
    expect(problems(imageSchema, image).length).toBeGreaterThan(0);
  });

  it('specs: every field optional, unknown fields rejected, GPS never allowed', () => {
    expect(problems(specsSchema, {})).toEqual([]);
    expect(problems(specsSchema, { iso: '3200' })).toEqual([]);
    expect(problems(specsSchema, { gps: '52.1,4.3' }).join()).toMatch(/gps/);
  });
});

describe('TODO markers are rejected', () => {
  it.each(readDir(new URL('drafts/', FIXTURES)).map((e) => [e.id, e.data]))(
    'untouched content.py draft %s fails on every TODO',
    (_id, data) => {
      const found = problems(seriesSchema, data);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((p) => p.includes('TODO'))).toBe(true);
    },
  );

  it.each([
    ['title', (d: Raw) => (d.title = 'TODO')],
    ['venue', (d: Raw) => (d.venue = 'Somewhere TODO later')],
    ['images.0.alt', (d: Raw) => (firstImage(d).alt = 'TODO')],
    ['images.0.caption', (d: Raw) => (firstImage(d).caption = 'TODO: caption')],
    ['images.0.specs.lens', (d: Raw) => ((firstImage(d).specs as Raw).lens = 'TODO')],
    ['music.tracks.0.title', (d: Raw) => (((d.music as Raw).tracks as Raw[])[0].title = 'TODO')],
  ])('TODO in %s fails', (path, mutate) => {
    const data = clone(gig());
    mutate(data);
    expect(problems(seriesSchema, data)).toEqual([`${path}: still says "TODO": fill it in before publishing`]);
  });

  it('TODO in an event or the site fails', () => {
    expect(problems(eventSchema, { title: 'TODO' })).toHaveLength(1);
    expect(problems(siteSchema, { ...fixture('site.yaml'), bio: 'TODO' })).toEqual([
      'bio: still says "TODO": fill it in before publishing',
    ]);
  });
});

describe('events', () => {
  it('only title is required', () => {
    expect(problems(eventSchema, { title: 'Just a title' })).toEqual([]);
    expect(problems(eventSchema, { date: '2026-01-01' })).toEqual(['title: is required']);
  });
});

describe('site', () => {
  it.each(['name', 'bio', 'about', 'email', 'copyright'])('missing %s fails', (field) => {
    const data = fixture('site.yaml');
    delete data[field];
    expect(problems(siteSchema, data)).toEqual([expect.stringMatching(new RegExp(`^${field}: `))]);
  });

  it('a bad email or a non-https social link fails', () => {
    expect(problems(siteSchema, { ...fixture('site.yaml'), email: 'not-an-email' })).toEqual([
      'email: must be an email address',
    ]);
    const social = [{ label: 'Site', url: 'http://example.com' }];
    expect(problems(siteSchema, { ...fixture('site.yaml'), social })).toEqual([
      'social.0.url: must be a full https:// URL',
    ]);
  });
});
