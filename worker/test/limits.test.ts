// Daily limits, the global cap, fail-closed KV and the order of the cheap checks.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest, type Deps } from '../src/handler';
import { ATTEMPTS_PER_DAY, GLOBAL_SENT_PER_DAY, resetStoreCache, SENT_PER_DAY } from '../src/store';
import { fakeKv, fakeRateLimit, makeEnv, post, siteverify, validBody } from './helpers';

const NOON = Date.UTC(2027, 0, 2, 12, 0, 0);
const noLog = () => {};

/** Siteverify that passes, and a clock fixed at noon UTC. */
function deps(overrides: Partial<Deps> = {}): Deps & { fetch: ReturnType<typeof vi.fn> } {
  return {
    fetch: siteverify({ success: true, hostname: 'portfolio.paulkallarackel.com' }),
    now: () => NOON,
    ...overrides,
  } as Deps & { fetch: ReturnType<typeof vi.fn> };
}

/** As if each message came in a new minute: the per-minute binding never trips, only the daily caps. */
function envWithoutMinuteLimit(overrides: Parameters<typeof makeEnv>[0] = {}) {
  return makeEnv({ CONTACT_RATE_LIMIT: fakeRateLimit(Infinity) as unknown as RateLimit, ...overrides });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

beforeEach(() => resetStoreCache());

describe('per-minute limit', () => {
  it('returns 429 on the 4th message in a minute, before any KV or Siteverify work', async () => {
    const { env, kv } = makeEnv();
    const d = deps();
    for (let i = 0; i < 3; i++) expect((await handleRequest(post(validBody), env, d, noLog)).status).toBe(200);
    const gets = kv.get.mock.calls.length;
    const res = await handleRequest(post(validBody), env, d, noLog);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect((await json(res)).error).toBe('rate_limited');
    expect(kv.get.mock.calls.length).toBe(gets);
    expect(d.fetch).toHaveBeenCalledTimes(3);
  });

  it('still groups IPv6 visitors by /64, for the minute limit and the daily count', async () => {
    const { env, kv } = envWithoutMinuteLimit();
    for (let i = 1; i <= SENT_PER_DAY; i++) {
      expect((await handleRequest(post(validBody, { ip: `2001:db8:1:2::${i}` }), env, deps(), noLog)).status).toBe(200);
    }
    const res = await handleRequest(post(validBody, { ip: '2001:db8:1:2:ffff:1:2:3' }), env, deps(), noLog);
    expect(res.status).toBe(429);
    expect((await json(res)).error).toBe('daily_limit');
    // One counter for the whole /64.
    expect([...kv.data.keys()].filter((k) => k.startsWith('day:'))).toHaveLength(1);
    // A different /64 is a different visitor.
    expect((await handleRequest(post(validBody, { ip: '2001:db8:1:3::1' }), env, deps(), noLog)).status).toBe(200);
  });
});

describe('daily per-visitor limit', () => {
  it('returns 429 with Retry-After until UTC midnight on the 6th message of the day', async () => {
    const { env, email } = envWithoutMinuteLimit();
    for (let i = 0; i < SENT_PER_DAY; i++) {
      expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(200);
    }
    const d = deps();
    const res = await handleRequest(post(validBody), env, d, noLog);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe(String(12 * 60 * 60));
    const body = await json(res);
    expect(body.error).toBe('daily_limit');
    expect(body.message).toMatch(/tomorrow/);
    expect(email.sent).toHaveLength(SENT_PER_DAY);
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it('starts again the next UTC day', async () => {
    const { env } = envWithoutMinuteLimit();
    for (let i = 0; i < SENT_PER_DAY; i++) await handleRequest(post(validBody), env, deps(), noLog);
    expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(429);
    const tomorrow = deps({ now: () => NOON + 24 * 60 * 60 * 1000 });
    expect((await handleRequest(post(validBody), env, tomorrow, noLog)).status).toBe(200);
  });

  it('counts only messages that were sent', async () => {
    const { env, kv } = envWithoutMinuteLimit();
    const rejected = deps({ fetch: siteverify({ success: false, 'error-codes': ['invalid-input-response'] }) });
    expect((await handleRequest(post(validBody), env, rejected, noLog)).status).toBe(403);
    expect((await handleRequest(post({ ...validBody, email: 'nope' }), env, deps(), noLog)).status).toBe(400);
    expect([...kv.data.keys()].some((k) => k.startsWith('day:'))).toBe(false);
    expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(200);
    const sent = [...kv.data.entries()].filter(([k]) => k.startsWith('day:'));
    expect(sent.map(([, v]) => v)).toEqual(['1']);
  });

  it('does not count a failed send against the visitor', async () => {
    const failing = {
      send: vi.fn(async () => {
        throw new Error('boom');
      }),
    };
    const { env, kv } = envWithoutMinuteLimit({ EMAIL: failing as unknown as SendEmail });
    expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(502);
    expect([...kv.data.keys()].some((k) => k.startsWith('day:'))).toBe(false);
  });
});

describe('daily attempt cap', () => {
  it('returns 429 after too many attempts, even when none were sent', async () => {
    const { env } = envWithoutMinuteLimit();
    const bad = deps({ fetch: siteverify({ success: false, 'error-codes': ['invalid-input-response'] }) });
    for (let i = 0; i < ATTEMPTS_PER_DAY; i++) {
      expect((await handleRequest(post(validBody), env, bad, noLog)).status).toBe(403);
    }
    const good = deps();
    const res = await handleRequest(post(validBody), env, good, noLog);
    expect(res.status).toBe(429);
    expect((await json(res)).error).toBe('daily_limit');
    expect(res.headers.get('Retry-After')).toBe(String(12 * 60 * 60));
    expect(good.fetch).not.toHaveBeenCalled();
  });

  it('does not count validation errors as attempts', async () => {
    const { env, kv } = envWithoutMinuteLimit();
    for (let i = 0; i < ATTEMPTS_PER_DAY + 2; i++) {
      await handleRequest(post({ ...validBody, message: '' }), env, deps(), noLog);
    }
    expect(kv.put).not.toHaveBeenCalled();
    expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(200);
  });
});

describe('global daily cap', () => {
  it('returns 503 with the email fallback once the day total is reached, for every visitor', async () => {
    const { env, kv, email } = envWithoutMinuteLimit();
    kv.data.set('sent:2027-01-02', String(GLOBAL_SENT_PER_DAY - 1));
    expect((await handleRequest(post(validBody, { ip: '192.0.2.1' }), env, deps(), noLog)).status).toBe(200);
    const log = vi.fn();
    const d = deps();
    const res = await handleRequest(post(validBody, { ip: '192.0.2.2' }), env, d, log);
    expect(res.status).toBe(503);
    const body = await json(res);
    expect(body.error).toBe('unavailable');
    expect(body.message).toMatch(/email/i);
    expect(email.sent).toHaveLength(1);
    expect(d.fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('global_cap');
    expect(kv.data.get('sent:2027-01-02')).toBe(String(GLOBAL_SENT_PER_DAY));
  });
});

describe('honeypot', () => {
  it('returns 200 without counting anything or touching KV', async () => {
    const { env, kv, rate, email } = makeEnv();
    for (let i = 0; i < 10; i++) {
      const res = await handleRequest(post({ ...validBody, website: 'spam' }), env, deps(), noLog);
      expect(res.status).toBe(200);
    }
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
    expect(rate.limit).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
    expect((await handleRequest(post(validBody), env, deps(), noLog)).status).toBe(200);
  });
});

describe('KV failure fails closed', () => {
  const cases: [string, Parameters<typeof fakeKv>[0], string][] = [
    ['reads fail', { failGets: true }, 'read'],
    ['all writes fail (daily write quota used up)', { failPuts: true }, 'read'],
    ['the attempt write fails', { failPuts: (k) => k.startsWith('try:') }, 'attempt'],
    ['the global reservation fails', { failPuts: (k) => k.startsWith('sent:') }, 'global'],
  ];
  for (const [label, options, op] of cases) {
    it(`returns 503 and sends nothing when ${label}`, async () => {
      const kv = fakeKv(options);
      const { env, email } = makeEnv({ CONTACT_STORE: kv as unknown as KVNamespace });
      const log = vi.fn();
      const res = await handleRequest(post(validBody), env, deps(), log);
      expect(res.status).toBe(503);
      expect((await json(res)).error).toBe('unavailable');
      expect(email.send).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith('store_failed', { op });
    });
  }

  it('still reports success when only the after-send count fails (the mail already went)', async () => {
    const kv = fakeKv({ failPuts: (k) => k.startsWith('day:') });
    const { env, email } = makeEnv({ CONTACT_STORE: kv as unknown as KVNamespace });
    const log = vi.fn();
    expect((await handleRequest(post(validBody), env, deps(), log)).status).toBe(200);
    expect(email.sent).toHaveLength(1);
    expect(log).toHaveBeenCalledWith('store_failed', { op: 'sent' });
  });

  it('returns 500 when the KV binding is missing', async () => {
    const { env, email } = makeEnv({ CONTACT_STORE: undefined as unknown as KVNamespace });
    const res = await handleRequest(post(validBody), env, deps(), noLog);
    expect(res.status).toBe(500);
    expect(email.send).not.toHaveBeenCalled();
  });
});

describe('privacy', () => {
  it('never stores a raw IP, the message or the sender in any KV key or value', async () => {
    const { env, kv } = envWithoutMinuteLimit();
    const ips = ['203.0.113.77', '2001:db8:abcd:12::5'];
    for (const ip of ips) await handleRequest(post(validBody, { ip }), env, deps(), noLog);
    const stored = [...kv.data.entries()].flat().join('\n');
    for (const needle of ['203.0.113', '2001:db8', 'abcd', 'visitor@example.com', 'Ada', 'shoot']) {
      expect(stored).not.toContain(needle);
    }
    for (const key of kv.data.keys()) {
      expect(key).toMatch(/^(salt:\d{4}-\d{2}-\d{2}|(day|try):\d{4}-\d{2}-\d{2}:[0-9a-f]{64}|sent:\d{4}-\d{2}-\d{2})$/);
    }
    for (const [key, ttl] of kv.ttls) expect(ttl).toBeLessThanOrEqual(key.startsWith('salt:') ? 48 * 3600 : 26 * 3600);
  });
});

describe('cheap rejections cost nothing', () => {
  const junk: [string, Request][] = [
    ['wrong path', post(validBody, { path: '/admin' })],
    ['wrong method', new Request('https://contact.paulkallarackel.com/send', { method: 'PUT' })],
    ['foreign origin', post(validBody, { origin: 'https://evil.example' })],
    ['wrong content type', post('hello', { contentType: 'text/plain' })],
    [
      'huge declared body',
      new Request('https://contact.paulkallarackel.com/send', {
        method: 'POST',
        headers: {
          Origin: 'https://portfolio.paulkallarackel.com',
          'Content-Type': 'application/json',
          'Content-Length': '10000000',
        },
        body: '{}',
      }),
    ],
    ['malformed JSON', post('{nope')],
    ['invalid fields', post({ ...validBody, email: '' })],
  ];
  for (const [label, req] of junk) {
    it(`rejects ${label} without KV, rate-limit, Siteverify or mail calls`, async () => {
      const { env, kv, rate, email } = makeEnv();
      const d = deps();
      const res = await handleRequest(req, env, d, noLog);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(kv.get).not.toHaveBeenCalled();
      expect(kv.put).not.toHaveBeenCalled();
      expect(rate.limit).not.toHaveBeenCalled();
      expect(d.fetch).not.toHaveBeenCalled();
      expect(email.send).not.toHaveBeenCalled();
    });
  }

  it('checks the content type before reading the body', async () => {
    const { env } = makeEnv();
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        c.enqueue(new Uint8Array(10));
      },
    });
    const req = new Request('https://contact.paulkallarackel.com/send', {
      method: 'POST',
      headers: { Origin: 'https://portfolio.paulkallarackel.com', 'Content-Type': 'text/plain' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect((await handleRequest(req, env, deps(), noLog)).status).toBe(415);
    expect(pulled).toBeLessThanOrEqual(1);
  });
});
