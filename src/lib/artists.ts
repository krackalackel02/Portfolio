/** Artist pages, /gallery/artists/[artist] (build spec §7): every gig by one artist, newest first. */
import type { Artist, Music, Series } from './content-schema';
import { toSlug } from './slugify';
import { sortSeries } from './sort';

/** The artist's name lowercased and hyphenated, accents dropped: "Lumen Kid" -> "lumen-kid", "Øya" -> "oya". */
export const artistSlug = toSlug;

export interface ArtistGroup<T> {
  slug: string;
  /** The artist file's `name` when there is one, else the name as written on the artist's newest gig. */
  name: string;
  gigs: T[];
}

type GigLike = Pick<Series, 'kind' | 'title' | 'year'> & { artist?: string; date?: Date };

/**
 * Gigs grouped by artist slug, each group newest first, groups in name order. Series entries (and
 * gigs with no usable artist name) are skipped. Works on entry data or anything with those fields.
 */
export function groupGigsByArtist<T extends GigLike>(
  items: readonly T[],
  artists: readonly Pick<Artist, 'name'>[] = [],
): ArtistGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.kind === 'gig' && item.artist ? artistSlug(item.artist) : '';
    if (key) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()]
    .map(([slug, gigs]) => {
      const sorted = sortSeries(gigs);
      const file = findArtist(artists, slug);
      return { slug, name: file?.name ?? sorted[0].artist ?? slug, gigs: sorted };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The artist file for an artist slug, if there is one. */
export function findArtist<A extends Pick<Artist, 'name'>>(artists: readonly A[], slug: string): A | undefined {
  return artists.find((artist) => toSlug(artist.name) === slug);
}

/** The Spotify tracks for a gig: its artist file's `music`, or undefined (no file, or no music in it). */
export function musicForGig(
  gig: Pick<GigLike, 'kind' | 'artist'>,
  artists: readonly Pick<Artist, 'name' | 'music'>[],
): Music | undefined {
  if (gig.kind !== 'gig' || !gig.artist) return undefined;
  return findArtist(artists, toSlug(gig.artist))?.music;
}

/** The gigs on one artist page, newest first (empty if the slug matches no gig). */
export function gigsForArtist<T extends GigLike>(items: readonly T[], slug: string): T[] {
  return groupGigsByArtist(items).find((group) => group.slug === slug)?.gigs ?? [];
}
