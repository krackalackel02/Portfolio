import { vi } from 'vitest';
import type { Env } from '../src/env';

export const PROD_ORIGIN = 'https://portfolio.paulkallarackel.com';
export const OWNER = 'owner@example.com';

/** Counts calls per key like the real binding, minus the per-location approximation. */
export function fakeRateLimit(limit = 3) {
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

/**
 * In-memory KV with the parts of the binding the Worker uses. `failGets` / `failPuts` make calls
 * throw, like KV does when it's down or the free daily write quota has run out.
 */
export function fakeKv(options: { failGets?: boolean; failPuts?: boolean | ((key: string) => boolean) } = {}) {
  const data = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  const fail = (key: string) =>
    typeof options.failPuts === 'function' ? options.failPuts(key) : options.failPuts === true;
  return {
    data,
    ttls,
    options,
    get: vi.fn(async (key: string) => {
      if (options.failGets) throw new Error('KV GET failed: 503');
      return data.get(key) ?? null;
    }),
    put: vi.fn(async (key: string, value: string, opts?: KVNamespacePutOptions) => {
      if (fail(key)) throw new Error('KV PUT failed: 429 Too Many Requests');
      data.set(key, value);
      ttls.set(key, opts?.expirationTtl);
    }),
  };
}

export function fakeEmail(impl?: (m: EmailMessageBuilder) => Promise<EmailSendResult>) {
  const sent: EmailMessageBuilder[] = [];
  return {
    sent,
    send: vi.fn(async (m: EmailMessageBuilder) => {
      sent.push(m);
      return impl ? impl(m) : { messageId: 'msg-1' };
    }),
  };
}

export function siteverify(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch &
    ReturnType<typeof vi.fn>;
}

export function makeEnv(overrides: Partial<Env> = {}) {
  const email = fakeEmail();
  const rate = fakeRateLimit();
  const kv = fakeKv();
  const env = {
    CONTACT_STORE: kv as unknown as KVNamespace,
    EMAIL: email as unknown as SendEmail,
    CONTACT_RATE_LIMIT: rate as unknown as RateLimit,
    CONTACT_TO_EMAIL: OWNER,
    TURNSTILE_SECRET: 'test-secret',
    ALLOWED_ORIGINS: `${PROD_ORIGIN},https://dev.portfolio.paulkallarackel.com`,
    CONTACT_FROM_EMAIL: 'no-reply@paulkallarackel.com',
    ...overrides,
  } satisfies Env as Env;
  return { env, email, rate, kv };
}

export const validBody = {
  name: 'Ada Example',
  email: 'visitor@example.com',
  type: 'Commission',
  message: 'Hello, I would like to book a shoot.',
  'cf-turnstile-response': 'token-abc',
};

export function post(
  body: unknown,
  init: { origin?: string | null; ip?: string; accept?: string; contentType?: string; path?: string } = {},
) {
  const headers = new Headers();
  if (init.origin !== null) headers.set('Origin', init.origin ?? PROD_ORIGIN);
  headers.set('Content-Type', init.contentType ?? 'application/json');
  if (init.accept) headers.set('Accept', init.accept);
  headers.set('CF-Connecting-IP', init.ip ?? '203.0.113.7');
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(`https://contact.paulkallarackel.com${init.path ?? '/send'}`, {
    method: 'POST',
    headers,
    body: payload,
  });
}
