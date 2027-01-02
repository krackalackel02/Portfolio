/**
 * Astro's glob loader plus the cross-entry checks from src/lib/content-links.ts.
 *
 * Why this lives in config/, not src/: the cross-collection checks read other collections' files
 * with node:fs (a loader can't see other collections), and eslint forbids Node built-ins in src/
 * (site code). Like astro.config.ts, this only runs in Node.
 *
 * The checks run after a full load (astro sync, check, build, and dev start-up). In `astro dev`,
 * glob's file watcher re-syncs a changed file without calling this wrapper, so a broken link made
 * while the dev server runs shows up on the next restart or build, not live.
 */
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { file, glob, type Loader, type LoaderContext } from 'astro/loaders';
import {
  artistsWithoutGigs,
  assertNoProblems,
  checkArtistFileNames,
  checkEventSeriesLinks,
  checkFileNames,
  fileId,
  type LoadedEntry,
} from '../src/lib/content-links';
import { toSlug } from '../src/lib/slugify';

export const CONTENT_DIR = 'content';
export const SERIES_DIR = `${CONTENT_DIR}/series`;

const silent = { debug() {}, info() {}, warn() {}, error() {} };

/**
 * Parses one YAML file (a top-level mapping) with Astro's own YAML handling, through the public
 * `file()` loader: it hands back each top-level key as an entry, which we put back together.
 * Used for cross-collection checks here, and by the tests.
 */
export async function parseYamlFile(path: string): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  let error: string | undefined;
  const context = {
    collection: 'yaml',
    config: { root: new URL('file:///') },
    logger: { ...silent, error: (message: string) => (error = message) },
    store: { clear() {}, set: () => true },
    parseData: async ({ id, data }: { id: string; data: unknown }) => {
      result[id] = data;
      return data;
    },
  } as unknown as LoaderContext;
  await file(path).load(context);
  if (error) throw new Error(`${path}: ${error}`);
  return result;
}

async function yamlFiles(root: URL, dir: string): Promise<string[]> {
  try {
    return (await readdir(new URL(`${dir}/`, root))).filter((f) => /\.ya?ml$/.test(f));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Series slugs are the YAML file names in content/series. */
export async function seriesSlugsOnDisk(root: URL): Promise<string[]> {
  return (await yamlFiles(root, SERIES_DIR)).map(fileId);
}

/** artistSlug of everyone with an artist page: each gig's `artist`, `support` and `band`, and every photo's `artists`. */
export async function gigArtistSlugsOnDisk(root: URL): Promise<string[]> {
  const slugs: string[] = [];
  for (const name of await yamlFiles(root, SERIES_DIR)) {
    const data = await parseYamlFile(fileURLToPath(new URL(`${SERIES_DIR}/${name}`, root)));
    if (data.kind !== 'gig') continue;
    if (typeof data.artist === 'string') slugs.push(toSlug(data.artist));
    if (Array.isArray(data.support)) {
      for (const act of data.support) if (typeof act === 'string') slugs.push(toSlug(act));
    }
    if (Array.isArray(data.band)) {
      for (const member of data.band) if (typeof member?.name === 'string') slugs.push(toSlug(member.name));
    }
    if (Array.isArray(data.images)) {
      for (const image of data.images) {
        for (const name of Array.isArray(image?.artists) ? image.artists : []) {
          if (typeof name === 'string') slugs.push(toSlug(name));
        }
      }
    }
  }
  return slugs;
}

/** Extra checks for one collection: return a message per error (warnings go to context.logger). */
export type ExtraChecks = (entries: LoadedEntry[], context: LoaderContext) => string[] | Promise<string[]>;

/** Each event's `series` must be an existing content/series/<slug>.yaml. */
export const eventSeriesLinks: ExtraChecks = async (entries, context) =>
  checkEventSeriesLinks(entries, await seriesSlugsOnDisk(context.config.root));

/** Artist file names must match their `name`; an artist file no gig uses is only a warning. */
export const artistChecks: ExtraChecks = async (entries, context) => {
  for (const warning of artistsWithoutGigs(entries, await gigArtistSlugsOnDisk(context.config.root))) {
    context.logger.warn(warning);
  }
  return checkArtistFileNames(entries);
};

interface CheckedGlobOptions {
  pattern: string;
  base: string;
  extraChecks?: ExtraChecks;
}

/**
 * glob() with ids taken from the file name (never from a `slug` field, which Astro's default would
 * use and so hide a mismatch), then checks every file name and runs any extra checks.
 */
export function checkedGlob({ pattern, base, extraChecks }: CheckedGlobOptions): Loader {
  const inner = glob({ pattern, base, generateId: ({ entry }) => fileId(entry) });
  return {
    name: 'checked-glob-loader',
    load: async (context) => {
      await inner.load(context);
      const entries = context.store.values();
      const problems = checkFileNames(entries);
      if (extraChecks) problems.push(...(await extraChecks(entries, context)));
      assertNoProblems(context.collection, problems);
    },
  };
}
