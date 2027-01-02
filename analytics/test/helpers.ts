import { vi } from 'vitest';
import type { Env } from '../src/env';

export const PROD_ORIGIN = 'https://portfolio.paulkallarackel.com';
export const DEV_ORIGIN = 'https://dev.portfolio.paulkallarackel.com';
export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
export const MAC_CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
export const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
export const NOW = Date.UTC(2027, 0, 2, 12, 0, 0);

/** Records data points like the real binding, minus the storage. */
export function fakeDataset() {
  const points: AnalyticsEngineDataPoint[] = [];
  return { points, writeDataPoint: vi.fn((p?: AnalyticsEngineDataPoint) => void points.push(p ?? {})) };
}

/** Counts calls per key like the real binding, minus the per-location approximation. */
export function fakeRateLimit(limit = 60) {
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

export function makeEnv(overrides: Partial<Env> = {}) {
  const events = fakeDataset();
  const eventLimit = fakeRateLimit();
  const dashLimit = fakeRateLimit(20);
  const env = {
    EVENTS: events as unknown as AnalyticsEngineDataset,
    EVENT_RATE_LIMIT: eventLimit as unknown as RateLimit,
    DASHBOARD_RATE_LIMIT: dashLimit as unknown as RateLimit,
    ALLOWED_ORIGINS: `${PROD_ORIGIN},${DEV_ORIGIN}`,
    ANALYTICS_DATASET: 'portfolio_analytics',
    ANALYTICS_SALT_SECRET: 'test-salt',
    DASHBOARD_PASSWORD: 'correct horse',
    CF_ACCOUNT_ID: ACCOUNT_ID,
    CF_API_TOKEN: 'test-token',
    ...overrides,
  } satisfies Env;
  return { env, events, eventLimit, dashLimit };
}

export const pageview = {
  name: 'pageview',
  path: '/gallery',
  age: 0,
  ref: 'instagram.com',
  sw: 390,
  sh: 844,
  lang: 'en-GB',
};

export function post(
  body: unknown,
  init: {
    origin?: string | null;
    ip?: string;
    ua?: string | null;
    contentType?: string;
    headers?: Record<string, string>;
    cf?: Record<string, unknown>;
    method?: string;
  } = {},
): Request {
  const headers = new Headers(init.headers);
  if (init.origin !== null) headers.set('Origin', init.origin ?? PROD_ORIGIN);
  headers.set('Content-Type', init.contentType ?? 'text/plain;charset=UTF-8');
  if (init.ua !== null) headers.set('User-Agent', init.ua ?? IPHONE_UA);
  headers.set('CF-Connecting-IP', init.ip ?? '203.0.113.7');
  const method = init.method ?? 'POST';
  const req = new Request('https://stats.paulkallarackel.com/e', {
    method,
    headers,
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  if (init.cf) Object.defineProperty(req, 'cf', { value: init.cf });
  return req;
}

export function basic(password: string, user = 'paul'): string {
  return `Basic ${btoa(`${user}:${password}`)}`;
}

export function sqlFetch(respond: (sql: string) => unknown, status = 200) {
  return vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const sql = String(init?.body ?? '');
    return new Response(JSON.stringify(respond(sql)), { status });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}
