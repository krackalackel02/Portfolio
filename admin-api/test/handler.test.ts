import { exportJWK } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleRequest } from '../src/handler';
import { ADMIN_EMAIL, ADMIN_ID, makeEnv, makeKeys, OTHER_ID, request, silent, SITE, token, type Keys } from './helpers';

let keys: Keys;
beforeAll(async () => {
  keys = await makeKeys();
});

const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

describe('GET /me', () => {
  it('returns the admin user id and email', async () => {
    const { env } = makeEnv(keys.pem);
    const res = await handleRequest(request('/me', { token: await token(keys.privateKey) }), env, silent);
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ userId: ADMIN_ID, email: ADMIN_EMAIL });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('works from localhost dev when it is on the allowed list', async () => {
    const { env } = makeEnv(keys.pem);
    const t = await token(keys.privateKey, { azp: 'http://localhost:4321' });
    const res = await handleRequest(request('/me', { token: t, origin: 'http://localhost:4321' }), env, silent);
    expect(res.status).toBe(200);
  });

  it.each([
    ['missing header', async () => null, 401, 'unauthorized'],
    ['expired', async () => token(keys.privateKey, {}, { iat: 1_000, expiresIn: 60 }), 401, 'unauthorized'],
    ['wrong issuer', async () => token(keys.privateKey, { iss: 'https://x.clerk.accounts.dev' }), 401, 'unauthorized'],
    ['wrong azp', async () => token(keys.privateKey, { azp: 'https://evil.example' }), 401, 'unauthorized'],
    ['not on the allowlist', async () => token(keys.privateKey, { sub: OTHER_ID }), 403, 'forbidden'],
  ])('%s: %i with no detail', async (_name, make, status, code) => {
    const { env } = makeEnv(keys.pem);
    const log = vi.fn();
    const res = await handleRequest(request('/me', { token: await make() }), env, log);
    expect(res.status).toBe(status);
    expect(await body(res)).toEqual({ error: code });
    // CORS headers are still sent, so the admin page can read the status.
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    expect(log).toHaveBeenCalledWith('auth_failed', expect.objectContaining({ reason: expect.any(String) }));
  });

  it('never logs the token, user id or email', async () => {
    const { env } = makeEnv(keys.pem);
    const log = vi.fn();
    const t = await token(keys.privateKey, { sub: OTHER_ID });
    await handleRequest(request('/me', { token: t }), env, log);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain(t);
    expect(logged).not.toContain(OTHER_ID);
    expect(logged).not.toContain('example.com');
  });
});

describe('routing', () => {
  it('404s any other path or method for an admin', async () => {
    const { env } = makeEnv(keys.pem);
    const t = await token(keys.privateKey);
    for (const [path, method] of [
      ['/', 'GET'],
      ['/me/', 'GET'],
      ['/photos', 'GET'],
      ['/me', 'POST'],
      ['/me', 'DELETE'],
    ] as const) {
      const res = await handleRequest(request(path, { token: t, method }), env, silent);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await body(res)).toEqual({ error: 'not_found' });
    }
  });

  it('asks for auth before revealing whether a route exists', async () => {
    const { env } = makeEnv(keys.pem);
    const res = await handleRequest(request('/photos'), env, silent);
    expect(res.status).toBe(401);
  });
});

describe('CORS', () => {
  it('answers a preflight from an allowed origin', async () => {
    const { env } = makeEnv(keys.pem);
    const res = await handleRequest(request('/me', { method: 'OPTIONS' }), env, silent);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    expect(res.headers.get('Vary')).toBe('Origin');
  });

  it('403s other origins and no origin, without CORS headers', async () => {
    const { env } = makeEnv(keys.pem);
    const t = await token(keys.privateKey);
    for (const origin of ['https://evil.example', 'null', null]) {
      for (const method of ['GET', 'OPTIONS']) {
        const res = await handleRequest(request('/me', { token: t, origin, method }), env, silent);
        expect(res.status, `${method} ${origin}`).toBe(403);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
      }
    }
  });
});

describe('rate limit on failed auth', () => {
  it('turns failures into 429 once an IP passes the limit', async () => {
    const { env, rate } = makeEnv(keys.pem);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await handleRequest(request('/me', { authorization: 'Bearer nope' }), env, silent)).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    expect(rate.limit).toHaveBeenCalledWith({ key: 'ip:203.0.113.7' });
    const res = await handleRequest(request('/me', { authorization: 'Bearer nope' }), env, silent);
    expect(res.headers.get('Retry-After')).toBe('60');
    // Another IP is unaffected.
    const other = await handleRequest(
      request('/me', { authorization: 'Bearer nope', ip: '198.51.100.1' }),
      env,
      silent,
    );
    expect(other.status).toBe(401);
  });

  it('does not count successful requests', async () => {
    const { env, rate } = makeEnv(keys.pem);
    await handleRequest(request('/me', { token: await token(keys.privateKey) }), env, silent);
    expect(rate.limit).not.toHaveBeenCalled();
  });

  it('keeps the 401 if the binding throws', async () => {
    const { env } = makeEnv(keys.pem, {
      AUTH_RATE_LIMIT: { limit: () => Promise.reject(new Error('down')) } as unknown as RateLimit,
    });
    const res = await handleRequest(request('/me'), env, silent);
    expect(res.status).toBe(401);
  });
});

describe('misconfiguration fails closed', () => {
  it.each([
    ['no JWT key or JWKS URL', { CLERK_JWT_KEY: '' }],
    ['an http JWKS URL', { CLERK_JWT_KEY: '', CLERK_JWKS_URL: 'http://example-instance.clerk.accounts.dev/jwks' }],
    ['no issuer', { CLERK_ISSUER: '' }],
    ['no admins', { ADMIN_USER_IDS: ' , ' }],
    ['a bad JWT key', { CLERK_JWT_KEY: '-----BEGIN PUBLIC KEY-----\nnope\n-----END PUBLIC KEY-----' }],
  ])('%s: 500 server_error', async (_name, overrides) => {
    const { env } = makeEnv(keys.pem, overrides);
    const log = vi.fn();
    const res = await handleRequest(request('/me', { token: await token(keys.privateKey) }), env, log);
    expect(res.status).toBe(500);
    expect(await body(res)).toEqual({ error: 'server_error' });
    expect(log.mock.calls[0]?.[0]).toBe('misconfigured');
  });
});

describe('JWKS URL instead of the PEM', () => {
  const JWKS_URL = 'https://example-instance.clerk.accounts.dev/.well-known/jwks.json';

  it('verifies against the fetched key set, and caches it', async () => {
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'ins_example', alg: 'RS256', use: 'sig' };
    const fetchMock = vi.fn(async () => Response.json({ keys: [jwk] }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { env } = makeEnv('', { CLERK_JWKS_URL: JWKS_URL });
      for (let i = 0; i < 3; i++) {
        const res = await handleRequest(request('/me', { token: await token(keys.privateKey) }), env, silent);
        expect(res.status).toBe(200);
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('prefers the PEM when both are set, with no fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { env } = makeEnv(keys.pem, { CLERK_JWKS_URL: JWKS_URL });
      const res = await handleRequest(request('/me', { token: await token(keys.privateKey) }), env, silent);
      expect(res.status).toBe(200);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
