// Loads content files the way Astro's loaders do: the same YAML parser (Astro's own helper, so
// unquoted dates become Dates exactly as in the build), front matter split off markdown.
// Fixtures under tests/fixtures/content/ are made up: the repo is public, so no real artists,
// venues or people.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseYaml } from '@astrojs/internal-helpers/yaml';
import type { LoadedEntry } from '../../../src/lib/content-links';
import { fileId } from '../../../src/lib/content-links';

export const FIXTURES = new URL('../../fixtures/content/', import.meta.url);
export const REPO_CONTENT = new URL('../../../content/', import.meta.url);

export type Raw = Record<string, unknown>;

export function readYaml(url: URL): Raw {
  return parseYaml(readFileSync(url, 'utf-8')) as Raw;
}

export function readFrontMatter(url: URL): Raw {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(url, 'utf-8'));
  if (!match) throw new Error(`${fileURLToPath(url)} has no front matter`);
  return parseYaml(match[1]) as Raw;
}

/** Every *.yaml/*.yml (or *.md) in a folder, as loader entries with the file name as id. */
export function readDir(dir: URL, kind: 'yaml' | 'md' = 'yaml'): LoadedEntry[] {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return [];
  }
  const pattern = kind === 'yaml' ? /\.ya?ml$/ : /\.md$/;
  return files
    .filter((f) => pattern.test(f))
    .sort()
    .map((f) => {
      const url = new URL(f, dir);
      return {
        id: fileId(f),
        filePath: fileURLToPath(url),
        data: kind === 'yaml' ? readYaml(url) : readFrontMatter(url),
      };
    });
}

export const fixture = (path: string) => readYaml(new URL(path, FIXTURES));
