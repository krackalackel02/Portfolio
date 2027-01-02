import { describe, expect, it, vi } from 'vitest';
import { SITEVERIFY_URL, verifyTurnstile } from '../src/turnstile';
import { siteverify } from './helpers';

const HOST = 'portfolio.paulkallarackel.com';
const HOSTS = [HOST];

describe('verifyTurnstile', () => {
  it('posts secret, token and IP to Siteverify and returns ok on success', async () => {
    const fetch = siteverify({ success: true, hostname: HOST });
    const r = await verifyTurnstile({
      token: 'tok',
      secret: 'sec',
      remoteIp: '203.0.113.7',
      allowedHostnames: HOSTS,
      fetch,
    });
    expect(r).toEqual({ status: 'ok' });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SITEVERIFY_URL);
    expect(init.method).toBe('POST');
    const body = init.body as FormData;
    expect(body.get('secret')).toBe('sec');
    expect(body.get('response')).toBe('tok');
    expect(body.get('remoteip')).toBe('203.0.113.7');
  });

  it('omits remoteip when unknown', async () => {
    const fetch = siteverify({ success: true, hostname: HOST });
    await verifyTurnstile({ token: 'tok', secret: 'sec', allowedHostnames: HOSTS, fetch });
    expect(((fetch.mock.calls[0] as [string, RequestInit])[1].body as FormData).has('remoteip')).toBe(false);
  });

  it('returns the error codes when rejected', async () => {
    const r = await verifyTurnstile({
      token: 'tok',
      secret: 'sec',
      allowedHostnames: HOSTS,
      fetch: siteverify({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
    });
    expect(r).toEqual({ status: 'rejected', errorCodes: ['timeout-or-duplicate'] });
  });

  it('treats a missing success flag as rejected with no codes', async () => {
    const r = await verifyTurnstile({ token: 'tok', secret: 'sec', allowedHostnames: HOSTS, fetch: siteverify({}) });
    expect(r).toEqual({ status: 'rejected', errorCodes: [] });
  });

  it('is unavailable on an HTTP error, bad JSON or a network failure', async () => {
    expect(
      await verifyTurnstile({ token: 't', secret: 's', allowedHostnames: HOSTS, fetch: siteverify({}, 500) }),
    ).toEqual({
      status: 'unavailable',
    });
    const badJson = vi.fn(async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch;
    expect(await verifyTurnstile({ token: 't', secret: 's', allowedHostnames: HOSTS, fetch: badJson })).toEqual({
      status: 'unavailable',
    });
    const down = vi.fn(async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile({ token: 't', secret: 's', allowedHostnames: HOSTS, fetch: down })).toEqual({
      status: 'unavailable',
    });
  });

  it('rejects a successful token from another hostname, or with no hostname', async () => {
    for (const body of [{ success: true, hostname: 'evil.example' }, { success: true }]) {
      expect(
        await verifyTurnstile({ token: 't', secret: 's', allowedHostnames: HOSTS, fetch: siteverify(body) }),
      ).toEqual({
        status: 'rejected',
        errorCodes: ['hostname-mismatch'],
      });
    }
  });
});
