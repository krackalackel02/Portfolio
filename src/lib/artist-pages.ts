/**
 * Artist pages, /gallery/artists/<slug>/ (build spec §7, DECISIONS "Artist pages"): everyone on a gig's
 * lineup (headliner, support, band) and everyone a photo's `artists` names gets one. The page shows the
 * photos they are in (photoArtists), not whole gigs, and the gigs those photos or their billing come
 * from. Pure, on entry data.
 */
import { findArtist } from './artists';
import type { Artist, Series } from './content-schema';
import { galleryPhotos, lineup, type Billing, type GalleryPhoto } from './gallery';
import { toSlug } from './slugify';
import { sortSeries } from './sort';

type Entry = Parameters<typeof galleryPhotos>[0][number] &
  Parameters<typeof lineup>[0] &
  Pick<Series, 'slug'> & { images: readonly { artists?: readonly string[] }[] };

export interface ArtistGig<E> {
  entry: E;
  /** How they were billed, or undefined when they are only tagged in its photos. */
  billing?: Billing;
  /** A band member's role, e.g. "backing vocals". */
  role?: string;
  /** How many of the gig's photos they are in. */
  photos: number;
}

export interface ArtistPage<E extends Entry> {
  slug: string;
  /** The artist file's `name`, else the newest headline spelling, else the newest spelling anywhere. */
  name: string;
  /** Every gig they were billed on or are in a photo from, newest first. */
  gigs: ArtistGig<E>[];
  /** The photos they are in, newest gig first, YAML order within a gig. */
  photos: GalleryPhoto<E, E['images'][number]>[];
}

/** One page per artist, in name order. */
export function artistPages<E extends Entry>(
  entries: readonly E[],
  artistFiles: readonly Pick<Artist, 'name'>[] = [],
): ArtistPage<E>[] {
  const photos = galleryPhotos(entries);
  const pages = new Map<string, { headline?: string; spelling: string; gigs: ArtistGig<E>[] }>();
  const page = (slug: string, spelling: string) => {
    const found = pages.get(slug) ?? { spelling, gigs: [] };
    pages.set(slug, found);
    return found;
  };
  const gig = (found: { gigs: ArtistGig<E>[] }, entry: E) => {
    let item = found.gigs.find((g) => g.entry === entry);
    if (!item) found.gigs.push((item = { entry, photos: 0 }));
    return item;
  };
  const order = sortSeries(entries);
  // Newest first, so the first spelling seen is the newest.
  for (const entry of order) {
    for (const member of lineup(entry)) {
      const found = page(member.slug, member.name);
      if (member.billing === 'headliner') found.headline ??= member.name;
      const item = gig(found, entry);
      item.billing = member.billing;
      if (member.role) item.role = member.role;
    }
  }
  for (const photo of photos) {
    for (const name of photo.artists) {
      const slug = toSlug(name);
      if (slug) gig(page(slug, name), photo.entry).photos += 1;
    }
  }
  return [...pages.entries()]
    .map(([slug, found]) => ({
      slug,
      name: findArtist(artistFiles, slug)?.name ?? found.headline ?? found.spelling,
      gigs: found.gigs.sort((a, b) => order.indexOf(a.entry) - order.indexOf(b.entry)),
      photos: photos.filter((p) => p.artists.some((name) => toSlug(name) === slug)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What an artist page says about a gig they weren't headlining: "support", "backing vocals", "band". */
export function billingNote(gig: Pick<ArtistGig<unknown>, 'billing' | 'role'>): string | undefined {
  if (gig.billing === 'support') return 'support';
  if (gig.billing === 'band') return gig.role ?? 'band';
  return undefined;
}
