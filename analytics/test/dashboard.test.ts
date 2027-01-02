import { describe, expect, it } from 'vitest';
import { basicPassword, escapeHtml, handleDashboard, QUERY_FAILED_MESSAGE } from '../src/dashboard';
import { handleRequest } from '../src/handler';
import { basic, makeEnv, NOW, sqlFetch } from './helpers';

function get(query = '', headers: Record<string, string> = {}, method = 'GET') {
  return new Request(`https://stats.paulkallarackel.com/dashboard${query}`, {
    method,
    headers: { 'CF-Connecting-IP': '198.51.100.4', ...headers },
  });
}
const auth = { Authorization: basic('correct horse battery staple') };

/** Answers each dashboard query with plausible rows, picked by a fragment of its SQL. */
function fakeData(sql: string): unknown {
  const data = (rows: unknown[]) => ({ meta: [], data: rows, rows: rows.length });
  if (sql.includes('index1 AS visit, timestamp'))
    return data([
      {
        visit: 'abcdefabcdefabcd',
        at_ms: NOW,
        event: 'pageview',
        path: '/<b>x</b>',
        country: 'GB',
        device: 'desktop',
        browser: 'Firefox',
        os: 'Linux',
      },
      {
        visit: 'abcdefabcdefabcd',
        at_ms: NOW + 5000,
        event: 'photo_open',
        path: '/gallery',
        slug: 'lumen-kid',
        file: 'a.jpg',
      },
    ]);
  if (sql.includes('toStartOfDay')) return data([{ day: '2027-01-01 00:00:00', visits: 3, pageviews: 9 }]);
  if (sql.startsWith('SELECT count(DISTINCT index1) AS visits, SUM')) return data([{ visits: 12, pageviews: 40 }]);
  if (sql.includes('blob2 AS path, SUM')) return data([{ path: '/gallery', pageviews: 20, visits: 8 }]);
  if (sql.includes('AS opens')) return data([{ slug: 'lumen-kid', file: 'a.jpg', opens: 5, downloads: 2, shares: 1 }]);
  if (sql.includes('median_dwell_ms')) return data([{ slug: 'lumen-kid', file: 'a.jpg', median_dwell_ms: 6400 }]);
  if (sql.includes('AS referrer'))
    return data([
      { referrer: 'instagram.com', source: 'ig-bio', visits: 4 },
      { referrer: '', source: '', visits: 2 },
    ]);
  if (sql.includes('AS country'))
    return data([
      { country: 'NL', visits: 6 },
      { country: 'GB', visits: 2 },
    ]);
  if (sql.includes('AS device')) return data([{ device: 'mobile', browser: 'Safari', os: 'iOS', visits: 7 }]);
  if (sql.includes("IN ('filter'")) return data([{ event: 'music', detail: 'play', detail2: 'track', count: 3 }]);
  if (sql.includes('index1 AS visit, double4'))
    return data([
      { visit: 'a', path: '/' },
      { visit: 'a', path: '/gallery' },
    ]);
  return data([]);
}

describe('GET /dashboard: auth', () => {
  it('401 with a Basic challenge when no or a wrong password is sent, and queries nothing', async () => {
    const { env } = makeEnv();
    const f = sqlFetch(fakeData);
    for (const headers of [
      {} as Record<string, string>,
      { Authorization: basic('wrong') },
      { Authorization: 'Bearer x' },
      { Authorization: 'Basic !!!' },
    ]) {
      const res = await handleDashboard(get('', headers), env, { now: () => NOW, fetch: f });
      expect(res.status).toBe(401);
      expect(res.headers.get('WWW-Authenticate')).toMatch(/^Basic realm=/);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('429 after too many requests from one network, keyed by a salted hash not the IP', async () => {
    const { env, dashLimit } = makeEnv();
    const f = sqlFetch(fakeData);
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await handleDashboard(get(), env, { now: () => NOW, fetch: f })).status;
    expect(last).toBe(429);
    const [key] = [...dashLimit.counts.keys()];
    expect(key).toMatch(/^dash:[0-9a-f]{16}$/);
    expect(key).not.toContain('198.51');
  });

  it('503 when the password is missing or shorter than 20 characters, and never opens', async () => {
    for (const DASHBOARD_PASSWORD of ['', 'short password']) {
      const { env } = makeEnv({ DASHBOARD_PASSWORD });
      const f = sqlFetch(fakeData);
      const res = await handleDashboard(get('', { Authorization: basic(DASHBOARD_PASSWORD) }), env, {
        now: () => NOW,
        fetch: f,
      });
      expect(res.status).toBe(503);
      expect(f).not.toHaveBeenCalled();
    }
  });

  it('counts an IPv6 /64 as one network', async () => {
    const { env, dashLimit } = makeEnv();
    for (const ip of ['2001:db8:1:2::a', '2001:db8:1:2::b']) {
      await handleDashboard(get('', { 'CF-Connecting-IP': ip }), env, { now: () => NOW, fetch: sqlFetch(fakeData) });
    }
    expect(dashLimit.counts.size).toBe(1);
  });

  it('503 after sign-in when the SQL API secrets are missing', async () => {
    const { env } = makeEnv({ CF_API_TOKEN: '' });
    expect((await handleDashboard(get('', auth), env, { now: () => NOW, fetch: sqlFetch(fakeData) })).status).toBe(503);
  });

  it('405 for other methods', async () => {
    const { env } = makeEnv();
    expect(
      (await handleDashboard(get('', auth, 'POST'), env, { now: () => NOW, fetch: sqlFetch(fakeData) })).status,
    ).toBe(405);
  });
});

describe('GET /dashboard: content', () => {
  it('renders every section, escaped, with strict headers', async () => {
    const { env } = makeEnv();
    const f = sqlFetch(fakeData);
    const res = await handleRequest(get('?days=30', auth), env, { fetch: f, now: () => NOW });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    const html = await res.text();
    for (const text of [
      'Portfolio analytics',
      'Visits and pageviews by day',
      'Top pages',
      'Referrers and sources',
      'Top photos',
      'Devices',
      'Browsers',
      'Operating systems',
      'Visits by country',
      'Where visits come from',
      'Page flow',
      'Most common page-to-page steps',
      'Most popular photos',
      'Visits over time',
      'Recent visits',
      'lumen-kid/a.jpg',
      '6.4 s',
      'instagram.com',
      '(direct)',
      'Netherlands',
      'United Kingdom',
      'Safari',
      'https://gallery.paulkallarackel.com/lumen-kid/a-800.webp',
      '(entry)',
      'open lumen-kid/a.jpg',
    ]) {
      expect(html, text).toContain(text);
    }
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
    expect(html).not.toContain('<script');
    expect(html).toContain('href="/dashboard?days=30" aria-current="page"');
    expect(html).not.toMatch(/\bcity\b/i);
    expect(res.headers.get('Content-Security-Policy')).toContain('img-src https://gallery.paulkallarackel.com;');
    expect(f).toHaveBeenCalledTimes(11);
    for (const call of f.mock.calls) expect(String((call[1] as RequestInit).body)).toContain("INTERVAL '30' DAY");
  });

  it('filters by an allowed site and ignores unknown ones', async () => {
    const { env } = makeEnv();
    const f = sqlFetch(fakeData);
    await handleDashboard(get('?site=dev.portfolio.paulkallarackel.com', auth), env, { now: () => NOW, fetch: f });
    expect(String((f.mock.calls[0]?.[1] as RequestInit).body)).toContain(
      "blob17 = 'dev.portfolio.paulkallarackel.com'",
    );
    const g = sqlFetch(fakeData);
    await handleDashboard(get('?site=evil.example&days=bogus', auth), env, { now: () => NOW, fetch: g });
    const body = String((g.mock.calls[0]?.[1] as RequestInit).body);
    expect(body).not.toContain('blob17');
    expect(body).toContain("INTERVAL '7' DAY");
  });

  it('shows one visit with ?visit=', async () => {
    const { env } = makeEnv();
    const f = sqlFetch(fakeData);
    const res = await handleDashboard(get('?visit=abcdefabcdefabcd&site=portfolio.paulkallarackel.com', auth), env, {
      now: () => NOW,
      fetch: f,
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<h1>Visit</h1>');
    expect(html).toContain('open lumen-kid/a.jpg');
    expect(html).toContain('Back to the overview');
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((f.mock.calls[0]?.[1] as RequestInit).body)).toContain("index1 = 'abcdefabcdefabcd'");
  });

  it('says so when a visit has no events', async () => {
    const { env } = makeEnv();
    const res = await handleDashboard(get('?visit=0000000000000000', auth), env, {
      now: () => NOW,
      fetch: sqlFetch(() => ({ data: [] })),
    });
    expect(await res.text()).toContain('No events for this visit');
  });

  it('renders empty states', async () => {
    const { env } = makeEnv();
    const html = await (
      await handleDashboard(get('', auth), env, { now: () => NOW, fetch: sqlFetch(() => ({ data: [] })) })
    ).text();
    expect(html).toContain('No data yet.');
    expect(html).toContain('No visits in this range.');
  });

  it('502 with a fixed message when the SQL API fails', async () => {
    const { env } = makeEnv();
    const res = await handleDashboard(get('', auth), env, {
      now: () => NOW,
      fetch: sqlFetch(() => ({ errors: [] }), 500),
    });
    expect(res.status).toBe(502);
    const html = await res.text();
    expect(html).toContain(QUERY_FAILED_MESSAGE);
    expect(html).not.toContain('SQL API returned');
  });

  it('502 when CF_ACCOUNT_ID is malformed', async () => {
    const { env } = makeEnv({ CF_ACCOUNT_ID: 'nope' });
    expect((await handleDashboard(get('', auth), env, { now: () => NOW, fetch: sqlFetch(fakeData) })).status).toBe(502);
  });

  it('502 with the same fixed message for non-Error failures', async () => {
    const { env } = makeEnv();
    const res = await handleDashboard(get('', auth), env, {
      now: () => NOW,
      fetch: (async () => {
        throw 'boom';
      }) as unknown as typeof fetch,
    });
    expect(await res.text()).toContain(QUERY_FAILED_MESSAGE);
  });
});

describe('helpers', () => {
  it('basicPassword takes everything after the first colon', () => {
    expect(basicPassword(basic('pa:ss'))).toBe('pa:ss');
    expect(basicPassword(`Basic ${btoa('nocolon')}`)).toBeNull();
    expect(basicPassword(null)).toBeNull();
    expect(basicPassword('Basic ====')).toBeNull();
  });

  it('escapeHtml', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(escapeHtml(null)).toBe('');
  });
});
