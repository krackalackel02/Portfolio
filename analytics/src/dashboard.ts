// GET /dashboard: Basic auth, then about ten SQL API queries rendered as one plain HTML page.
// No JavaScript, no external assets, nothing cached.
import type { Env } from './env';
import { parseAllowedOrigins } from './origin';
import {
  describeEvent,
  formatDuration,
  groupVisits,
  photoStats,
  rollup,
  transitions,
  type PhotoStats,
  type Transition,
  type Visit,
} from './report';
import {
  dailySql,
  dwellSql,
  interactionsSql,
  pageSequenceSql,
  parseHost,
  parseRange,
  parseVisit,
  placesSql,
  RANGES,
  recentEventsSql,
  sourcesSql,
  techSql,
  topPagesSql,
  topPhotosSql,
  totalsSql,
  visitEventsSql,
  type QueryScope,
} from './sql';
import { createSqlClient, type Row, type SqlClient } from './sqlapi';
import { networkKey } from './ip';
import { dailySalt } from './store';
import { networkHash, safeEqual, utcDate } from './visit';

export const DASHBOARD_PATH = '/dashboard';
/** A shorter DASHBOARD_PASSWORD leaves the dashboard switched off. */
export const MIN_PASSWORD_LENGTH = 20;
export const QUERY_FAILED_MESSAGE = 'The analytics query failed. Try again in a minute.';

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

function page(status: number, html: string, extra: Record<string, string> = {}): Response {
  return new Response(html, {
    status,
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', ...extra },
  });
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

/** The password from an `Authorization: Basic` header (any user name), or null. */
export function basicPassword(header: string | null): string | null {
  const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header ?? '');
  if (!m?.[1]) return null;
  let decoded: string;
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
  const colon = decoded.indexOf(':');
  return colon === -1 ? null : decoded.slice(colon + 1);
}

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? Math.round(x).toLocaleString('en-GB') : '0';
};

function table(caption: string, head: string[], rows: unknown[][]): string {
  const body =
    rows.length === 0
      ? `<tr><td colspan="${head.length}">No data yet.</td></tr>`
      : rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
  return `<table><caption>${escapeHtml(caption)}</caption><thead><tr>${head
    .map((h) => `<th scope="col">${escapeHtml(h)}</th>`)
    .join('')}</tr></thead><tbody>${body}</tbody></table>`;
}

function bars(caption: string, rows: Array<{ label: string; value: number }>): string {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const items = rows
    .map(
      (r) =>
        `<li><span class="l">${escapeHtml(r.label)}</span><span class="b" style="width:${Math.round(
          (r.value / max) * 100,
        )}%"></span><span class="v">${num(r.value)}</span></li>`,
    )
    .join('');
  return `<section><h2>${escapeHtml(caption)}</h2><ul class="bars">${items || '<li>No data yet.</li>'}</ul></section>`;
}

function visitLink(id: string, scope: QueryScope): string {
  const q = new URLSearchParams({ days: String(scope.days), visit: id });
  if (scope.host) q.set('site', scope.host);
  return `${DASHBOARD_PATH}?${q.toString()}`;
}

function renderVisits(visits: Visit[], scope: QueryScope): string {
  if (visits.length === 0) return '<p>No visits in this range.</p>';
  return visits
    .map((v) => {
      const when = new Date(v.start).toISOString().replace('T', ' ').slice(0, 16);
      const where = [v.city, v.country].filter(Boolean).join(', ') || 'unknown place';
      const steps = v.events.map((e) => `<li>${escapeHtml(describeEvent(e))}</li>`).join('');
      return `<details><summary><a href="${escapeHtml(visitLink(v.id, scope))}">${escapeHtml(v.id.slice(0, 8))}</a> ${escapeHtml(
        `${when} UTC, ${where}, ${v.device} ${v.browser} on ${v.os}, ${v.events.length} events, ${formatDuration(
          Math.max(0, v.end - v.start),
        )}`,
      )}</summary><ol>${steps}</ol></details>`;
    })
    .join('');
}

const STYLE = `body{font:14px/1.45 system-ui,sans-serif;margin:0 auto;max-width:72rem;padding:1rem;color:#111;background:#fff}
@media (prefers-color-scheme:dark){body{color:#eee;background:#111}a{color:#9cf}}
h1{font-size:1.4rem}h2{font-size:1.05rem;margin-top:2rem}table{border-collapse:collapse;width:100%;margin:1rem 0}
caption{text-align:left;font-weight:600;padding:.25rem 0}th,td{text-align:left;padding:.25rem .5rem;border-bottom:1px solid #8884}
.grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(20rem,1fr))}.bars{list-style:none;padding:0}
.bars li{display:grid;grid-template-columns:10rem 1fr 4rem;gap:.5rem;align-items:center}.b{height:.7rem;background:#58a;display:block}
.v{text-align:right}.kpi{font-size:1.6rem;font-weight:600}details{border-bottom:1px solid #8884;padding:.25rem 0}
form{display:flex;gap:.5rem;flex-wrap:wrap;align-items:end}.err{color:#c33}`;

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(
    title,
  )}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

function controls(scope: QueryScope, hosts: string[]): string {
  const days = RANGES.map(
    (d) => `<option value="${d}"${d === scope.days ? ' selected' : ''}>${d === 1 ? '24 hours' : `${d} days`}</option>`,
  ).join('');
  const sites = ['', ...hosts]
    .map(
      (h) =>
        `<option value="${escapeHtml(h)}"${h === (scope.host ?? '') ? ' selected' : ''}>${escapeHtml(h || 'All sites')}</option>`,
    )
    .join('');
  return `<form method="get" action="${DASHBOARD_PATH}"><label>Range <select name="days">${days}</select></label><label>Site <select name="site">${sites}</select></label><button type="submit">Show</button></form>`;
}

export interface DashboardData {
  totals: Row[];
  daily: Row[];
  pages: Row[];
  photos: PhotoStats[];
  sources: Row[];
  places: Row[];
  tech: Row[];
  interactions: Row[];
  visits: Visit[];
  transitions: Transition[];
}

export async function loadDashboard(client: SqlClient, scope: QueryScope): Promise<DashboardData> {
  const [totals, daily, pages, photoCounts, dwell, sources, places, tech, interactions, recent, sequence] =
    await Promise.all([
      client.query(totalsSql(scope)),
      client.query(dailySql(scope)),
      client.query(topPagesSql(scope)),
      client.query(topPhotosSql(scope)),
      client.query(dwellSql(scope)),
      client.query(sourcesSql(scope)),
      client.query(placesSql(scope)),
      client.query(techSql(scope)),
      client.query(interactionsSql(scope)),
      client.query(recentEventsSql(scope)),
      client.query(pageSequenceSql(scope)),
    ]);
  return {
    totals,
    daily,
    pages,
    photos: photoStats(photoCounts, dwell),
    sources,
    places,
    tech,
    interactions,
    visits: groupVisits(recent),
    transitions: transitions(sequence),
  };
}

export function renderDashboard(data: DashboardData, scope: QueryScope, hosts: string[]): string {
  const t = data.totals[0] ?? {};
  const byVisits = (key: string) =>
    rollup(data.tech, key, 'visits')
      .slice(0, 10)
      .map(([label, value]) => ({ label, value }));
  const body = [
    `<h1>Portfolio analytics</h1>`,
    controls(scope, hosts),
    `<div class="grid"><section><h2>Visits</h2><p class="kpi">${num(t.visits)}</p></section><section><h2>Pageviews</h2><p class="kpi">${num(
      t.pageviews,
    )}</p></section></div>`,
    table(
      'Visits and pageviews by day (UTC)',
      ['Day', 'Visits', 'Pageviews'],
      data.daily.map((r) => [String(r.day ?? '').slice(0, 10), num(r.visits), num(r.pageviews)]),
    ),
    `<div class="grid">`,
    table(
      'Top pages',
      ['Path', 'Pageviews', 'Visits'],
      data.pages.map((r) => [r.path, num(r.pageviews), num(r.visits)]),
    ),
    table(
      'Referrers and sources',
      ['Referrer', 'Source', 'Visits'],
      data.sources.map((r) => [r.referrer || '(direct)', r.source || '', num(r.visits)]),
    ),
    `</div>`,
    table(
      'Top photos',
      ['Photo', 'Opens', 'Median time open', 'Downloads', 'Shares'],
      data.photos.map((p) => [
        `${p.slug}/${p.file}`,
        num(p.opens),
        p.medianDwellMs === null ? '' : formatDuration(p.medianDwellMs),
        num(p.downloads),
        num(p.shares),
      ]),
    ),
    `<div class="grid">`,
    bars('Devices', byVisits('device')),
    bars('Browsers', byVisits('browser')),
    bars('Operating systems', byVisits('os')),
    `</div>`,
    table(
      'Countries and cities',
      ['Country', 'City', 'Visits'],
      data.places.map((r) => [r.country || '(unknown)', r.city || '', num(r.visits)]),
    ),
    table(
      'Filters, music, contact and outbound links',
      ['Event', 'Detail', 'Value', 'Count'],
      data.interactions.map((r) => [r.event, r.detail, r.detail2, num(r.count)]),
    ),
    table(
      'Most common page-to-page steps',
      ['From', 'To', 'Count'],
      data.transitions.map((x) => [x.from, x.to, num(x.count)]),
    ),
    `<h2>Recent visits</h2><p>Each visit is one browser on one network for one UTC day. Select an ID to see only that visit.</p>`,
    renderVisits(data.visits, scope),
  ].join('');
  return shell('Portfolio analytics', body);
}

export function renderVisitPage(visit: Visit | undefined, scope: QueryScope, hosts: string[]): string {
  const back = new URLSearchParams({ days: String(scope.days) });
  if (scope.host) back.set('site', scope.host);
  const body = [
    `<h1>Visit</h1>`,
    controls(scope, hosts),
    `<p><a href="${DASHBOARD_PATH}?${escapeHtml(back.toString())}">Back to the overview</a></p>`,
    visit ? renderVisits([visit], scope) : '<p>No events for this visit in this range.</p>',
  ].join('');
  return shell('Visit: portfolio analytics', body);
}

export interface DashboardDeps {
  fetch: typeof fetch;
  now: () => number;
}

export async function handleDashboard(request: Request, env: Env, deps: DashboardDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return page(405, shell('Method not allowed', '<h1>Method not allowed</h1>'), { Allow: 'GET, HEAD' });
  }
  if ((env.DASHBOARD_PASSWORD ?? '').length < MIN_PASSWORD_LENGTH) {
    return page(
      503,
      shell(
        'Not set up',
        `<h1>Dashboard not set up</h1><p>Set DASHBOARD_PASSWORD (at least ${MIN_PASSWORD_LENGTH} random characters) as in docs/ANALYTICS.md.</p>`,
      ),
    );
  }

  const salt = await dailySalt(env.STORE, utcDate(new Date(deps.now())));
  const network = networkKey(request.headers.get('CF-Connecting-IP'));
  const { success } = await env.DASHBOARD_RATE_LIMIT.limit({ key: await networkHash(salt, 'dash', network) });
  if (!success) {
    return page(429, shell('Too many attempts', '<h1>Too many attempts</h1><p>Wait a minute.</p>'), {
      'Retry-After': '60',
    });
  }

  const password = basicPassword(request.headers.get('Authorization'));
  if (password === null || !(await safeEqual(password, env.DASHBOARD_PASSWORD))) {
    return page(401, shell('Sign in', '<h1>Sign in required</h1>'), {
      'WWW-Authenticate': 'Basic realm="Portfolio analytics", charset="UTF-8"',
    });
  }

  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) {
    return page(
      503,
      shell('Not set up', '<h1>Dashboard not set up</h1><p>CF_ACCOUNT_ID and CF_API_TOKEN are missing.</p>'),
    );
  }

  const url = new URL(request.url);
  const hosts = parseAllowedOrigins(env.ALLOWED_ORIGINS).map((o) => new URL(o).hostname);
  const scope: QueryScope = {
    dataset: env.ANALYTICS_DATASET,
    days: parseRange(url.searchParams.get('days')),
    host: parseHost(url.searchParams.get('site'), hosts),
  };
  const visit = parseVisit(url.searchParams.get('visit'));

  try {
    const client = createSqlClient({ accountId: env.CF_ACCOUNT_ID, token: env.CF_API_TOKEN, fetch: deps.fetch });
    if (visit) {
      const rows = await client.query(visitEventsSql(scope, visit));
      return page(200, renderVisitPage(groupVisits(rows)[0], scope, hosts));
    }
    return page(200, renderDashboard(await loadDashboard(client, scope), scope, hosts));
  } catch {
    // A fixed message: SQL API errors can echo the query or account details.
    return page(
      502,
      shell('Query failed', `<h1>Query failed</h1><p class="err">${QUERY_FAILED_MESSAGE}</p>${controls(scope, hosts)}`),
    );
  }
}
