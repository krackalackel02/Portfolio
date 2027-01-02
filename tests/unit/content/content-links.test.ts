import { describe, expect, it } from 'vitest';
import { seriesSlugsOnDisk } from '../../../config/content-loaders';
import { assertNoProblems, checkEventSeriesLinks, checkFileNames, fileId } from '../../../src/lib/content-links';
import { FIXTURES, readDir } from './fixtures';

describe('fileId', () => {
  it('is the file name without folders or extension', () => {
    expect(fileId('tidal-light.yaml')).toBe('tidal-light');
    expect(fileId('nested/dir/2026-03-12-x.yml')).toBe('2026-03-12-x');
    expect(fileId('licensing.md')).toBe('licensing');
  });
});

describe('checkFileNames', () => {
  it('passes the fixture series and events', () => {
    expect(checkFileNames(readDir(new URL('series/', FIXTURES)))).toEqual([]);
    expect(checkFileNames(readDir(new URL('events/', FIXTURES)))).toEqual([]);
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
  const events = readDir(new URL('events/', FIXTURES));

  it('passes when every linked series exists', () => {
    const slugs = readDir(new URL('series/', FIXTURES)).map((e) => e.id);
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
