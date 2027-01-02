/**
 * What a gallery cover shows (build spec §7): the cover photo, the meta line and the photo count.
 * Pure, on entry data, so /gallery, the artist pages and the tests share it.
 */
import type { Image, Series } from './content-schema';
import { formatDate, isoDay } from './dates';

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

/** "1 photo", "12 photos". */
export function photoCount(count: number): string {
  return `${count} ${count === 1 ? 'photo' : 'photos'}`;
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
