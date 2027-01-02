/**
 * Gallery filters (build spec §7): type, year, location and artist, kept in the URL query string.
 * Pure, so the page script and the tests share it.
 */
import type { Series } from './content-schema';
import { artistSlug } from './artists';

export type Kind = Series['kind'];

export interface Filters {
  kind?: Kind;
  year?: number;
  location?: string;
  /** An artist slug (see artistSlug). */
  artist?: string;
}

type Filterable = Pick<Series, 'kind' | 'year'> & { location?: string; city?: string; artist?: string };

/** Where an entry happened: a gig's city, else the series location. */
export function placeOf(item: Filterable): string | undefined {
  return item.kind === 'gig' ? (item.city ?? item.location) : item.location;
}

export function matchesFilters(item: Filterable, filters: Filters): boolean {
  if (filters.kind && item.kind !== filters.kind) return false;
  if (filters.year !== undefined && item.year !== filters.year) return false;
  if (filters.location && placeOf(item) !== filters.location) return false;
  if (filters.artist && (item.kind !== 'gig' || !item.artist || artistSlug(item.artist) !== filters.artist)) {
    return false;
  }
  return true;
}

export function filterSeries<T extends Filterable>(items: readonly T[], filters: Filters): T[] {
  return items.filter((item) => matchesFilters(item, filters));
}

/** Reads filters from a query string (`?kind=gig&year=2026`). Unknown or malformed values are ignored. */
export function parseFilters(params: URLSearchParams): Filters {
  const filters: Filters = {};
  const kind = params.get('kind');
  if (kind === 'series' || kind === 'gig') filters.kind = kind;
  const year = params.get('year');
  if (year && /^\d{4}$/.test(year)) filters.year = Number(year);
  const location = params.get('location')?.trim();
  if (location) filters.location = location;
  const artist = params.get('artist')?.trim();
  if (artist) filters.artist = artistSlug(artist);
  return filters;
}

/** The query string for a set of filters, without the `?`. Empty when no filter is set. */
export function filtersToQuery(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.year !== undefined) params.set('year', String(filters.year));
  if (filters.location) params.set('location', filters.location);
  if (filters.artist) params.set('artist', filters.artist);
  return params.toString();
}

export interface FilterOptions {
  kinds: Kind[];
  /** Newest first. */
  years: number[];
  locations: string[];
  artists: { slug: string; name: string }[];
}

/** The values each filter can take, from the entries that exist, so no button leads to an empty grid. */
export function filterOptions(items: readonly Filterable[]): FilterOptions {
  const kinds = new Set<Kind>();
  const years = new Set<number>();
  const locations = new Set<string>();
  const artists = new Map<string, string>();
  for (const item of items) {
    kinds.add(item.kind);
    years.add(item.year);
    const place = placeOf(item);
    if (place) locations.add(place);
    if (item.kind === 'gig' && item.artist) {
      const slug = artistSlug(item.artist);
      if (slug && !artists.has(slug)) artists.set(slug, item.artist);
    }
  }
  return {
    kinds: (['series', 'gig'] as const).filter((k) => kinds.has(k)),
    years: [...years].sort((a, b) => b - a),
    locations: [...locations].sort((a, b) => a.localeCompare(b)),
    artists: [...artists].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
