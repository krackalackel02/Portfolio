import { describe, expect, it, vi } from 'vitest';
import { handleCollect, MAX_BODY_BYTES, optedOut, readCapped } from '../src/collect';
import { DAILY_WRITE_CAP } from '../src/store';
import { handleRequest } from '../src/handler';
import worker from '../src/index';
import { DEV_ORIGIN, makeEnv, MAC_CHROME_UA, NOW, pageview, post, PROD_ORIGIN } from './helpers';

const now = () => NOW;
const photoOpen = { name: 'photo_open', path: '/gallery', slug: 'lumen-kid', file: 'a.jpg' };

describe('POST /e: recording', () => {
  it('writes one data point per event and answers 204 with CORS', async () => {
    const { env, events } = makeEnv();
    const res = await handleCollect(
      post({ events: [pageview, photoOpen] }, { cf: { country: 'NL', city: 'Amsterdam', latitude: '52.37' } }),
      env,
      now,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PROD_ORIGIN);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(events.points).toHaveLength(2);
    const [pv] = events.points;
    expect(pv?.blobs?.slice(0, 2)).toEqual(['pageview', '/gallery']);
    expect(pv?.blobs?.[6]).toBe('NL');
    // Country only: the city Cloudflare sends is not stored.
    expect(pv?.blobs?.[7]).toBe('');
    expect(JSON.stringify(pv)).not.toContain('Amsterdam');
    expect(pv?.blobs?.slice(11, 14)).toEqual(['mobile', 'Safari', 'iOS']);
    expect(pv?.blobs?.[16]).toBe('portfolio.paulkallarackel.com');
    expect(pv?.doubles).toEqual([0, 390, 844, NOW]);
  });

  it('never writes the IP address or the raw user agent', async () => {
    const { env, events } = makeEnv();
    await handleCollect(post({ events: [pageview] }, { ip: '198.51.100.23' }), env, now);
    const written = JSON.stringify(events.points);
    expect(written).not.toContain('198.51.100.23');
    expect(written).not.toContain('Mozilla');
  });

  it('gives one visitor one visit ID across requests, and different visitors different IDs', async () => {
    const { env, events } = makeEnv();
    await handleCollect(post({ events: [pageview] }), env, now);
    await handleCollect(post({ events: [photoOpen] }), env, () => NOW + 60_000);
    await handleCollect(post({ events: [pageview] }, { ip: '203.0.113.99' }), env, now);
    await handleCollect(post({ events: [pageview] }, { ua: MAC_CHROME_UA }), env, now);
    await handleCollect(post({ events: [pageview] }, { origin: DEV_ORIGIN }), env, now);
    const ids = events.points.map((p) => p.indexes?.[0]);
    expect(ids[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(new Set(ids).size).toBe(4);
  });

  it('keeps one visit ID when an IPv6 visitor rotates within its /64', async () => {
    const { env, events } = makeEnv();
    await handleCollect(post({ events: [pageview] }, { ip: '2001:db8:1:2::a' }), env, now);
    await handleCollect(post({ events: [pageview] }, { ip: '2001:db8:1:2::b' }), env, now);
    expect(events.points[0]?.indexes).toEqual(events.points[1]?.indexes);
  });

  it('accepts application/json too', async () => {
    const { env, events } = makeEnv();
    expect(
      (await handleCollect(post({ events: [pageview] }, { contentType: 'application/json' }), env, now)).status,
    ).toBe(204);
    expect(events.points).toHaveLength(1);
  });
});

describe('POST /e: dropped without writing (still 204)', () => {
  it.each([
    ['Sec-GPC', { 'Sec-GPC': '1' }, 'gpc'],
    ['DNT', { DNT: '1' }, 'dnt'],
  ] as const)('honours %s', async (_name, headers, reason) => {
    const { env, events } = makeEnv();
    const onDrop = vi.fn();
    const res = await handleCollect(post({ events: [pageview] }, { headers }), env, now, onDrop);
    expect(res.status).toBe(204);
    expect(events.points).toHaveLength(0);
    expect(onDrop).toHaveBeenCalledWith(reason);
  });

  it('drops bots and empty user agents', async () => {
    const { env, events } = makeEnv();
    const onDrop = vi.fn();
    await handleCollect(
      post({ events: [pageview] }, { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }),
      env,
      now,
      onDrop,
    );
    await handleCollect(post({ events: [pageview] }, { ua: null }), env, now, onDrop);
    expect(events.points).toHaveLength(0);
    expect(onDrop).toHaveBeenCalledTimes(2);
    expect(onDrop).toHaveBeenCalledWith('bot');
  });

  it('rate-limits per network (hashed), so rotating user agents or IPv6 addresses does not help', async () => {
    const { env, events, eventLimit } = makeEnv();
    const onDrop = vi.fn();
    for (let i = 0; i < 11; i++) {
      await handleCollect(
        post({ events: [pageview] }, { ip: `2001:db8:1:2::${i + 1}`, ua: `${MAC_CHROME_UA} v${i}` }),
        env,
        now,
        onDrop,
      );
    }
    expect(events.points).toHaveLength(10);
    expect(onDrop).toHaveBeenCalledWith('rate_limited');
    const keys = [...eventLimit.counts.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^net:[0-9a-f]{16}$/);
    expect(keys[0]).not.toContain('2001');
  });

  it('stops writing once the daily cap is reached', async () => {
    const { env, events, store } = makeEnv();
    store.data.set('count:2027-01-02', String(DAILY_WRITE_CAP - 1));
    const onDrop = vi.fn();
    await handleCollect(post({ events: [pageview] }), env, now, onDrop);
    await handleCollect(post({ events: [pageview, photoOpen] }, { ip: '198.51.100.1' }), env, now, onDrop);
    expect(events.points).toHaveLength(1);
    expect(onDrop).toHaveBeenCalledWith('daily_cap');
  });
});

describe('POST /e: salt and storage', () => {
  it('stores only today’s salt, with a 48-hour expiry, and never the IP', async () => {
    const { env, store } = makeEnv();
    await handleCollect(post({ events: [pageview] }, { ip: '198.51.100.23' }), env, now);
    expect([...store.data.keys()]).toEqual(['salt:2027-01-02']);
    expect(store.puts[0]?.ttl).toBe(48 * 60 * 60);
    expect(JSON.stringify([...store.data])).not.toContain('198.51');
  });

  it('gives the same visitor a different, unlinkable ID the next day', async () => {
    const { env, events } = makeEnv();
    await handleCollect(post({ events: [pageview] }), env, now);
    await handleCollect(post({ events: [pageview] }), env, () => NOW + 24 * 60 * 60 * 1000);
    expect(events.points[0]?.indexes).not.toEqual(events.points[1]?.indexes);
  });
});

describe('POST /e: rejected', () => {
  it('403 without an allowed origin, with no CORS headers', async () => {
    const { env, events } = makeEnv();
    for (const origin of [null, 'https://evil.example', 'http://localhost:4321']) {
      const res = await handleCollect(post({ events: [pageview] }, { origin }), env, now);
      expect(res.status).toBe(403);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
    expect(events.points).toHaveLength(0);
  });

  it('allows localhost only when ALLOWED_ORIGINS includes it (local dev)', async () => {
    const { env } = makeEnv({ ALLOWED_ORIGINS: `http://localhost:4321,${PROD_ORIGIN}` });
    expect(
      (await handleCollect(post({ events: [pageview] }, { origin: 'http://localhost:4321' }), env, now)).status,
    ).toBe(204);
  });

  it('204 preflight for allowed origins, 405 for other methods', async () => {
    const { env } = makeEnv();
    const pre = await handleCollect(post(null, { method: 'OPTIONS' }), env, now);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    const get = await handleCollect(post(null, { method: 'GET' }), env, now);
    expect(get.status).toBe(405);
    expect(get.headers.get('Allow')).toBe('POST, OPTIONS');
  });

  it('415 for other content types', async () => {
    const { env } = makeEnv();
    expect(
      (
        await handleCollect(
          post({ events: [pageview] }, { contentType: 'application/x-www-form-urlencoded' }),
          env,
          now,
        )
      ).status,
    ).toBe(415);
  });

  it('413 over 4 KB, declared or streamed', async () => {
    const { env } = makeEnv();
    const big = JSON.stringify({ events: [pageview], pad: 'x'.repeat(MAX_BODY_BYTES) });
    expect((await handleCollect(post(big), env, now)).status).toBe(413);
    const streamed = new Request('https://stats.paulkallarackel.com/e', {
      method: 'POST',
      headers: { Origin: PROD_ORIGIN, 'Content-Type': 'text/plain' },
      body: new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(big));
          c.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
    streamed.headers.delete('Content-Length');
    expect((await handleCollect(streamed, env, now)).status).toBe(413);
  });

  it('400 for malformed JSON or a batch with no valid events, and writes nothing', async () => {
    const { env, events } = makeEnv();
    expect((await handleCollect(post('{not json'), env, now)).status).toBe(400);
    expect((await handleCollect(post({ events: [{ name: 'purchase', path: '/' }] }), env, now)).status).toBe(400);
    expect((await handleCollect(post([pageview]), env, now)).status).toBe(400);
    expect(events.points).toHaveLength(0);
  });

  it('writes the valid events of a batch and skips the rest', async () => {
    const { env, events } = makeEnv();
    const res = await handleCollect(post({ events: [pageview, { ...pageview, ip: '1.2.3.4' }, photoOpen] }), env, now);
    expect(res.status).toBe(204);
    expect(events.points.map((p) => p.blobs?.[0])).toEqual(['pageview', 'photo_open']);
  });
});

describe('helpers', () => {
  it('optedOut reads GPC before DNT', () => {
    expect(optedOut(new Headers({ 'Sec-GPC': '1', DNT: '1' }))).toBe('gpc');
    expect(optedOut(new Headers({ DNT: '1' }))).toBe('dnt');
    expect(optedOut(new Headers({ DNT: '0' }))).toBeNull();
  });

  it('readCapped returns empty text for no body', async () => {
    expect(await readCapped(new Request('https://x.example', { method: 'POST' }))).toBe('');
  });
});

describe('routing', () => {
  it('404 for other paths', async () => {
    const { env } = makeEnv();
    const res = await handleRequest(new Request('https://stats.paulkallarackel.com/'), env, { fetch, now });
    expect(res.status).toBe(404);
  });

  it('the default export wires the real clock and fetch', async () => {
    const { env, events } = makeEnv();
    const res = await worker.fetch(post({ events: [pageview] }) as Parameters<typeof worker.fetch>[0], env);
    expect(res.status).toBe(204);
    expect(events.points).toHaveLength(1);
  });
});
