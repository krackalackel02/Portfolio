import { describe, expect, it } from 'vitest';
import { artistSlug, gigsForArtist, groupGigsByArtist } from '../../src/lib/artists';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('artistSlug', () => {
  it.each([
    ['Lumen Kid', 'lumen-kid'],
    ['The Placeholders', 'the-placeholders'],
    ['  Ünïcode  Bänd!! ', 'unicode-band'],
    ['A$AP Example', 'a-ap-example'],
    ['Artist & Friends', 'artist-friends'],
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
