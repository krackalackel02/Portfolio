/**
 * Zod schemas for everything in content/ (build spec §5). src/content.config.ts hands these to
 * Astro's collections; tests import them directly. Only pure code here, so it runs in Vitest's Node
 * project with no Astro runtime.
 *
 * The portfolio-content skill writes content/series/<slug>.yaml with "TODO" for the owner's info.
 * Every string field rejects "TODO", so an unfinished draft fails the build.
 */
import { z } from 'astro/zod';
import { toSlug } from './slugify';

/** Lowercase words joined by single hyphens, e.g. `2026-11-30-concert-lumen-kid`. Same as sync.py's slugify. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** A photo's base name, as sync.py's safe_name writes it: letters, digits, `_` and `-`. */
export const FILE_RE = /^[A-Za-z0-9_-]+$/;
export const TODO_MARKER = 'TODO';

const TODO_RE = new RegExp(`\\b${TODO_MARKER}\\b`);
const noTodo = (value: string) => !TODO_RE.test(value);
const todoMessage = `still says "${TODO_MARKER}": fill it in before publishing`;

/** A required, non-empty string that isn't a TODO placeholder. */
export const text = () =>
  z
    .string({ error: (issue) => (issue.input === undefined ? 'is required' : 'must be text') })
    .trim()
    .min(1, 'must not be empty')
    .refine(noTodo, todoMessage);

export const slug = () =>
  text().regex(SLUG_RE, 'must be lowercase words joined by hyphens, e.g. "tidal-light" or "2026-03-12-concert-name"');

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A calendar date, written `YYYY-MM-DD`. Astro's YAML parser turns an unquoted date into a Date at
 * midnight UTC; a quoted one stays a string. Both become a Date. Times are rejected.
 */
export const isoDate = () =>
  z
    .union([z.date(), z.string()], {
      error: (issue) => (issue.input === undefined ? 'is required' : 'must be a date like 2026-03-12'),
    })
    .transform((value, ctx) => {
      const date = typeof value === 'string' ? new Date(`${value}T00:00:00Z`) : value;
      const ok =
        !Number.isNaN(date.getTime()) &&
        date.getUTCHours() + date.getUTCMinutes() + date.getUTCSeconds() + date.getUTCMilliseconds() === 0 &&
        (typeof value !== 'string' || (ISO_DATE_RE.test(value) && date.toISOString().startsWith(value)));
      if (!ok) {
        ctx.addIssue({ code: 'custom', message: 'must be a date like 2026-03-12 (no time)' });
        return z.NEVER;
      }
      return date;
    });

const positiveInt = (what: string) =>
  z
    .number({ error: (issue) => (issue.input === undefined ? 'is required' : `must be a number (${what})`) })
    .int()
    .positive();

/** Camera settings. Every field is optional; sync.py fills in the ones the EXIF has. */
export const specsSchema = z.strictObject({
  camera: text().optional(),
  lens: text().optional(),
  focal: text().optional(),
  aperture: text().optional(),
  shutter: text().optional(),
  iso: z.union([positiveInt('ISO'), text()]).optional(),
});

/** A photo's base name in R2, e.g. `DSC04120-Edit`. */
const fileName = () =>
  text().regex(FILE_RE, 'must be the base name only (letters, digits, _ and -), no size suffix or extension');

/** The WebP widths uploaded for a photo, e.g. `[800, 1600, 2400]`. */
const widths = () =>
  z
    .array(positiveInt('pixels'), {
      error: (issue) =>
        issue.input === undefined ? 'is required' : 'must be a list of widths, e.g. [800, 1600, 2400]',
    })
    .min(1, 'needs at least one width, e.g. [800, 1600, 2400]');

/** No listed width is wider than the photo, and none is listed twice. */
function checkSizes(image: { width: number; sizes: number[] }, ctx: z.RefinementCtx) {
  image.sizes.forEach((size, i) => {
    if (size > image.width) {
      ctx.addIssue({
        code: 'custom',
        path: ['sizes', i],
        message: `${size} is wider than width ${image.width}; sync.py never makes sizes wider than the photo`,
      });
    }
  });
  if (new Set(image.sizes).size !== image.sizes.length) {
    ctx.addIssue({ code: 'custom', path: ['sizes'], message: 'lists a width twice' });
  }
}

export const imageSchema = z
  .strictObject({
    file: fileName(),
    width: positiveInt('pixels'),
    height: positiveInt('pixels'),
    sizes: widths(),
    download: z.boolean().default(true),
    decorative: z.boolean().default(false),
    alt: z.string().optional(),
    caption: text().optional(),
    /**
     * Who is in the photo, when it isn't (only) the headliner, e.g. a support act. Drives the /gallery
     * artist filter per photo. Defaults to the gig's headliner (see photoArtists).
     */
    artists: z.array(text(), { error: 'must be a list of names, e.g. [Opening Act]' }).min(1).optional(),
    specs: specsSchema.optional(),
  })
  .superRefine((image, ctx) => {
    const alt = image.alt?.trim() ?? '';
    if (image.decorative) {
      if (alt) ctx.addIssue({ code: 'custom', path: ['alt'], message: 'must be "" when decorative: true' });
    } else if (!alt) {
      ctx.addIssue({
        code: 'custom',
        path: ['alt'],
        message: 'is required: describe what is visible (or set decorative: true)',
      });
    } else if (!noTodo(alt)) {
      ctx.addIssue({ code: 'custom', path: ['alt'], message: todoMessage });
    }
    checkSizes(image, ctx);
  })
  .transform((image) => ({ ...image, alt: image.decorative ? '' : (image.alt ?? '').trim() }));

/** A Spotify ID is exactly 22 base62 characters, the same rule the player uses (src/music/uri.ts). */
const SPOTIFY_ID = '[A-Za-z0-9]{22}';

export const trackSchema = z.strictObject({
  uri: text().regex(
    new RegExp(`^spotify:track:${SPOTIFY_ID}$`),
    'must be a Spotify track URI with a 22-character ID, e.g. spotify:track:6lo9RZlnRcTkCRulpVcxdu',
  ),
  title: text().optional(),
  artist: text().optional(),
});

export const musicSchema = z.strictObject({
  tracks: z.array(trackSchema).default([]),
  playlist: text()
    .regex(
      new RegExp(`^spotify:playlist:${SPOTIFY_ID}$`),
      'must be a Spotify playlist URI with a 22-character ID, e.g. spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
    )
    .optional(),
});

/** Slugs that would clash with a route under /gallery/. */
export const RESERVED_SERIES_SLUGS = ['artists', 'gigs'];
export const MAX_TAGS = 10;

/**
 * Optional tags, e.g. `[live, portrait]`. Stored lowercase; URLs use the slug form (`toSlug`).
 * Duplicates (by slug) are dropped; at most MAX_TAGS remain.
 */
export const tags = () =>
  z
    .array(
      text()
        .transform((tag) => tag.toLowerCase())
        .refine((tag) => toSlug(tag) !== '', 'needs at least one latin letter or digit for the tag URL'),
      { error: 'must be a list, e.g. [live, portrait]' },
    )
    .default([])
    .transform((list) => list.filter((tag, i) => list.findIndex((t) => toSlug(t) === toSlug(tag)) === i))
    .refine((list) => list.length <= MAX_TAGS, `has more than ${MAX_TAGS} different tags`);

/** An artist's name: it must give a non-empty artistSlug, because that's the artist page URL. */
const artistName = () =>
  text().refine((name) => toSlug(name) !== '', 'needs at least one latin letter or digit for the artist page URL');

const uniqueFiles = (images: { file: string }[], ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  images.forEach((image, i) => {
    if (seen.has(image.file)) {
      ctx.addIssue({ code: 'custom', path: ['images', i, 'file'], message: `"${image.file}" is listed twice` });
    }
    seen.add(image.file);
  });
};

const commonSeries = {
  title: text(),
  slug: slug().refine((value) => !RESERVED_SERIES_SLUGS.includes(value), 'is reserved for a site route, pick another'),
  year: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? 'is required'
          : typeof issue.input === 'string' && !noTodo(issue.input)
            ? `${todoMessage} (the folder name had no date)`
            : 'must be a year like 2026',
    })
    .int()
    .min(1900)
    .max(2100),
  tags: tags(),
  description: text(),
  /** The photo shown for this entry on /gallery: one of the listed `images` files. Defaults to the first. */
  cover: fileName().optional(),
  images: z
    .array(imageSchema, { error: (issue) => (issue.input === undefined ? 'is required' : 'must be a list of photos') })
    .min(1, 'needs at least one photo'),
};

const seriesKind = z.strictObject({
  kind: z.literal('series'),
  ...commonSeries,
  location: text(),
  date: isoDate().optional(),
});

const gigKind = z.strictObject({
  kind: z.literal('gig'),
  ...commonSeries,
  artist: artistName(),
  /** Support acts on the bill, shown as "support: …" on the gig page. Optional. */
  support: z.array(text(), { error: 'must be a list of names, e.g. [Opening Act]' }).min(1).optional(),
  /**
   * Musicians playing with the headliner, e.g. backing singers, shown as "with …" on the gig page.
   * Each gets an artist page and a /gallery artist filter, like a support act. Optional.
   */
  band: z
    .array(z.strictObject({ name: artistName(), role: text().optional() }), {
      error: "must be a list like [{ name: 'Sam Example', role: 'backing vocals' }]",
    })
    .min(1)
    .optional(),
  venue: text().optional(),
  city: text().optional(),
  date: isoDate(),
  location: text().optional(),
});

/** content/series/<slug>.yaml: a series (`kind: series`) or a gig (`kind: gig`, with artist and date; venue and city optional). */
export const seriesSchema = z
  .discriminatedUnion('kind', [seriesKind, gigKind], { error: 'kind must be "series" or "gig"' })
  .superRefine((entry, ctx) => {
    uniqueFiles(entry.images, ctx);
    if (entry.cover && !entry.images.some((image) => image.file === entry.cover)) {
      ctx.addIssue({ code: 'custom', path: ['cover'], message: `"${entry.cover}" is not one of the listed images` });
    }
    if (entry.date && entry.date.getUTCFullYear() !== entry.year) {
      ctx.addIssue({
        code: 'custom',
        path: ['year'],
        message: `is ${entry.year} but date is in ${entry.date.getUTCFullYear()}`,
      });
    }
  });

/**
 * content/artists/<artist-slug>.yaml, optional per artist. The file name must be artistSlug(name).
 * Holds the display name for the artist page and the Spotify tracks played on that artist's gigs.
 */
const httpsUrl = () => z.url({ protocol: /^https$/, error: 'must be a full https:// URL' }).refine(noTodo, todoMessage);

/** An https URL on one of `hosts` (exact host, `www.` allowed), whose path matches `path` when given. */
const urlOn = (hosts: string[], what: string, path?: RegExp) =>
  z
    .url({ protocol: /^https$/, error: `must be a full https:// URL to ${what}` })
    .refine(noTodo, todoMessage)
    .refine((value) => {
      const url = new URL(value);
      return hosts.includes(url.hostname.replace(/^www\./, '')) && (!path || path.test(url.pathname));
    }, `must be a link to ${what}`);

/**
 * An artist's own links, shown on their artist page and next to their name on gig pages. Each must be
 * the artist's official account: check it against their own site, label or agency before adding it.
 */
export const artistLinksSchema = z.strictObject({
  /** e.g. https://www.instagram.com/lumenkid/ */
  instagram: urlOn(
    ['instagram.com'],
    'an Instagram profile, e.g. https://www.instagram.com/name/',
    /^\/[A-Za-z0-9._]+\/?$/,
  ).optional(),
  /** The artist's own website. */
  website: httpsUrl().optional(),
  /** e.g. https://open.spotify.com/artist/<22-character id> */
  spotify: urlOn(
    ['open.spotify.com'],
    'a Spotify artist page, e.g. https://open.spotify.com/artist/<id>',
    /^\/artist\/[A-Za-z0-9]{22}\/?$/,
  ).optional(),
});

export const artistSchema = z.strictObject({
  name: artistName(),
  tags: tags(),
  music: musicSchema.optional(),
  links: artistLinksSchema.optional(),
});

/** content/events/<name>.yaml. Only the title is required; events with no date sort last. */
export const eventSchema = z.strictObject({
  title: text(),
  date: isoDate().optional(),
  location: text().optional(),
  description: text().optional(),
  series: slug().optional(),
  tags: tags(),
});

const listItem = z.strictObject({
  title: text(),
  year: z.number().int().min(1900).max(2100).optional(),
  detail: text().optional(),
  url: httpsUrl().optional(),
});

/**
 * A photo used outside a series, such as the home hero or the About portrait. It names its R2 folder
 * (`slug`), because it may come from a folder with no series YAML. Alt text is required: neither is decorative.
 */
export const siteImageSchema = z
  .strictObject({
    slug: slug(),
    file: fileName(),
    width: positiveInt('pixels'),
    height: positiveInt('pixels'),
    sizes: widths(),
    alt: text(),
  })
  .superRefine(checkSizes);

/** content/site.yaml: the owner's name, copy and links, and the optional home hero and About portrait. */
export const siteSchema = z.strictObject({
  name: text(),
  tagline: text().optional(),
  /** The home hero's welcome line. Without it the hero shows the name. */
  welcome: text().optional(),
  bio: text(),
  about: text(),
  email: z.email('must be an email address').refine(noTodo, todoMessage),
  social: z.array(z.strictObject({ label: text(), url: httpsUrl() })).default([]),
  exhibitions: z.array(listItem).default([]),
  press: z.array(listItem).default([]),
  copyright: text(),
  hero: siteImageSchema.optional(),
  portrait: siteImageSchema.optional(),
});

/** Front matter for markdown pages in content/pages/ (licensing). */
export const pageSchema = z.strictObject({
  title: text(),
  description: text(),
});

export type Specs = z.output<typeof specsSchema>;
export type Image = z.output<typeof imageSchema>;
export type Music = z.output<typeof musicSchema>;
export type Series = z.output<typeof seriesSchema>;
export type Gig = Extract<Series, { kind: 'gig' }>;
export type Artist = z.output<typeof artistSchema>;
export type ArtistLinks = z.output<typeof artistLinksSchema>;
export type Event = z.output<typeof eventSchema>;
export type Site = z.output<typeof siteSchema>;
export type SiteImage = z.output<typeof siteImageSchema>;
export type Page = z.output<typeof pageSchema>;
