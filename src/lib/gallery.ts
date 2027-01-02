/**
 * What the gallery shows (build spec §7): every photo for the /gallery grid, and for the cover
 * index (/gallery/gigs/) the cover photo, meta line and photo count. Pure, on entry data.
 */
import { findArtist } from './artists';
import type { Artist, Image, Series } from './content-schema';
import { countLabel } from './count';
import { formatDate, isoDay } from './dates';
import { filterOptions, type FilterOptions } from './filters';
import { toSlug } from './slugify';
import { sortSeries } from './sort';

type Dated = Pick<Series, 'year' | 'title'> & { date?: Date };

type Coverable<T> = { cover?: string; images: readonly T[] };

/** The entry's `cover` photo, else its first photo. */
export function coverImage<T extends Pick<Image, 'file'>>(entry: Coverable<T>): T {
  const image = (entry.cover && entry.images.find((i) => i.file === entry.cover)) || entry.images[0];
  if (!image) throw new Error('A gallery entry needs at least one photo');
  return image;
}

type Placed = Pick<Series, 'kind'> & { venue?: string; city?: string; location?: string };

/** Where it was: a gig's "venue, city" (either may be missing), a series' location. */
export function placeLine(entry: Placed): string | undefined {
  const parts = entry.kind === 'gig' ? [entry.venue, entry.city ?? entry.location] : [entry.location];
  const line = parts.filter((part): part is string => !!part).join(', ');
  return line || undefined;
}

/** "29 November 2026 · Melkweg, Amsterdam": the date and place line the photo view's card shows. */
export function metaLine(entry: Placed & Pick<Series, 'year'> & { date?: Date }): string {
  return [coverDate(entry).label, placeLine(entry)].filter(Boolean).join(' · ');
}

/** "1 photo", "12 photos". */
export function photoCount(count: number): string {
  return countLabel(count, 'photo', 'photos');
}

/** The series or gig page, with the trailing slash its canonical URL has. */
export function galleryHref(slug: string): string {
  return `/gallery/${encodeURIComponent(slug)}/`;
}

export interface CoverDate {
  /** For `<time datetime>`: "2026-11-30", or "2026" for a dateless series. */
  datetime: string;
  /** "30 November 2026", or "2026". */
  label: string;
}

/** The entry's date for `<time>`: the day when set, else just the year. */
export function coverDate(entry: Pick<Series, 'year'> & { date?: Date }): CoverDate {
  return entry.date
    ? { datetime: isoDay(entry.date), label: formatDate(entry.date) }
    : { datetime: String(entry.year), label: String(entry.year) };
}

type BandMember = { name: string; role?: string };
type Billed = Pick<Series, 'kind'> & {
  artist?: string;
  support?: readonly string[];
  band?: readonly BandMember[];
};

export type Billing = 'headliner' | 'support' | 'band';

export interface LineupMember {
  name: string;
  slug: string;
  billing: Billing;
  /** A band member's `role`, e.g. "backing vocals". */
  role?: string;
}

/**
 * Everyone on a gig: the headliner, then the support acts, then the band, each once (by slug, first
 * billing wins). A series has none. The gig itself stays keyed to the headliner: its title, folder,
 * music and previous/next never use the others, who only get links and artist pages.
 */
export function lineup(entry: Billed): LineupMember[] {
  if (entry.kind !== 'gig' || !entry.artist) return [];
  const members: LineupMember[] = [];
  const add = (name: string, billing: Billing, role?: string) => {
    const slug = toSlug(name);
    if (slug && !members.some((m) => m.slug === slug)) members.push({ name, slug, billing, ...(role && { role }) });
  };
  add(entry.artist, 'headliner');
  for (const name of entry.support ?? []) add(name, 'support');
  for (const member of entry.band ?? []) add(member.name, 'band', member.role);
  return members;
}

/** Everyone on a gig's bill (lineup), headliner first, then the support acts and the band. A series has none. */
export function billOf(entry: Billed): string[] {
  return lineup(entry).map((member) => member.name);
}

/** Who is in a photo: its own `artists`, else the gig's headliner. A series photo has nobody by default. */
export function photoArtists(entry: Billed, image: { artists?: readonly string[] }): string[] {
  if (image.artists?.length) return [...image.artists];
  return entry.kind === 'gig' && entry.artist ? [entry.artist] : [];
}

export interface GalleryPhoto<E, I> {
  entry: E;
  image: I;
  /** The photo's index in its entry's `images` list. */
  indexInEntry: number;
  /** Names of the people in the photo (photoArtists). */
  artists: string[];
}

/**
 * Every photo on the site, for the /gallery grid: entries newest first (sortSeries), each entry's
 * photos in YAML order.
 */
export function galleryPhotos<E extends Dated & Billed & { images: readonly { artists?: readonly string[] }[] }>(
  entries: readonly E[],
): GalleryPhoto<E, E['images'][number]>[] {
  return sortSeries(entries).flatMap((entry) =>
    entry.images.map((image, indexInEntry) => ({ entry, image, indexInEntry, artists: photoArtists(entry, image) })),
  );
}

type Filterable = Parameters<typeof filterOptions>[0][number];

/**
 * The filter values for the /gallery photo grid: filterOptions() for type, year, place and tags,
 * plus every support act and everyone a photo's `artists` names, so a support act gets a button even
 * before any of their photos is tagged.
 */
export function galleryFilterOptions(
  entries: readonly (Filterable & Billed & { images: readonly { artists?: readonly string[] }[] })[],
  artistFiles: readonly Pick<Artist, 'name'>[] = [],
): FilterOptions {
  const options = filterOptions(entries, artistFiles);
  const artists = new Map(options.artists.map((a) => [a.slug, a.name]));
  for (const entry of sortSeries(entries)) {
    const names = [...billOf(entry), ...entry.images.flatMap((image) => image.artists ?? [])];
    for (const name of names) {
      const slug = toSlug(name);
      if (slug && !artists.has(slug)) artists.set(slug, findArtist(artistFiles, slug)?.name ?? name);
    }
  }
  return {
    ...options,
    artists: [...artists].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export interface FilterGroup {
  key: 'artist' | 'kind' | 'year' | 'location';
  label: string;
  values: { value: string; label: string }[];
}

const KIND_LABEL = { gig: 'gigs', series: 'series' } as const;

/** The button groups worth showing: only those with at least two values, since one can't narrow anything. */
export function filterGroups(options: FilterOptions): FilterGroup[] {
  const groups: FilterGroup[] = [
    { key: 'artist', label: 'artist', values: options.artists.map((a) => ({ value: a.slug, label: a.name })) },
    { key: 'kind', label: 'type', values: options.kinds.map((k) => ({ value: k, label: KIND_LABEL[k] })) },
    { key: 'year', label: 'year', values: options.years.map((y) => ({ value: String(y), label: String(y) })) },
    { key: 'location', label: 'place', values: options.locations.map((l) => ({ value: l, label: l })) },
  ];
  return groups.filter((group) => group.values.length > 1);
}

/** The tags worth a control: none when there's only one. */
export function filterTags(options: FilterOptions): FilterOptions['tags'] {
  return options.tags.length > 1 ? options.tags : [];
}

/** "artist or tag", "artist, year or tag": the filters a page really offers, for its description. */
export function describeFilters(options: FilterOptions): string | undefined {
  const names = [...filterGroups(options).map((g) => g.label), ...(filterTags(options).length ? ['tag'] : [])];
  if (names.length === 0) return undefined;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}
