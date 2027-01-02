/** Artist pages, /gallery/artists/[artist] (build spec §7): every gig by one artist, newest first. */
import type { Artist, Music, Series } from './content-schema';
import { toSlug } from './slugify';
import { sortSeries } from './sort';

/** The artist's name lowercased and hyphenated, accents dropped: "Lumen Kid" -> "lumen-kid", "Øya" -> "oya". */
export const artistSlug = toSlug;

export type ArtistRole = 'headliner' | 'support';

export interface ArtistGroup<T> {
  slug: string;
  /**
   * The artist file's `name` when there is one, else the name as written on the artist's newest
   * headline gig, else on their newest support slot.
   */
  name: string;
  /** Every gig they headlined or supported, newest first. */
  gigs: T[];
  /** Slugs of the gigs in `gigs` where they were a support act. */
  supported: Set<string>;
}

type GigLike = Pick<Series, 'kind' | 'title' | 'year'> & {
  slug?: string;
  artist?: string;
  support?: readonly string[];
  date?: Date;
};

export interface GigArtist {
  slug: string;
  name: string;
  role: ArtistRole;
}

/**
 * Everyone on a gig's bill: the headliner (`artist`) first, then the support acts, each once (by
 * slug). Empty for a series. The gig itself stays keyed to the headliner: its title, music, folder
 * and previous/next never use the support acts, which are only extra links to artist pages.
 */
export function gigArtists(gig: Pick<GigLike, 'kind' | 'artist' | 'support'>): GigArtist[] {
  if (gig.kind !== 'gig') return [];
  const bill: GigArtist[] = [];
  const add = (name: string | undefined, role: ArtistRole) => {
    const slug = name ? toSlug(name) : '';
    if (slug && !bill.some((a) => a.slug === slug)) bill.push({ slug, name: name!, role });
  };
  add(gig.artist, 'headliner');
  for (const name of gig.support ?? []) add(name, 'support');
  return bill;
}

/**
 * Gigs grouped by artist slug, headliners and support acts alike, each group newest first, groups in
 * name order. Series entries (and names with no usable slug) are skipped. Works on entry data or
 * anything with those fields.
 */
export function groupGigsByArtist<T extends GigLike>(
  items: readonly T[],
  artists: readonly Pick<Artist, 'name'>[] = [],
): ArtistGroup<T>[] {
  const groups = new Map<string, { gigs: T[]; supported: Set<string>; headline?: string; support?: string }>();
  // Newest first, so the first spelling seen for each role is the newest one.
  for (const item of sortSeries(items)) {
    for (const { slug, name, role } of gigArtists(item)) {
      const group = groups.get(slug) ?? { gigs: [], supported: new Set<string>() };
      group.gigs.push(item);
      if (role === 'support') {
        if (item.slug) group.supported.add(item.slug);
        group.support ??= name;
      } else {
        group.headline ??= name;
      }
      groups.set(slug, group);
    }
  }
  return [...groups.entries()]
    .map(([slug, group]) => ({
      slug,
      name: findArtist(artists, slug)?.name ?? group.headline ?? group.support ?? slug,
      gigs: group.gigs,
      supported: group.supported,
    }))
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
