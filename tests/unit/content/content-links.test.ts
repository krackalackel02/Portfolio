import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gigArtistSlugsOnDisk, parseYamlFile, seriesSlugsOnDisk } from '../../../config/content-loaders';
import {
  artistsWithoutGigs,
  assertNoProblems,
  checkArtistFileNames,
  checkEventSeriesLinks,
  checkFileNames,
  fileId,
} from '../../../src/lib/content-links';
import { FIXTURES, readDir } from './fixtures';

const SERIES = await readDir(new URL('series/', FIXTURES));
const EVENTS = await readDir(new URL('events/', FIXTURES));
const ARTISTS = await readDir(new URL('artists/', FIXTURES));

describe('fileId', () => {
  it('is the file name without folders or extension', () => {
    expect(fileId('tidal-light.yaml')).toBe('tidal-light');
    expect(fileId('nested/dir/2026-03-12-x.yml')).toBe('2026-03-12-x');
    expect(fileId('licensing.md')).toBe('licensing');
  });
});

describe('checkFileNames', () => {
  it('passes the fixture series and events', () => {
    expect(checkFileNames(SERIES)).toEqual([]);
    expect(checkFileNames(EVENTS)).toEqual([]);
  });

  it('fails when slug differs from the file name', () => {
    const entry = { id: 'tidal-light', filePath: 'content/series/tidal-light.yaml', data: { slug: 'tidal-lights' } };
    expect(checkFileNames([entry])).toEqual([
      'content/series/tidal-light.yaml: slug "tidal-lights" must match the file name "tidal-light"',
    ]);
  });

  it('fails when the file name is not a slug', () => {
    expect(checkFileNames([{ id: 'Tidal Light', data: {} }])).toEqual([
      'Tidal Light: file name "Tidal Light" must be lowercase words joined by hyphens',
    ]);
  });
});

describe('checkEventSeriesLinks', () => {
  const events = EVENTS;

  it('passes when every linked series exists', () => {
    const slugs = SERIES.map((e) => e.id);
    expect(checkEventSeriesLinks(events, slugs)).toEqual([]);
  });

  it('fails on a dangling event → series link', () => {
    const problems = checkEventSeriesLinks(events, ['some-other-series']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /harbour-walk-opening\.yaml: series "2026-05-02-harbour-walk" does not exist \(no content\/series\/2026-05-02-harbour-walk\.yaml\)$/,
    );
  });

  it('ignores events with no series', () => {
    expect(checkEventSeriesLinks([{ id: 'x', data: { title: 'x' } }], [])).toEqual([]);
  });
});

describe('assertNoProblems', () => {
  it('throws one error listing every problem', () => {
    expect(() => assertNoProblems('events', ['a', 'b'])).toThrow('Invalid events content:\n  - a\n  - b');
    expect(() => assertNoProblems('events', [])).not.toThrow();
  });
});

describe('seriesSlugsOnDisk', () => {
  it('lists content/series file names under a root', async () => {
    const root = new URL('../../fixtures/content-root/', import.meta.url);
    expect(await seriesSlugsOnDisk(root)).toEqual([]);
    const fixtureRoot = new URL('../', FIXTURES);
    // tests/fixtures/ has content/series/ inside it, like the repo root.
    expect((await seriesSlugsOnDisk(fixtureRoot)).sort()).toEqual([
      '2025-09-14-concert-the-placeholders',
      '2026-05-02-harbour-walk',
      '2026-11-30-concert-lumen-kid',
    ]);
  });
});

describe('artist files', () => {
  it('file names match artistSlug(name)', () => {
    expect(checkArtistFileNames(ARTISTS)).toEqual([]);
    expect(
      checkArtistFileNames([{ id: 'lumen', filePath: 'content/artists/lumen.yaml', data: { name: 'Lumen Kid' } }]),
    ).toEqual(['content/artists/lumen.yaml: file name must be "lumen-kid.yaml" to match name "Lumen Kid"']);
  });

  it('warns about an artist file no gig uses', async () => {
    const gigArtists = await gigArtistSlugsOnDisk(new URL('../', FIXTURES));
    expect(gigArtists.sort()).toEqual(['lumen-kid', 'the-placeholders']);
    expect(artistsWithoutGigs(ARTISTS, gigArtists)).toEqual([]);
    const orphan = { id: 'nobody-yet', filePath: 'content/artists/nobody-yet.yaml', data: { name: 'Nobody Yet' } };
    expect(artistsWithoutGigs([...ARTISTS, orphan], gigArtists)).toEqual([
      'content/artists/nobody-yet.yaml: no gig has artist "Nobody Yet"',
    ]);
  });
});

describe('gigArtistSlugsOnDisk', () => {
  it('counts support acts, band members and tagged photos, so their artist files are used', async () => {
    const root = await mkdtemp(join(tmpdir(), 'gig-artists-'));
    try {
      await mkdir(join(root, 'content/series'), { recursive: true });
      await writeFile(
        join(root, 'content/series/a-gig.yaml'),
        [
          'kind: gig',
          "artist: 'Lumen Kid'",
          "support: ['Opening Act']",
          'band:',
          "  - name: 'Sam Example'",
          '    role: backing vocals',
          'images:',
          '  - file: DSC00001',
          "    artists: ['Guest Star']",
        ].join('\n'),
      );
      const slugs = await gigArtistSlugsOnDisk(pathToFileURL(`${root}/`));
      expect(slugs.sort()).toEqual(['guest-star', 'lumen-kid', 'opening-act', 'sam-example']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('parseYamlFile', () => {
  it('parses through Astro, turning unquoted dates into Dates', async () => {
    const data = await parseYamlFile(
      fileURLToPath(new URL('series/2025-09-14-concert-the-placeholders.yaml', FIXTURES)),
    );
    expect(data.date).toEqual(new Date('2025-09-14T00:00:00Z'));
    expect(data.kind).toBe('gig');
  });

  it('throws on a missing file', async () => {
    await expect(parseYamlFile('/no/such/file.yaml')).rejects.toThrow(/not found/i);
  });
});
