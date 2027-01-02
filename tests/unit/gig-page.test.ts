import { describe, expect, it } from 'vitest';
import {
  artistHref,
  artistPageTitle,
  aspectRatio,
  bandGroups,
  gigPageTitle,
  isLandscape,
  musicJson,
  neighbourLabel,
  photoRows,
  prevNext,
  tagHref,
} from '../../src/lib/gig-page';
import { GALLERY_ENTRIES } from './gallery-fixtures';

const slugs = (pn: { prev?: { slug: string }; next?: { slug: string } }) => ({
  prev: pn.prev?.slug,
  next: pn.next?.slug,
});

describe('prevNext', () => {
  // Fixtures, oldest to newest: the-placeholders (2025-09-14), harbour-walk (2026-05-02), lumen-kid (2026-11-30).
  it('links to the next older (prev) and next newer (next) entry, in any input order', () => {
    const shuffled = [GALLERY_ENTRIES[2], GALLERY_ENTRIES[0], GALLERY_ENTRIES[1]];
    expect(slugs(prevNext(shuffled, '2026-05-02-harbour-walk'))).toEqual({
      prev: '2025-09-14-concert-the-placeholders',
      next: '2026-11-30-concert-lumen-kid',
    });
  });

  it("doesn't wrap at either end", () => {
    expect(slugs(prevNext(GALLERY_ENTRIES, '2025-09-14-concert-the-placeholders'))).toEqual({
      prev: undefined,
      next: '2026-05-02-harbour-walk',
    });
    expect(slugs(prevNext(GALLERY_ENTRIES, '2026-11-30-concert-lumen-kid'))).toEqual({
      prev: '2026-05-02-harbour-walk',
      next: undefined,
    });
  });

  it('is empty for an unknown slug or a single entry', () => {
    expect(prevNext(GALLERY_ENTRIES, 'nope')).toEqual({});
    expect(slugs(prevNext([GALLERY_ENTRIES[0]], GALLERY_ENTRIES[0].slug))).toEqual({
      prev: undefined,
      next: undefined,
    });
  });

  it('orders a dateless series by its year, like /gallery', () => {
    const entries = [
      { slug: 'a', title: 'A', year: 2026, date: new Date('2026-03-01T00:00:00Z') },
      { slug: 'b', title: 'B', year: 2026 }, // counts as 1 January 2026
      { slug: 'c', title: 'C', year: 2025, date: new Date('2025-12-31T00:00:00Z') },
    ];
    expect(slugs(prevNext(entries, 'b'))).toEqual({ prev: 'c', next: 'a' });
  });
});

const L = { width: 2400, height: 1350 };
const P = { width: 2400, height: 4266 };
const S = { width: 1600, height: 1600 };

describe('photoRows', () => {
  const kinds = (images: { width: number; height: number }[]) =>
    photoRows(images).map((row) => `${row.kind}:${row.items.map((i) => i.index).join(',')}`);

  it('gives landscapes and squares a full row', () => {
    expect(kinds([L, S, L])).toEqual(['full:0', 'full:1', 'full:2']);
  });

  it('pairs consecutive portraits, keeping the YAML order', () => {
    expect(kinds([P, P, P, P])).toEqual(['pair:0,1', 'pair:2,3']);
  });

  it('leaves a portrait alone when the next photo is a landscape or there is none', () => {
    expect(kinds([P, P, P, L, P])).toEqual(['pair:0,1', 'single:2', 'full:3', 'single:4']);
    expect(kinds([P])).toEqual(['single:0']);
  });

  it('never pairs across a landscape', () => {
    expect(kinds([P, L, P])).toEqual(['single:0', 'full:1', 'single:2']);
  });

  it('is empty with no photos, and keeps each photo object', () => {
    expect(photoRows([])).toEqual([]);
    const images = [P, P];
    expect(photoRows(images)[0].items.map((i) => i.image)).toEqual(images);
  });

  it('classifies by width and height', () => {
    expect(isLandscape(L)).toBe(true);
    expect(isLandscape(S)).toBe(true);
    expect(isLandscape(P)).toBe(false);
  });
});

describe('aspectRatio', () => {
  it('is width over height to 4 places', () => {
    expect(aspectRatio(P)).toBe(0.5626);
    expect(aspectRatio(L)).toBe(1.7778);
    expect(aspectRatio(S)).toBe(1);
  });
});

describe('musicJson', () => {
  it('has artist and title, and music only when there is some', () => {
    expect(JSON.parse(musicJson({ artist: 'lumen-kid', title: 'Lumen Kid' }))).toEqual({
      artist: 'lumen-kid',
      title: 'Lumen Kid',
    });
    const music = { tracks: [{ uri: 'spotify:track:abc', title: 'Song' }] };
    expect(JSON.parse(musicJson({ artist: 'lumen-kid', title: 'Lumen Kid', music }))).toEqual({
      artist: 'lumen-kid',
      title: 'Lumen Kid',
      music,
    });
  });

  it("escapes <, > and & so the JSON can't close its script element", () => {
    const json = musicJson({ artist: 'x', title: '</script><b>&' });
    expect(json).not.toMatch(/[<>&]/);
    expect(JSON.parse(json).title).toBe('</script><b>&');
  });
});

describe('hrefs', () => {
  it('end in a slash and encode the slug', () => {
    expect(artistHref('lumen-kid')).toBe('/gallery/artists/lumen-kid/');
    expect(artistHref('a b')).toBe('/gallery/artists/a%20b/');
    expect(tagHref('blue-light')).toBe('/gallery/?tag=blue-light');
  });
});

describe('page titles', () => {
  it('adds the date to a gig, so it differs from the artist page and repeat gigs', () => {
    const lumen = GALLERY_ENTRIES[2];
    expect(gigPageTitle(lumen)).toBe('Lumen Kid, 30 November 2026');
    expect(artistPageTitle('Lumen Kid')).toBe('Lumen Kid: all gigs');
    expect(gigPageTitle(lumen)).not.toBe(
      gigPageTitle({ ...lumen, date: new Date('2027-02-01T00:00:00Z'), year: 2027 }),
    );
  });

  it('keeps a series title as it is', () => {
    expect(gigPageTitle(GALLERY_ENTRIES[1])).toBe('Harbour Walk');
  });
});

describe('neighbourLabel', () => {
  it("uses each target's own kind in a mixed list", () => {
    // Oldest to newest: a gig, a series, a gig. From the series, both neighbours are gigs; from the
    // newest gig, the older neighbour is the series.
    const fromSeries = prevNext(GALLERY_ENTRIES, '2026-05-02-harbour-walk');
    expect(neighbourLabel('older', fromSeries.prev!)).toBe('older gig');
    expect(neighbourLabel('newer', fromSeries.next!)).toBe('newer gig');
    const fromGig = prevNext(GALLERY_ENTRIES, '2026-11-30-concert-lumen-kid');
    expect(neighbourLabel('older', fromGig.prev!)).toBe('older series');
  });
});

describe('bandGroups', () => {
  it('groups band members by role, in lineup order', () => {
    const a = { name: 'A', role: 'backing vocals' };
    const b: { name: string; role?: string } = { name: 'B' };
    const c = { name: 'C', role: 'backing vocals' };
    expect(bandGroups([a, b, c])).toEqual([{ role: 'backing vocals', members: [a, c] }, { members: [b] }]);
    expect(bandGroups([])).toEqual([]);
  });
});
