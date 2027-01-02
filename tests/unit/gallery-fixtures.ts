/** Made-up gallery entries for the gallery tests (the repo is public: no real artists or venues). */
import { seriesSchema, type Series } from '../../src/lib/content-schema';

const photo = (file: string, alt: string, artists?: string[]) => ({
  file,
  width: 2400,
  height: 1600,
  sizes: [800, 1600, 2400],
  alt,
  ...(artists ? { artists } : {}),
});

export const GALLERY_ENTRIES: Series[] = [
  {
    kind: 'gig',
    title: 'The Placeholders',
    slug: '2025-09-14-concert-the-placeholders',
    year: 2025,
    artist: 'The Placeholders',
    // A support act with no tagged photos, for the "not tagged yet" empty state.
    support: ['Unseen Support'],
    city: 'Sampleton',
    date: '2025-09-14',
    description: 'A made-up band in a made-up town.',
    tags: ['live'],
    images: [photo('DSC00001', 'A drummer mid-hit under a single white light')],
  },
  {
    kind: 'series',
    title: 'Harbour Walk',
    slug: '2026-05-02-harbour-walk',
    year: 2026,
    location: 'Exampleport',
    description: 'A walk along an imaginary harbour.',
    tags: ['landscape'],
    cover: 'DSC00011',
    images: [photo('DSC00010', 'Boats tied up at low tide'), photo('DSC00011', 'A lighthouse against a grey sky')],
  },
  {
    kind: 'gig',
    title: 'Lumen Kid',
    slug: '2026-11-30-concert-lumen-kid',
    year: 2026,
    artist: 'Lumen Kid',
    support: ['Opening Act'],
    venue: 'The Example Hall',
    city: 'Sampleton',
    date: '2026-11-30',
    description: 'A made-up rapper, loud and lit from behind.',
    tags: ['live', 'blue light'],
    images: [
      photo('DSC00020', 'A masked rapper raises one arm into a blue spotlight'),
      photo('DSC00021', 'A singer in a cap leans into a stand microphone', ['Opening Act']),
    ],
  },
].map((entry) => seriesSchema.parse(entry));
