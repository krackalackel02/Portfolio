import { exportSPKI, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { vi } from 'vitest';
import type { Env } from '../src/env';

// Made-up values only. The keys are generated per test run (3072-bit RSA, like Clerk's), never a real Clerk key.
export const ISSUER = 'https://example-instance.clerk.accounts.dev';
export const SITE = 'https://portfolio.paulkallarackel.com';
export const ADMIN_ID = 'user_admin000example';
export const OTHER_ID = 'user_someone000else';
export const ADMIN_EMAIL = 'admin@example.com';

export interface Keys {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  pem: string;
}

export async function makeKeys(): Promise<Keys> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true, modulusLength: 3072 });
  return { privateKey, publicKey, pem: await exportSPKI(publicKey) };
}

/** A Clerk-shaped session token. Override or drop (`undefined`) any claim. */
export async function token(
  privateKey: CryptoKey,
  claims: Record<string, unknown> = {},
  options: { alg?: string; expiresIn?: number; iat?: number } = {},
): Promise<string> {
  const iat = options.iat ?? Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = {
    iss: ISSUER,
    sub: ADMIN_ID,
    azp: SITE,
    sid: 'sess_example',
    sts: 'active',
    email: ADMIN_EMAIL,
    iat,
    nbf: iat - 5,
    exp: iat + (options.expiresIn ?? 60),
    ...claims,
  };
  for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
  return new SignJWT(payload).setProtectedHeader({ alg: options.alg ?? 'RS256', kid: 'ins_example' }).sign(privateKey);
}

/** Counts calls per key like the real binding, minus the per-location approximation. */
export function fakeRateLimit(limit = 10) {
  const counts = new Map<string, number>();
  return {
    counts,
    limit: vi.fn(async ({ key }: RateLimitOptions): Promise<RateLimitOutcome> => {
      const n = counts.get(key) ?? 0;
      if (n >= limit) return { success: false };
      counts.set(key, n + 1);
      return { success: true };
    }),
  };
}

export function makeEnv(pem: string, overrides: Partial<Env> = {}) {
  const rate = fakeRateLimit();
  const env = {
    CLERK_JWT_KEY: pem,
    ADMIN_USER_IDS: `${ADMIN_ID}, user_second000example`,
    CLERK_ISSUER: ISSUER,
    ALLOWED_ORIGINS: `${SITE},http://localhost:4321`,
    AUTH_RATE_LIMIT: rate as unknown as RateLimit,
    IMAGES: {} as R2Bucket,
    ADMIN_KV: {} as KVNamespace,
    AI: {} as Ai,
    ...overrides,
  } satisfies Env;
  return { env, rate };
}

export function request(
  path: string,
  init: { token?: string | null; origin?: string | null; method?: string; ip?: string; authorization?: string } = {},
) {
  const headers = new Headers();
  if (init.origin !== null) headers.set('Origin', init.origin ?? SITE);
  if (init.authorization !== undefined) headers.set('Authorization', init.authorization);
  else if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  headers.set('CF-Connecting-IP', init.ip ?? '203.0.113.7');
  return new Request(`https://admin-api.paulkallarackel.com${path}`, { method: init.method ?? 'GET', headers });
}

export const silent = () => {};
