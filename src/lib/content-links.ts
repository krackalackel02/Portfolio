/**
 * Checks that span more than one entry, which a per-entry Zod schema can't see. Pure functions:
 * config/content-loaders.ts runs them during the content sync, so a problem fails `astro build`.
 */
import { SLUG_RE } from './content-schema';
import { toSlug } from './slugify';

export interface LoadedEntry {
  /** The file name without extension (see fileId). */
  id: string;
  data: Record<string, unknown>;
  filePath?: string;
}

/** The entry id for a content file: its file name without folders or extension. */
export function fileId(entry: string): string {
  const name = entry.split('/').pop() ?? entry;
  return name.replace(/\.[^.]+$/, '');
}

const where = (entry: LoadedEntry) => entry.filePath ?? entry.id;

/** Every file name must be a valid slug, and a `slug` field, when present, must equal it. */
export function checkFileNames(entries: LoadedEntry[]): string[] {
  const problems: string[] = [];
  for (const entry of entries) {
    if (!SLUG_RE.test(entry.id)) {
      problems.push(`${where(entry)}: file name "${entry.id}" must be lowercase words joined by hyphens`);
    }
    const slug = entry.data.slug;
    if (slug !== undefined && slug !== entry.id) {
      problems.push(`${where(entry)}: slug "${String(slug)}" must match the file name "${entry.id}"`);
    }
  }
  return problems;
}

/** Every event's `series` must name an existing content/series/<slug>.yaml. */
export function checkEventSeriesLinks(events: LoadedEntry[], seriesSlugs: Iterable<string>): string[] {
  const known = new Set(seriesSlugs);
  const problems: string[] = [];
  for (const event of events) {
    const series = event.data.series;
    if (typeof series === 'string' && !known.has(series)) {
      problems.push(`${where(event)}: series "${series}" does not exist (no content/series/${series}.yaml)`);
    }
  }
  return problems;
}

/** An artist file's name must be artistSlug(name), so /gallery/artists/<slug> finds it. */
export function checkArtistFileNames(artists: LoadedEntry[]): string[] {
  return artists.flatMap((artist) => {
    const expected = toSlug(String(artist.data.name ?? ''));
    return expected && expected !== artist.id
      ? [`${where(artist)}: file name must be "${expected}.yaml" to match name "${String(artist.data.name)}"`]
      : [];
  });
}

/** Artist files that no gig uses. A warning, not an error: the file may be ready before the gig is. */
export function artistsWithoutGigs(artists: LoadedEntry[], gigArtistSlugs: Iterable<string>): string[] {
  const used = new Set(gigArtistSlugs);
  return artists
    .filter((artist) => !used.has(artist.id))
    .map((artist) => `${where(artist)}: no gig has artist "${String(artist.data.name)}"`);
}

/** Throws one error listing every problem, so the build shows them all at once. */
export function assertNoProblems(collection: string, problems: string[]): void {
  if (problems.length) {
    throw new Error(`Invalid ${collection} content:\n  - ${problems.join('\n  - ')}`);
  }
}
