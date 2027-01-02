// The real content/ folder must always validate, so a bad edit fails `npm test` as well as the build.
import { describe, expect, it } from 'vitest';
import { checkArtistFileNames, checkEventSeriesLinks, checkFileNames } from '../../../src/lib/content-links';
import { artistSchema, eventSchema, pageSchema, seriesSchema, siteSchema } from '../../../src/lib/content-schema';
import { readDir, readYaml, REPO_CONTENT } from './fixtures';

const series = await readDir(new URL('series/', REPO_CONTENT));
const events = await readDir(new URL('events/', REPO_CONTENT));
const artists = await readDir(new URL('artists/', REPO_CONTENT));

describe('content/', () => {
  it('site.yaml is valid', async () => {
    expect(siteSchema.safeParse(await readYaml(new URL('site.yaml', REPO_CONTENT))).error?.issues).toBeUndefined();
  });

  it('every page in content/pages has valid front matter', async () => {
    const pages = await readDir(new URL('pages/', REPO_CONTENT), 'md');
    expect(pages.map((p) => p.id)).toContain('licensing');
    for (const page of pages) expect(pageSchema.safeParse(page.data).error?.issues).toBeUndefined();
  });

  it('every series and event is valid, with matching file names and existing links', () => {
    for (const entry of series)
      expect([entry.id, seriesSchema.safeParse(entry.data).error?.issues]).toEqual([entry.id, undefined]);
    for (const entry of events)
      expect([entry.id, eventSchema.safeParse(entry.data).error?.issues]).toEqual([entry.id, undefined]);
    for (const entry of artists) {
      expect([entry.id, artistSchema.safeParse(entry.data).error?.issues]).toEqual([entry.id, undefined]);
    }
    expect(checkFileNames([...series, ...events])).toEqual([]);
    expect(checkArtistFileNames(artists)).toEqual([]);
    expect(
      checkEventSeriesLinks(
        events,
        series.map((s) => s.id),
      ),
    ).toEqual([]);
  });
});
