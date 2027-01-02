/**
 * Gallery filters (build spec §7): type, year, location, artist and tag, kept in the URL query
 * string. Pure, so the page script and the tests share it.
 */
import type { Artist, Series } from './content-schema';
import { toSlug } from './slugify';
import { sortSeries } from './sort';

export type Kind = Series['kind'];

export interface Filters {
  kind?: Kind;
  year?: number;
  location?: string;
  /** An artist slug (see artistSlug). */
  artist?: string;
  /** A tag slug (see toSlug). */
  tag?: string;
}

type Filterable = Pick<Series, 'kind' | 'year' | 'title'> & {
  date?: Date;
  location?: string;
  city?: string;
  venue?: string;
  artist?: string;
  tags?: readonly string[];
};

/** Where an entry happened: a gig's city, else its location, else its venue; a series' location. */
export function placeOf(item: Filterable): string | undefined {
  return item.kind === 'gig' ? (item.city ?? item.location ?? item.venue) : item.location;
}

export function matchesFilters(item: Filterable, filters: Filters): boolean {
  if (filters.kind && item.kind !== filters.kind) return false;
  if (filters.year !== undefined && item.year !== filters.year) return false;
  if (filters.location && placeOf(item) !== filters.location) return false;
  if (filters.artist && (item.kind !== 'gig' || !item.artist || toSlug(item.artist) !== filters.artist)) {
    return false;
  }
  if (filters.tag && !(item.tags ?? []).some((tag) => toSlug(tag) === filters.tag)) return false;
  return true;
}

export function filterSeries<T extends Filterable>(items: readonly T[], filters: Filters): T[] {
  return items.filter((item) => matchesFilters(item, filters));
}

export interface NamedOption {
  slug: string;
  name: string;
}

export interface FilterOptions {
  kinds: Kind[];
  /** Newest first. */
  years: number[];
  locations: string[];
  /** Named like the artist page (groupGigsByArtist): the artist file's name, else the newest gig's. */
  artists: NamedOption[];
  tags: NamedOption[];
}

/**
 * Reads filters from a query string (`?kind=gig&year=2026&tag=portrait`). Only values that appear
 * in `options` are kept, so a stale or hand-edited link can't produce an empty grid.
 */
export function parseFilters(params: URLSearchParams, options: FilterOptions): Filters {
  const filters: Filters = {};
  const kind = params.get('kind');
  if ((kind === 'series' || kind === 'gig') && options.kinds.includes(kind)) filters.kind = kind;
  const year = Number(params.get('year'));
  if (options.years.includes(year)) filters.year = year;
  const location = params.get('location')?.trim();
  if (location && options.locations.includes(location)) filters.location = location;
  const artist = toSlug(params.get('artist') ?? '');
  if (options.artists.some((a) => a.slug === artist)) filters.artist = artist;
  const tag = toSlug(params.get('tag') ?? '');
  if (options.tags.some((t) => t.slug === tag)) filters.tag = tag;
  return filters;
}

/** The query string for a set of filters, without the `?`. Empty when no filter is set. */
export function filtersToQuery(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.year !== undefined) params.set('year', String(filters.year));
  if (filters.location) params.set('location', filters.location);
  if (filters.artist) params.set('artist', filters.artist);
  if (filters.tag) params.set('tag', filters.tag);
  return params.toString();
}

const byName = (a: NamedOption, b: NamedOption) => a.name.localeCompare(b.name);

/** The values each filter can take, from the entries that exist, so no button leads to an empty grid. */
export function filterOptions(
  items: readonly Filterable[],
  artistFiles: readonly Pick<Artist, 'name'>[] = [],
): FilterOptions {
  const kinds = new Set<Kind>();
  const years = new Set<number>();
  const locations = new Set<string>();
  const artists = new Map<string, string>();
  const tags = new Map<string, string>();
  // Newest first, so the first name seen for a slug is the one on the newest entry.
  for (const item of sortSeries(items)) {
    kinds.add(item.kind);
    years.add(item.year);
    const place = placeOf(item);
    if (place) locations.add(place);
    if (item.kind === 'gig' && item.artist) {
      const slug = toSlug(item.artist);
      const file = artistFiles.find((artist) => toSlug(artist.name) === slug);
      if (slug && !artists.has(slug)) artists.set(slug, file?.name ?? item.artist);
    }
    for (const tag of item.tags ?? []) {
      const slug = toSlug(tag);
      if (slug && !tags.has(slug)) tags.set(slug, tag);
    }
  }
  return {
    kinds: (['series', 'gig'] as const).filter((k) => kinds.has(k)),
    years: [...years].sort((a, b) => b - a),
    locations: [...locations].sort((a, b) => a.localeCompare(b)),
    artists: [...artists].map(([slug, name]) => ({ slug, name })).sort(byName),
    tags: [...tags].map(([slug, name]) => ({ slug, name })).sort(byName),
  };
}
