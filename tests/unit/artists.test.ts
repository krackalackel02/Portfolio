import { describe, expect, it } from 'vitest';
import {
  artistSlug,
  findArtist,
  gigArtists,
  gigsForArtist,
  groupGigsByArtist,
  musicForGig,
} from '../../src/lib/artists';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('artistSlug', () => {
  it.each([
    ['Lumen Kid', 'lumen-kid'],
    ['The Placeholders', 'the-placeholders'],
    ['  Ünïcode  Bänd!! ', 'unicode-band'],
    ['A$AP Example', 'a-ap-example'],
    ['Artist & Friends', 'artist-friends'],
    ['Øya Kid', 'oya-kid'],
    ['Ærø Æsir', 'aero-aesir'],
    ['Straße', 'strasse'],
    ['Łódź', 'lodz'],
    ['Đorđe', 'dorde'],
    ['東京事変', ''],
  ])('%s -> %s', (name, slug) => {
    expect(artistSlug(name)).toBe(slug);
  });
});

const items = [
  { kind: 'gig' as const, title: 'Lumen Kid', artist: 'Lumen Kid', year: 2025, date: d('2025-03-01') },
  { kind: 'series' as const, title: 'Harbour Walk', year: 2026 },
  { kind: 'gig' as const, title: 'Lumen Kid again', artist: 'lumen kid', year: 2026, date: d('2026-11-30') },
  { kind: 'gig' as const, title: 'Placeholders', artist: 'The Placeholders', year: 2025, date: d('2025-09-14') },
];

describe('groupGigsByArtist', () => {
  it('groups gigs by artist slug, newest first, ignoring series', () => {
    const groups = groupGigsByArtist(items);
    expect(groups.map((g) => g.slug)).toEqual(['lumen-kid', 'the-placeholders']);
    expect(groups[0].gigs.map((g) => g.title)).toEqual(['Lumen Kid again', 'Lumen Kid']);
    expect(groups[0].name).toBe('lumen kid');
  });

  it('returns nothing for no gigs', () => {
    expect(groupGigsByArtist([{ kind: 'series' as const, title: 'x', year: 2026 }])).toEqual([]);
  });
});

describe('gigsForArtist', () => {
  it('returns the gigs for one artist page', () => {
    expect(gigsForArtist(items, 'the-placeholders').map((g) => g.title)).toEqual(['Placeholders']);
    expect(gigsForArtist(items, 'nobody')).toEqual([]);
  });
});

const artistFiles = [
  { name: 'Lumen Kid', music: { tracks: [{ uri: 'spotify:track:abc' }] } },
  { name: 'The Placeholders' },
];

describe('artist files', () => {
  it('groupGigsByArtist names a group from its artist file when there is one', () => {
    expect(groupGigsByArtist(items, artistFiles).map((g) => g.name)).toEqual(['Lumen Kid', 'The Placeholders']);
  });

  it('findArtist matches by slug', () => {
    expect(findArtist(artistFiles, 'lumen-kid')?.name).toBe('Lumen Kid');
    expect(findArtist(artistFiles, 'nobody')).toBeUndefined();
  });

  it("musicForGig returns the artist's music, or undefined", () => {
    expect(musicForGig({ kind: 'gig', artist: 'LUMEN KID' }, artistFiles)).toEqual(artistFiles[0].music);
    expect(musicForGig({ kind: 'gig', artist: 'The Placeholders' }, artistFiles)).toBeUndefined();
    expect(musicForGig({ kind: 'gig', artist: 'No File' }, artistFiles)).toBeUndefined();
    expect(musicForGig({ kind: 'series' }, artistFiles)).toBeUndefined();
  });
});

describe('support acts', () => {
  const bill = [
    {
      kind: 'gig' as const,
      slug: '2026-11-30-concert-lumen-kid',
      title: 'Lumen Kid',
      artist: 'Lumen Kid',
      support: ['Opening Act', 'lumen kid'],
      year: 2026,
      date: d('2026-11-30'),
    },
    {
      kind: 'gig' as const,
      slug: '2027-01-10-concert-opening-act',
      title: 'Opening Act',
      artist: 'Opening Act',
      year: 2027,
      date: d('2027-01-10'),
    },
  ];

  it('gigArtists lists the headliner first, then each support act once', () => {
    expect(gigArtists(bill[0])).toEqual([
      { slug: 'lumen-kid', name: 'Lumen Kid', role: 'headliner' },
      { slug: 'opening-act', name: 'Opening Act', role: 'support' },
    ]);
    expect(gigArtists({ kind: 'series' })).toEqual([]);
  });

  it('gives a support act a group with the gigs they headlined or supported, marking the supported ones', () => {
    const opening = groupGigsByArtist(bill).find((g) => g.slug === 'opening-act')!;
    expect(opening.gigs.map((g) => g.slug)).toEqual(['2027-01-10-concert-opening-act', '2026-11-30-concert-lumen-kid']);
    expect([...opening.supported]).toEqual(['2026-11-30-concert-lumen-kid']);
    expect(gigsForArtist(bill, 'opening-act')).toHaveLength(2);
  });

  it("keeps the headliner as the gig's artist: their group and music, never the support act's", () => {
    const lumen = groupGigsByArtist(bill).find((g) => g.slug === 'lumen-kid')!;
    expect(lumen.gigs.map((g) => g.slug)).toEqual(['2026-11-30-concert-lumen-kid']);
    expect(lumen.supported.size).toBe(0);
    const files = [{ name: 'Opening Act', music: { tracks: [{ uri: 'spotify:track:opener' }] } }];
    expect(musicForGig(bill[0], files)).toBeUndefined();
  });
});
