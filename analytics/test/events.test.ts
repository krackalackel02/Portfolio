import { describe, expect, it } from 'vitest';
import { EVENT_NAMES, MAX_AGE_MS, MAX_DWELL_MS, MAX_EVENTS_PER_BATCH, parseBatch, parseEvent } from '../src/events';

const photo = { slug: '2026-11-30-concert-lumen-kid', file: 'DSC02597-Edit.jpg' };

function ok(raw: unknown) {
  const r = parseEvent(raw);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
function err(raw: unknown) {
  const r = parseEvent(raw);
  return r.ok ? 'ok' : r.error;
}

describe('parseEvent: accepted events', () => {
  it('pageview with every optional field', () => {
    expect(
      ok({
        name: 'pageview',
        path: '/gallery/gigs',
        age: 50,
        ref: 'instagram.com',
        src: 'ig-bio',
        sw: 390,
        sh: 844,
        lang: 'nl-NL',
      }),
    ).toMatchObject({
      name: 'pageview',
      path: '/gallery/gigs',
      age: 50,
      detail: 'instagram.com',
      detail2: 'ig-bio',
      screenW: 390,
      screenH: 844,
      lang: 'nl-NL',
    });
  });

  it('pageview with only name and path, age defaults to 0', () => {
    expect(ok({ name: 'pageview', path: '/' })).toMatchObject({
      age: 0,
      detail: '',
      detail2: '',
      screenW: 0,
      lang: '',
    });
  });

  it('photo events carry slug and file', () => {
    for (const name of ['photo_open', 'download'] as const) {
      expect(ok({ name, path: '/gallery', ...photo })).toMatchObject({ name, ...photo });
    }
    expect(ok({ name: 'photo_close', path: '/gallery', ...photo, dwell: 4200 })).toMatchObject({ dwellMs: 4200 });
    expect(ok({ name: 'share', path: '/gallery', ...photo, method: 'copy' })).toMatchObject({ detail: 'copy' });
  });

  it('filter, music, contact and outbound map to detail fields', () => {
    expect(ok({ name: 'filter', path: '/gallery', key: 'artist', value: 'Lumen Kid' })).toMatchObject({
      detail: 'artist',
      detail2: 'Lumen Kid',
    });
    expect(ok({ name: 'music', path: '/', action: 'play', kind: 'track' })).toMatchObject({
      detail: 'play',
      detail2: 'track',
    });
    expect(ok({ name: 'music', path: '/', action: 'next' })).toMatchObject({ detail: 'next', detail2: '' });
    expect(ok({ name: 'contact', path: '/contact', status: 'sent' })).toMatchObject({ detail: 'sent' });
    expect(ok({ name: 'outbound', path: '/', host: 'open.spotify.com' })).toMatchObject({ detail: 'open.spotify.com' });
  });

  it('accepts RFC 3986 path characters', () => {
    expect(ok({ name: 'pageview', path: '/a(b)/c,d;e=f:g@h!$&*+%27' }).path).toBe('/a(b)/c,d;e=f:g@h!$&*+%27');
  });

  it('clamps age and dwell', () => {
    expect(ok({ name: 'pageview', path: '/', age: MAX_AGE_MS * 10 }).age).toBe(MAX_AGE_MS);
    expect(ok({ name: 'photo_close', path: '/', ...photo, dwell: MAX_DWELL_MS + 1 }).dwellMs).toBe(MAX_DWELL_MS);
  });
});

describe('parseEvent: rejected events', () => {
  it('rejects non-objects and unknown names', () => {
    expect(err(null)).toBe('not_object');
    expect(err([])).toBe('not_object');
    expect(err('pageview')).toBe('not_object');
    expect(err({ name: 'purchase', path: '/' })).toBe('unknown_event');
    expect(err({ path: '/' })).toBe('unknown_event');
  });

  it('rejects unknown fields, even ones valid on another event', () => {
    expect(err({ name: 'pageview', path: '/', ip: '1.2.3.4' })).toBe('unknown_field:ip');
    expect(err({ name: 'pageview', path: '/', slug: 'a' })).toBe('unknown_field:slug');
  });

  it('rejects missing required fields', () => {
    expect(err({ name: 'photo_open', path: '/', slug: 'a' })).toBe('missing:file');
    expect(err({ name: 'photo_close', path: '/', ...photo })).toBe('missing:dwell');
    expect(err({ name: 'contact', path: '/' })).toBe('missing:status');
  });

  it('rejects bad paths and ages', () => {
    for (const path of ['gallery', '/a?b=1', '/a#x', '/<script>', "/it's", `/${'a'.repeat(200)}`, 5]) {
      expect(err({ name: 'pageview', path })).toBe('bad:path');
    }
    expect(err({ name: 'pageview', path: '/', age: -1 })).toBe('bad:age');
    expect(err({ name: 'pageview', path: '/', age: 1.5 })).toBe('bad:age');
  });

  it('rejects bad values per field', () => {
    expect(err({ name: 'pageview', path: '/', ref: 'https://instagram.com/x' })).toBe('bad:ref');
    expect(err({ name: 'pageview', path: '/', src: 'Has Spaces' })).toBe('bad:src');
    expect(err({ name: 'pageview', path: '/', sw: 99999 })).toBe('bad:sw');
    expect(err({ name: 'pageview', path: '/', sh: '844' })).toBe('bad:sh');
    expect(err({ name: 'pageview', path: '/', lang: 'english please' })).toBe('bad:lang');
    expect(err({ name: 'photo_open', path: '/', slug: 'Bad Slug', file: 'a.jpg' })).toBe('bad:slug');
    expect(err({ name: 'photo_open', path: '/', slug: 'ok', file: '../etc/passwd' })).toBe('bad:file');
    expect(err({ name: 'photo_close', path: '/', ...photo, dwell: -5 })).toBe('bad:dwell');
    expect(err({ name: 'share', path: '/', ...photo, method: 'email' })).toBe('bad:method');
    expect(err({ name: 'filter', path: '/', key: 'Artist!', value: 'x' })).toBe('bad:key');
    expect(err({ name: 'filter', path: '/', key: 'artist', value: "x' OR 1=1" })).toBe('bad:value');
    expect(err({ name: 'music', path: '/', action: 'rewind' })).toBe('bad:action');
    expect(err({ name: 'music', path: '/', action: 'play', kind: 'podcast' })).toBe('bad:kind');
    expect(err({ name: 'contact', path: '/', status: 'maybe' })).toBe('bad:status');
    expect(err({ name: 'outbound', path: '/', host: 'not a host' })).toBe('bad:host');
    expect(err({ name: 'outbound', path: '/', host: 'a..b' })).toBe('bad:host');
    expect(err({ name: 'outbound', path: '/', host: '-x.com' })).toBe('bad:host');
    expect(err({ name: 'filter', path: '/', key: 'genre', value: 'Drum <b>' })).toBe('bad:value');
  });
});

describe('parseBatch', () => {
  const pv = { name: 'pageview', path: '/' };

  it('accepts 1 to MAX events', () => {
    const r = parseBatch({ events: Array(MAX_EVENTS_PER_BATCH).fill(pv) });
    expect(r.ok && r.value.events).toHaveLength(MAX_EVENTS_PER_BATCH);
  });

  it('skips invalid events and keeps the valid ones', () => {
    const r = parseBatch({
      events: [
        pv,
        { name: 'nope', path: '/' },
        { ...pv, stray: 1 },
        { name: 'outbound', path: '/', host: 'a..b' },
        { name: 'outbound', path: '/', host: '-x.com' },
        { name: 'filter', path: '/gallery', key: 'genre', value: 'Drum & Bass' },
        'not an object',
      ],
    });
    expect(r.ok && r.value.skipped).toBe(5);
    expect(r.ok && r.value.events.map((e) => e.name)).toEqual(['pageview', 'filter']);
  });

  it('rejects bad envelopes', () => {
    expect(parseBatch(null)).toMatchObject({ ok: false, error: 'not_object' });
    expect(parseBatch([pv])).toMatchObject({ ok: false, error: 'not_object' });
    expect(parseBatch({ events: [] })).toMatchObject({ ok: false, error: 'no_events' });
    expect(parseBatch({ events: pv })).toMatchObject({ ok: false, error: 'no_events' });
    expect(parseBatch({ events: [pv], extra: 1 })).toMatchObject({ ok: false, error: 'unknown_field' });
    expect(parseBatch({ events: Array(MAX_EVENTS_PER_BATCH + 1).fill(pv) })).toMatchObject({
      ok: false,
      error: 'too_many_events',
    });
  });

  it('lists exactly the nine agreed events', () => {
    expect([...EVENT_NAMES].sort()).toEqual([
      'contact',
      'download',
      'filter',
      'music',
      'outbound',
      'pageview',
      'photo_close',
      'photo_open',
      'share',
    ]);
  });
});
