import { describe, expect, it } from 'vitest';
import type { z } from 'astro/zod';
import {
  artistSchema,
  eventSchema,
  imageSchema,
  pageSchema,
  seriesSchema,
  siteImageSchema,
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
const GIG = await fixture('series/2026-11-30-concert-lumen-kid.yaml');
const SERIES = await fixture('series/2026-05-02-harbour-walk.yaml');
const SITE = await fixture('site.yaml');
const LICENSING = await readFrontMatter(new URL('pages/licensing.md', FIXTURES));
const SERIES_FIXTURES = await readDir(new URL('series/', FIXTURES));
const EVENT_FIXTURES = await readDir(new URL('events/', FIXTURES));
const DRAFT_FIXTURES = await readDir(new URL('drafts/', FIXTURES));
const ARTIST_FIXTURES = await readDir(new URL('artists/', FIXTURES));
const gig = () => clone(GIG);
const series = () => clone(SERIES);
const site = () => clone(SITE);
const firstImage = (entry: Raw) => (entry.images as Raw[])[0];

describe('valid fixtures', () => {
  it.each(SERIES_FIXTURES.map((e) => [e.id, e.data]))('series %s passes', (_id, data) => {
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it.each(EVENT_FIXTURES.map((e) => [e.id, e.data]))('event %s passes', (_id, data) => {
    expect(problems(eventSchema, data)).toEqual([]);
  });

  it('site.yaml passes', () => {
    expect(problems(siteSchema, site())).toEqual([]);
  });

  it('licensing front matter passes', () => {
    expect(problems(pageSchema, LICENSING)).toEqual([]);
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
    expect(data.tags).toEqual(['live', 'blue light']);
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

  it.each(['venue', 'city'])('a gig without %s passes (optional)', (field) => {
    const data = gig();
    delete data[field];
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it.each(['artist', 'date'])('a gig without %s fails', (field) => {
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

  it.each([series, gig])('music is not allowed on a series or gig (it lives in content/artists)', (make) => {
    const data = make();
    data.music = { playlist: 'spotify:playlist:0000000000000000000002' };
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
  it.each(DRAFT_FIXTURES.map((e) => [e.id, e.data]))(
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
  ])('TODO in %s fails', (path, mutate) => {
    const data = clone(gig());
    mutate(data);
    expect(problems(seriesSchema, data)).toEqual([`${path}: still says "TODO": fill it in before publishing`]);
  });

  it('TODO in an event or the site fails', () => {
    expect(problems(eventSchema, { title: 'TODO' })).toHaveLength(1);
    expect(problems(siteSchema, { ...site(), bio: 'TODO' })).toEqual([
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
    const data = site();
    delete data[field];
    expect(problems(siteSchema, data)).toEqual([expect.stringMatching(new RegExp(`^${field}: `))]);
  });

  it('a bad email or a non-https social link fails', () => {
    expect(problems(siteSchema, { ...site(), email: 'not-an-email' })).toEqual(['email: must be an email address']);
    const social = [{ label: 'Site', url: 'http://example.com' }];
    expect(problems(siteSchema, { ...site(), social })).toEqual(['social.0.url: must be a full https:// URL']);
  });

  it('hero and portrait are optional', () => {
    const data = site();
    delete data.hero;
    delete data.portrait;
    expect(problems(siteSchema, data)).toEqual([]);
  });

  it('parses the hero and portrait', () => {
    const parsed = siteSchema.parse(site());
    expect(parsed.hero).toMatchObject({ slug: '2026-11-30-concert-lumen-kid', file: 'DSC04120-Edit', width: 2400 });
    expect(parsed.portrait?.sizes).toEqual([800, 1600]);
  });
});

describe('site images', () => {
  const image = () => clone(SITE.hero as Raw);

  it.each(['slug', 'file', 'width', 'height', 'sizes', 'alt'])('missing %s fails', (field) => {
    const data = image();
    delete data[field];
    expect(problems(siteImageSchema, data)).toEqual([`${field}: is required`]);
  });

  it('alt can not be empty or TODO', () => {
    expect(problems(siteImageSchema, { ...image(), alt: '  ' })).toEqual(['alt: must not be empty']);
    expect(problems(siteImageSchema, { ...image(), alt: 'TODO' })).toEqual([
      'alt: still says "TODO": fill it in before publishing',
    ]);
  });

  it('rejects a bad slug or file name', () => {
    expect(problems(siteImageSchema, { ...image(), slug: 'Not A Slug' })).toEqual([
      expect.stringMatching(/^slug: must be lowercase words/),
    ]);
    expect(problems(siteImageSchema, { ...image(), file: 'IMG_1-800.webp' })).toEqual([
      expect.stringMatching(/^file: must be the base name only/),
    ]);
  });

  it('rejects sizes wider than the photo, repeated or empty', () => {
    expect(problems(siteImageSchema, { ...image(), sizes: [800, 3000] })).toEqual([
      'sizes.1: 3000 is wider than width 2400; sync.py never makes sizes wider than the photo',
    ]);
    expect(problems(siteImageSchema, { ...image(), sizes: [800, 800] })).toEqual(['sizes: lists a width twice']);
    expect(problems(siteImageSchema, { ...image(), sizes: [] })).toEqual([
      'sizes: needs at least one width, e.g. [800, 1600, 2400]',
    ]);
  });

  it('rejects unknown fields such as caption or decorative', () => {
    expect(problems(siteImageSchema, { ...image(), decorative: true })).not.toEqual([]);
    expect(problems(siteImageSchema, { ...image(), caption: 'Hi' })).not.toEqual([]);
  });

  it('a bad hero fails site.yaml with a path to the field', () => {
    expect(problems(siteSchema, { ...site(), hero: { ...image(), width: 'wide' } })).toEqual([
      'hero.width: must be a number (pixels)',
    ]);
  });
});

describe('year', () => {
  it('year: "TODO" (undated folder) says so', () => {
    const data = series();
    data.year = 'TODO';
    expect(problems(seriesSchema, data)).toEqual([
      'year: still says "TODO": fill it in before publishing (the folder name had no date)',
    ]);
  });

  it('a non-number year gets the plain message', () => {
    const data = series();
    data.year = 'soon';
    expect(problems(seriesSchema, data)).toEqual(['year: must be a year like 2026']);
  });
});

describe('TODO is matched as a word', () => {
  it('words containing TODO letters pass', () => {
    const data = series();
    data.description = 'Notes from TODOS and MASTODON';
    expect(problems(seriesSchema, data)).toEqual([]);
  });
});

describe('reserved slugs', () => {
  it('"artists" clashes with /gallery/artists and fails', () => {
    const data = series();
    data.slug = 'artists';
    expect(problems(seriesSchema, data)).toEqual(['slug: is reserved for a site route, pick another']);
  });
});

describe('artist names', () => {
  it.each(['東京事変', '!!!', '—'])('"%s" has no usable slug and fails', (artist) => {
    const data = gig();
    data.artist = artist;
    expect(problems(seriesSchema, data)).toEqual([
      'artist: needs at least one latin letter or digit for the artist page URL',
    ]);
  });

  it.each(['Øya Kid', 'Sigur Rós', 'Band 99'])('"%s" passes', (artist) => {
    const data = gig();
    data.artist = artist;
    expect(problems(seriesSchema, data)).toEqual([]);
  });
});

describe('tags', () => {
  it('default to an empty list on series, gigs and events', () => {
    expect(seriesSchema.parse(series()).tags).toEqual([]);
    expect(eventSchema.parse({ title: 'x' }).tags).toEqual([]);
  });

  it('are lowercased and deduplicated by slug', () => {
    const data = gig();
    data.tags = ['Live', 'live', 'Blue Light', 'blue-light', 'portrait'];
    expect(seriesSchema.parse(data).tags).toEqual(['live', 'blue light', 'portrait']);
  });

  it('allow at most 10 different tags', () => {
    const data = series();
    data.tags = Array.from({ length: 10 }, (_, i) => `tag ${i}`).concat(['tag 0']);
    expect(problems(seriesSchema, data)).toEqual([]);
    (data.tags as string[]).push('tag 10');
    expect(problems(seriesSchema, data)).toEqual(['tags: has more than 10 different tags']);
  });

  it('reject TODO, empty and non-latin-only tags, and non-lists', () => {
    const bad = (tags: unknown) => problems(eventSchema, { title: 'x', tags });
    expect(bad(['TODO'])).toEqual(['tags.0: still says "TODO": fill it in before publishing']);
    expect(bad([''])).toEqual(['tags.0: must not be empty']);
    expect(bad(['東京'])).toEqual(['tags.0: needs at least one latin letter or digit for the tag URL']);
    expect(bad('live')).toEqual(['tags: must be a list, e.g. [live, portrait]']);
  });
});

describe('artists', () => {
  it.each(ARTIST_FIXTURES.map((e) => [e.id, e.data]))('artist %s passes', (_id, data) => {
    expect(problems(artistSchema, data)).toEqual([]);
  });

  it('keeps music, defaults tags', () => {
    const data = artistSchema.parse(ARTIST_FIXTURES.find((e) => e.id === 'lumen-kid')?.data);
    expect(data.music?.tracks.map((t) => t.uri)).toHaveLength(2);
    expect(artistSchema.parse({ name: 'X' })).toEqual({ name: 'X', tags: [] });
  });

  it('needs a name with a usable slug, and rejects TODO and unknown fields', () => {
    expect(problems(artistSchema, {})).toEqual(['name: is required']);
    expect(problems(artistSchema, { name: '東京' })).toEqual([
      'name: needs at least one latin letter or digit for the artist page URL',
    ]);
    expect(problems(artistSchema, { name: 'X', music: { tracks: [{ uri: 'TODO' }] } }).join()).toMatch(/TODO/);
    expect(problems(artistSchema, { name: 'X', venue: 'Y' }).join()).toMatch(/venue/);
  });

  const TRACK_PROBLEM =
    'music.tracks.0.uri: must be a Spotify track URI with a 22-character ID, e.g. spotify:track:6lo9RZlnRcTkCRulpVcxdu';
  const PLAYLIST_PROBLEM =
    'music.playlist: must be a Spotify playlist URI with a 22-character ID, e.g. spotify:playlist:37i9dQZF1DWWQRwui0ExPn';
  const withTrack = (uri: string) => problems(artistSchema, { name: 'X', music: { tracks: [{ uri }] } });
  const withPlaylist = (playlist: string) => problems(artistSchema, { name: 'X', music: { playlist } });

  it('rejects a track that is not a Spotify track URI', () => {
    expect(withTrack('https://open.spotify.com/x')).toEqual([TRACK_PROBLEM]);
    expect(withTrack('spotify:playlist:0000000000000000000001')).toEqual([TRACK_PROBLEM]);
  });

  // The player only plays real 22-character base62 IDs (src/music/uri.ts), so content must match.
  it('accepts only 22-character base62 Spotify IDs, like the player', () => {
    expect(withTrack('spotify:track:6lo9RZlnRcTkCRulpVcxdu')).toEqual([]);
    expect(withPlaylist('spotify:playlist:37i9dQZF1DWWQRwui0ExPn')).toEqual([]);
    for (const id of ['abc123', '6lo9RZlnRcTkCRulpVcxd', '6lo9RZlnRcTkCRulpVcxduX', '6lo9RZlnRcTkCRulpVcx-u']) {
      expect(withTrack(`spotify:track:${id}`), id).toEqual([TRACK_PROBLEM]);
      expect(withPlaylist(`spotify:playlist:${id}`), id).toEqual([PLAYLIST_PROBLEM]);
    }
  });
});

describe('cover', () => {
  it('is optional', () => {
    expect(seriesSchema.parse(series()).cover).toBeUndefined();
  });

  it('accepts one of the listed files', () => {
    const data = series();
    data.cover = (firstImage(data).file as string) ?? '';
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it('fails when it names a photo that is not listed', () => {
    const data = gig();
    data.cover = 'NOT_LISTED';
    expect(problems(seriesSchema, data)).toEqual(['cover: "NOT_LISTED" is not one of the listed images']);
  });

  it('must be a base name, not a file with an extension', () => {
    const data = gig();
    data.cover = 'IMG_0412-800.webp';
    expect(problems(seriesSchema, data)).toContainEqual(expect.stringMatching(/^cover: must be the base name only/));
  });
});

describe('per-photo artists and support acts', () => {
  it('a photo may name who is in it', () => {
    const data = gig();
    firstImage(data).artists = ['Opening Act'];
    expect(seriesSchema.parse(data).images[0].artists).toEqual(['Opening Act']);
  });

  it('artists, when given, must be a non-empty list of names', () => {
    const data = gig();
    firstImage(data).artists = [];
    expect(problems(seriesSchema, data)).toEqual([expect.stringMatching(/^images\.0\.artists: /)]);
    firstImage(data).artists = 'Opening Act';
    expect(problems(seriesSchema, data)).toEqual(['images.0.artists: must be a list of names, e.g. [Opening Act]']);
  });

  it('a gig may list support acts; a series may not', () => {
    const data = gig();
    data.support = ['Opening Act'];
    expect(problems(seriesSchema, data)).toEqual([]);
    const s = series();
    s.support = ['Opening Act'];
    expect(problems(seriesSchema, s)).not.toEqual([]);
  });

  it('"gigs" is reserved for /gallery/gigs/', () => {
    const data = series();
    data.slug = 'gigs';
    expect(problems(seriesSchema, data)).toContainEqual('slug: is reserved for a site route, pick another');
  });
});

describe('band', () => {
  it('a gig may list band members, each with an optional role', () => {
    const data = gig();
    data.band = [{ name: 'Sam Example', role: 'backing vocals' }, { name: 'Alex Sample' }];
    expect(problems(seriesSchema, data)).toEqual([]);
  });

  it('rejects bare names, unknown keys and an empty list; a series may not have one', () => {
    for (const band of [['Sam Example'], [{ name: 'Sam Example', instrument: 'bass' }], []]) {
      const data = gig();
      data.band = band;
      expect(problems(seriesSchema, data).some((p) => p.startsWith('band'))).toBe(true);
    }
    const s = series();
    s.band = [{ name: 'Sam Example' }];
    expect(problems(seriesSchema, s)).not.toEqual([]);
  });
});
