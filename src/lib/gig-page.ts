/**
 * The series and gig pages, /gallery/<slug>/ (build spec §7): previous and next links, the photo
 * layout's rhythm and the artist music JSON for the player. Pure, on entry data, so pages and tests
 * share it.
 */
import type { Image, Music, Series } from './content-schema';
import { coverDate } from './gallery';
import { sortSeries } from './sort';

type Dated = Pick<Series, 'slug' | 'title' | 'year'> & { date?: Date };

/**
 * The page name for `<title>`, unique per page: a gig adds its date ("Elmiene, 29 November 2026"), so it
 * never clashes with the artist page (`artistPageTitle`) or a repeat gig by the same artist. A series
 * keeps its title.
 */
export function gigPageTitle(entry: Pick<Series, 'kind' | 'title' | 'year'> & { date?: Date }): string {
  return entry.kind === 'gig' ? `${entry.title}, ${coverDate(entry).label}` : entry.title;
}

/** The artist page's name for `<title>`: "Elmiene: all gigs". */
export function artistPageTitle(name: string): string {
  return `${name}: all gigs`;
}

/** The label on a previous/next link, from the target's own kind: "older gig", "newer series". */
export function neighbourLabel(direction: 'older' | 'newer', target: Pick<Series, 'kind'>): string {
  return `${direction} ${target.kind === 'gig' ? 'gig' : 'series'}`;
}

export interface PrevNext<T> {
  /** The entry before this one in time (older). */
  prev?: T;
  /** The entry after this one in time (newer). */
  next?: T;
}

/**
 * The neighbours of `slug` in time: `prev` is the next older entry, `next` the next newer one, using
 * the same order as /gallery (sortSeries). The ends don't wrap. Both are missing for an unknown slug.
 */
export function prevNext<T extends Dated>(entries: readonly T[], slug: string): PrevNext<T> {
  const sorted = sortSeries(entries); // newest first
  const i = sorted.findIndex((entry) => entry.slug === slug);
  if (i === -1) return {};
  return { prev: sorted[i + 1], next: i > 0 ? sorted[i - 1] : undefined };
}

type Sized = Pick<Image, 'width' | 'height'>;

/** A photo row: one landscape photo across the column, or portraits side by side (one alone when unpaired). */
export interface PhotoRow<T> {
  kind: 'full' | 'pair' | 'single';
  /** The photos, each with its index in the YAML list (the `data-photo-index` hook). */
  items: { image: T; index: number }[];
}

/** Wider than tall, or square. */
export const isLandscape = (image: Sized): boolean => image.width >= image.height;

/**
 * The page's photo rhythm, in the YAML order (never reordered): a landscape (or square) photo gets a
 * full-width row, two portraits in a row share one, and a portrait with no portrait after it sits
 * alone. Deterministic: it depends only on each photo's width and height.
 */
export function photoRows<T extends Sized>(images: readonly T[]): PhotoRow<T>[] {
  const rows: PhotoRow<T>[] = [];
  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    const next = images[i + 1];
    if (isLandscape(image)) {
      rows.push({ kind: 'full', items: [{ image, index: i }] });
    } else if (next && !isLandscape(next)) {
      rows.push({
        kind: 'pair',
        items: [
          { image, index: i },
          { image: next, index: i + 1 },
        ],
      });
      i++;
    } else {
      rows.push({ kind: 'single', items: [{ image, index: i }] });
    }
  }
  return rows;
}

/** Width over height, rounded to 4 places for a CSS custom property. */
export function aspectRatio(image: Sized): number {
  return Math.round((image.width / image.height) * 10_000) / 10_000;
}

/** The data-music payload the music player reads (DECISIONS "Phase 7: Integration contract"). */
export interface PageMusic {
  /** The artist slug, e.g. "lumen-kid". */
  artist: string;
  /** The artist's display name. */
  title: string;
  /** The artist file's music, when it has some. Without it the player keeps the base music. */
  music?: Music;
}

/**
 * The JSON for `<script type="application/json" data-music>`. `<`, `>` and `&` are escaped as
 * \u003c, \u003e and \u0026, so a track title can never close the script element early.
 */
export function musicJson(payload: PageMusic): string {
  const { artist, title, music } = payload;
  return JSON.stringify(music ? { artist, title, music } : { artist, title }).replace(
    /[<>&]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** The artist page, with the trailing slash its canonical URL has. */
export function artistHref(slug: string): string {
  return `/gallery/artists/${encodeURIComponent(slug)}/`;
}

/** The /gallery link filtered to one tag (the filter reads the slug form, `toSlug`). */
export function tagHref(tagSlug: string): string {
  return `/gallery/?tag=${encodeURIComponent(tagSlug)}`;
}

/**
 * A gig's band members grouped by `role`, in lineup order, for "with A and B (backing vocals)". Members
 * with no role are grouped together.
 */
export function bandGroups<M extends { role?: string }>(members: readonly M[]): { role?: string; members: M[] }[] {
  const groups: { role?: string; members: M[] }[] = [];
  for (const member of members) {
    const group = groups.find((g) => g.role === member.role);
    if (group) group.members.push(member);
    else groups.push({ ...(member.role && { role: member.role }), members: [member] });
  }
  return groups;
}
