/** Artist pages, /gallery/artists/[artist] (build spec §7): every gig by one artist, newest first. */
import type { Series } from './content-schema';
import { sortSeries } from './sort';

/** The artist's name lowercased and hyphenated, accents dropped: "Lumen Kid" -> "lumen-kid". */
export function artistSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface ArtistGroup<T> {
  slug: string;
  /** The name as written on the artist's newest gig. */
  name: string;
  gigs: T[];
}

type GigLike = Pick<Series, 'kind' | 'title' | 'year'> & { artist?: string; date?: Date };

/**
 * Gigs grouped by artist slug, each group newest first, groups in name order. Series entries (and
 * gigs with no usable artist name) are skipped. Works on entry data or anything with those fields.
 */
export function groupGigsByArtist<T extends GigLike>(items: readonly T[]): ArtistGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.kind === 'gig' && item.artist ? artistSlug(item.artist) : '';
    if (key) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()]
    .map(([slug, gigs]) => {
      const sorted = sortSeries(gigs);
      return { slug, name: sorted[0].artist ?? slug, gigs: sorted };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The gigs on one artist page, newest first (empty if the slug matches no gig). */
export function gigsForArtist<T extends GigLike>(items: readonly T[], slug: string): T[] {
  return groupGigsByArtist(items).find((group) => group.slug === slug)?.gigs ?? [];
}
