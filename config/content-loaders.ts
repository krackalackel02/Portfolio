/**
 * Astro's glob loader plus the cross-entry checks from src/lib/content-links.ts. It lives outside
 * src/ because it reads the file system (src/ is site code and can't import Node built-ins).
 */
import { readdir } from 'node:fs/promises';
import { glob, type Loader } from 'astro/loaders';
import { assertNoProblems, checkEventSeriesLinks, checkFileNames, fileId } from '../src/lib/content-links';

export const CONTENT_DIR = 'content';
export const SERIES_DIR = `${CONTENT_DIR}/series`;

/** Series slugs are the YAML file names in content/series, so this needs no other collection. */
export async function seriesSlugsOnDisk(root: URL): Promise<string[]> {
  try {
    const files = await readdir(new URL(`${SERIES_DIR}/`, root));
    return files.filter((f) => /\.ya?ml$/.test(f)).map(fileId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

interface CheckedGlobOptions {
  pattern: string;
  base: string;
  /** Also require each event's `series` to be an existing series file. */
  checkSeriesLinks?: boolean;
}

/**
 * glob() with ids taken from the file name (never from a `slug` field, which Astro's default would
 * use and so hide a mismatch), then checks every file name and, for events, every series link.
 */
export function checkedGlob({ pattern, base, checkSeriesLinks = false }: CheckedGlobOptions): Loader {
  const inner = glob({ pattern, base, generateId: ({ entry }) => fileId(entry) });
  return {
    name: 'checked-glob-loader',
    load: async (context) => {
      await inner.load(context);
      const entries = context.store.values();
      const problems = checkFileNames(entries);
      if (checkSeriesLinks) {
        problems.push(...checkEventSeriesLinks(entries, await seriesSlugsOnDisk(context.config.root)));
      }
      assertNoProblems(context.collection, problems);
    },
  };
}
