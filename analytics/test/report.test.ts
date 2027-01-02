import { describe, expect, it } from 'vitest';
import {
  describeEvent,
  formatDuration,
  groupVisits,
  photoStats,
  rollup,
  transitions,
  type VisitEvent,
} from '../src/report';

const row = (visit: string, at: number, event: string, extra: Record<string, string | number> = {}) => ({
  visit,
  at_ms: at,
  event,
  path: '/',
  slug: '',
  file: '',
  detail: '',
  detail2: '',
  dwell_ms: 0,
  country: 'NL',
  city: 'Amsterdam',
  device: 'mobile',
  browser: 'Safari',
  os: 'iOS',
  ...extra,
});

describe('groupVisits', () => {
  it('groups by visit, events oldest first, visits newest first', () => {
    const visits = groupVisits([
      row('a', 300, 'photo_open', { slug: 's', file: 'f.jpg' }),
      row('b', 500, 'pageview'),
      row('a', 100, 'pageview'),
      row('', 50, 'pageview'),
    ]);
    expect(visits.map((v) => v.id)).toEqual(['b', 'a']);
    expect(visits[1]?.events.map((e) => e.event)).toEqual(['pageview', 'photo_open']);
    expect(visits[1]).toMatchObject({ start: 100, end: 300, city: 'Amsterdam', device: 'mobile' });
  });

  it('caps the number of visits and tolerates odd values', () => {
    const rows = Array.from({ length: 5 }, (_, i) => row(`v${i}`, i, 'pageview'));
    expect(groupVisits(rows, 2)).toHaveLength(2);
    expect(groupVisits([{ visit: 'x', at_ms: 'nope', event: null }])[0]?.events[0]).toMatchObject({ at: 0, event: '' });
  });
});

describe('transitions', () => {
  it('counts entries and page-to-page steps, ignoring reloads', () => {
    const t = transitions([
      { visit: 'a', path: '/' },
      { visit: 'a', path: '/gallery' },
      { visit: 'a', path: '/gallery' },
      { visit: 'a', path: '/contact' },
      { visit: 'b', path: '/' },
      { visit: 'b', path: '/gallery' },
    ]);
    expect(t).toEqual([
      { from: '(entry)', to: '/', count: 2 },
      { from: '/', to: '/gallery', count: 2 },
      { from: '/gallery', to: '/contact', count: 1 },
    ]);
    expect(transitions([{ visit: 'a', path: '/' }], 0)).toEqual([]);
  });
});

describe('rollup and photoStats', () => {
  it('rollup sums per key, labelling blanks', () => {
    expect(
      rollup(
        [
          { os: 'iOS', visits: 2 },
          { os: 'iOS', visits: 3 },
          { os: '', visits: 1 },
          { os: 'Android', visits: 5 },
        ],
        'os',
        'visits',
      ),
    ).toEqual([
      ['Android', 5],
      ['iOS', 5],
      ['(unknown)', 1],
    ]);
  });

  it('photoStats joins the median dwell', () => {
    expect(
      photoStats(
        [
          { slug: 's', file: 'a.jpg', opens: 4, downloads: 1, shares: 0 },
          { slug: 's', file: 'b.jpg', opens: 1, downloads: 0, shares: 0 },
        ],
        [{ slug: 's', file: 'a.jpg', median_dwell_ms: 5300 }],
      ),
    ).toEqual([
      { slug: 's', file: 'a.jpg', opens: 4, downloads: 1, shares: 0, medianDwellMs: 5300 },
      { slug: 's', file: 'b.jpg', opens: 1, downloads: 0, shares: 0, medianDwellMs: null },
    ]);
  });
});

describe('formatting', () => {
  it('formatDuration', () => {
    expect(formatDuration(850)).toBe('850 ms');
    expect(formatDuration(12_340)).toBe('12.3 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });

  it('describeEvent covers every event', () => {
    const e = (event: string, extra: Partial<VisitEvent> = {}): VisitEvent => ({
      at: 0,
      event,
      path: '/gallery',
      slug: 'gig',
      file: 'a.jpg',
      detail: '',
      detail2: '',
      dwellMs: 0,
      ...extra,
    });
    expect(describeEvent(e('pageview', { slug: '', detail: 'instagram.com', detail2: 'ig-bio' }))).toBe(
      'view /gallery (from instagram.com) [ig-bio]',
    );
    expect(describeEvent(e('pageview', { slug: '' }))).toBe('view /gallery');
    expect(describeEvent(e('photo_open'))).toBe('open gig/a.jpg');
    expect(describeEvent(e('photo_close', { dwellMs: 4200 }))).toBe('close gig/a.jpg after 4.2 s');
    expect(describeEvent(e('download'))).toBe('download gig/a.jpg');
    expect(describeEvent(e('share', { detail: 'native' }))).toBe('share gig/a.jpg (native)');
    expect(describeEvent(e('filter', { detail: 'artist', detail2: 'Lumen Kid' }))).toBe('filter artist=Lumen Kid');
    expect(describeEvent(e('music', { detail: 'play', detail2: 'track' }))).toBe('music play track');
    expect(describeEvent(e('music', { detail: 'pause' }))).toBe('music pause');
    expect(describeEvent(e('contact', { detail: 'sent' }))).toBe('contact sent');
    expect(describeEvent(e('outbound', { detail: 'instagram.com' }))).toBe('leave to instagram.com');
    expect(describeEvent(e('mystery'))).toBe('mystery');
  });
});
