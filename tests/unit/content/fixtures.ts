// Loads content files with Astro's own YAML parsing, through parseYamlFile (config/content-loaders.ts,
// built on the public `file()` loader from `astro/loaders`). So unquoted dates become Dates exactly as
// in the build, with no undeclared package import.
// Fixtures under tests/fixtures/content/ are made up: the repo is public, so no real artists,
// venues or people.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseYamlFile } from '../../../config/content-loaders';
import type { LoadedEntry } from '../../../src/lib/content-links';
import { fileId } from '../../../src/lib/content-links';

export const FIXTURES = new URL('../../fixtures/content/', import.meta.url);
export const REPO_CONTENT = new URL('../../../content/', import.meta.url);

export type Raw = Record<string, unknown>;

/** Parses a YAML file (a top-level mapping) the way Astro's content loaders do. */
export const readYaml = (url: URL): Promise<Raw> => parseYamlFile(fileURLToPath(url));

/** Parses YAML text (e.g. content.py output) by writing it to a temporary file. */
export async function parseYamlText(text: string): Promise<Raw> {
  const dir = mkdtempSync(join(tmpdir(), 'content-test-'));
  try {
    const path = join(dir, 'entry.yaml');
    writeFileSync(path, text);
    return await readYaml(pathToFileURL(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function readFrontMatter(url: URL): Promise<Raw> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(url, 'utf-8'));
  if (!match) throw new Error(`${fileURLToPath(url)} has no front matter`);
  return parseYamlText(match[1]);
}

/** Every *.yaml/*.yml (or *.md) in a folder, as loader entries with the file name as id. */
export async function readDir(dir: URL, kind: 'yaml' | 'md' = 'yaml'): Promise<LoadedEntry[]> {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return [];
  }
  const pattern = kind === 'yaml' ? /\.ya?ml$/ : /\.md$/;
  return Promise.all(
    files
      .filter((f) => pattern.test(f))
      .sort()
      .map(async (f) => {
        const url = new URL(f, dir);
        return {
          id: fileId(f),
          filePath: fileURLToPath(url),
          data: kind === 'yaml' ? await readYaml(url) : await readFrontMatter(url),
        };
      }),
  );
}

export const fixture = (path: string) => readYaml(new URL(path, FIXTURES));
