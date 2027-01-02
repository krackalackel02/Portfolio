// GET /dashboard: Basic auth, then about ten SQL API queries rendered as one HTML page with
// server-side SVG charts (charts.ts). No JavaScript, no external scripts or fonts; photo thumbnails
// come from the gallery domain only. Nothing cached.
import type { Env } from './env';
import { parseAllowedOrigins } from './origin';
import {
  donut,
  esc,
  fillDays,
  hbars,
  sankeyLayout,
  sankeySvg,
  timeChart,
  visitPaths,
  worldMap,
  type Slice,
} from './charts';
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
    "default-src 'none'; style-src 'unsafe-inline'; img-src https://gallery.paulkallarackel.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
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

export const escapeHtml = esc;

/** Where photo thumbnails come from (the site's image domain, build spec §6). */
export const GALLERY_BASE = 'https://gallery.paulkallarackel.com';

/** The 800px WebP the image sync makes for every photo. `file` is the base name; an extension is dropped. */
export function thumbnailUrl(slug: string, file: string): string {
  const base = file.replace(/\.(jpe?g|webp|png)$/i, '');
  return `${GALLERY_BASE}/${encodeURIComponent(slug)}/${encodeURIComponent(base)}-800.webp`;
}

let displayNames: Intl.DisplayNames | null = null;
/** "NL" to "Netherlands". Unknown or empty codes come back as they are, or "Unknown". */
export function countryName(code: string): string {
  if (!code) return 'Unknown';
  try {
    displayNames ??= new Intl.DisplayNames(['en-GB'], { type: 'region' });
    return displayNames.of(code) ?? code;
  } catch {
    return code;
  }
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
const int = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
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

/** The same numbers as the chart above it, for screen readers and exact values. */
function fallback(caption: string, head: string[], rows: unknown[][]): string {
  return `<details class="tbl"><summary>Show as a table</summary>${table(caption, head, rows)}</details>`;
}

function card(title: string, content: string, cls = ''): string {
  return `<section class="card${cls ? ` ${cls}` : ''}"><h2>${escapeHtml(title)}</h2>${content}</section>`;
}

function visitLink(id: string, scope: QueryScope): string {
  const q = new URLSearchParams({ days: String(scope.days), visit: id });
  if (scope.host) q.set('site', scope.host);
  return `${DASHBOARD_PATH}?${q.toString()}`;
}

const ICONS: Record<string, string> = {
  pageview: '→',
  photo_open: '◉',
  photo_close: '○',
  download: '↓',
  share: '↗',
  filter: '≡',
  music: '♪',
  contact: '✉',
  outbound: '⇥',
};

function clock(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  return `+${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function renderVisits(visits: Visit[], scope: QueryScope, open = 3): string {
  if (visits.length === 0) return '<p class="note">No visits in this range.</p>';
  return `<ol class="visits">${visits
    .map((v, i) => {
      const when = new Date(v.start).toISOString().replace('T', ' ').slice(0, 16);
      const steps = v.events
        .map(
          (e) =>
            `<li class="ev ev-${escapeHtml(e.event)}"><span class="t">${clock(e.at - v.start)}</span><span class="i" aria-hidden="true">${ICONS[e.event] ?? '·'}</span><span>${escapeHtml(describeEvent(e))}</span></li>`,
        )
        .join('');
      const pages = v.events.filter((e) => e.event === 'pageview').length;
      return `<li><details${i < open ? ' open' : ''}><summary><span class="when">${escapeHtml(when)} UTC</span><span class="who">${escapeHtml(
        `${countryName(v.country)} · ${v.device} · ${v.browser} on ${v.os}`,
      )}</span><span class="meta">${pages} pages · ${v.events.length} events · ${escapeHtml(
        formatDuration(Math.max(0, v.end - v.start)),
      )}</span><a href="${escapeHtml(visitLink(v.id, scope))}">${escapeHtml(v.id.slice(0, 8))}</a></summary><ol class="timeline">${steps}</ol></details></li>`;
    })
    .join('')}</ol>`;
}

function photoGallery(photos: PhotoStats[]): string {
  if (photos.length === 0) return '<p class="note">No photos opened yet.</p>';
  const ranked = [...photos]
    .sort((a, b) => b.opens - a.opens || (b.medianDwellMs ?? 0) - (a.medianDwellMs ?? 0))
    .slice(0, 10);
  return `<ol class="photos">${ranked
    .map(
      (p, i) =>
        `<li><figure><img src="${escapeHtml(thumbnailUrl(p.slug, p.file))}" alt="${escapeHtml(`${p.slug}, ${p.file}`)}" loading="lazy" decoding="async" width="400" height="267"><figcaption><span class="rank">${i + 1}</span><span class="name">${escapeHtml(
          p.file,
        )}</span><span class="slug">${escapeHtml(p.slug)}</span><dl><div><dt>Opens</dt><dd>${num(p.opens)}</dd></div><div><dt>Median open</dt><dd>${
          p.medianDwellMs === null ? '–' : escapeHtml(formatDuration(p.medianDwellMs))
        }</dd></div><div><dt>Downloads</dt><dd>${num(p.downloads)}</dd></div><div><dt>Shares</dt><dd>${num(p.shares)}</dd></div></dl></figcaption></figure></li>`,
    )
    .join('')}</ol>`;
}

// Palette: the dataviz reference categorical slots 1-5 (validated light and dark), neutral grey for
// "Other" and exits. Text always uses the ink colours, never a series colour.
const STYLE = `:root{color-scheme:light;--bg:#f9f9f9;--surface:#fff;--ink:#191919;--ink2:#666;--grid:#e7e7e7;--axis:#c2c2c2;--land:#e9e9e9;--ring:#fff;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--other:#a8a8a8;--link:#1b64be}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#0b0b0b;--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--axis:#474747;--land:#2a2a2a;--ring:#191919;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--other:#6b6b6b;--link:#84b9f3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.5 "Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
main{max-width:76rem;margin:0 auto;padding:1.5rem 1rem 4rem}a{color:var(--link)}h1{font-size:1.1rem;font-weight:600;margin:0}
h2{font-size:.8rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--ink2);margin:0 0 .75rem}
header{display:flex;flex-wrap:wrap;gap:1rem;align-items:center;justify-content:space-between;margin-bottom:1.25rem}
.ranges{display:flex;gap:.25rem;flex-wrap:wrap}.ranges a{padding:.3rem .7rem;border:1px solid var(--grid);border-radius:999px;text-decoration:none;color:var(--ink)}
.ranges a[aria-current]{background:var(--ink);color:var(--surface);border-color:var(--ink)}form{display:flex;gap:.5rem;align-items:center}
select,button{font:inherit;color:inherit;background:var(--surface);border:1px solid var(--grid);border-radius:6px;padding:.25rem .5rem}
.grid{display:grid;gap:1rem;grid-template-columns:repeat(12,1fr)}.card{background:var(--surface);border-radius:10px;padding:1rem 1.1rem;grid-column:span 12;min-width:0}
.c6{grid-column:span 6}.c4{grid-column:span 4}.c3{grid-column:span 3}@media (max-width:900px){.c6,.c4,.c3{grid-column:span 12}}
.kpi .v{font-size:2.2rem;font-weight:600;line-height:1.1}.kpi .hero{font-size:3.2rem}.kpi .s{color:var(--ink2)}
svg{display:block;width:100%;height:auto;overflow:visible}svg.inset{overflow:hidden}svg text{fill:var(--ink);font:11px ui-monospace,SFMono-Regular,Menlo,monospace}
.tick{fill:var(--ink2)!important}.grid line,line.grid{stroke:var(--grid);stroke-width:1}.axis{stroke:var(--axis);stroke-width:1}
.line,path.line.s1,path.line.s2{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.line.s1{stroke:var(--s1)}.line.s2{stroke:var(--s2)}.area.s1{fill:var(--s1);opacity:.1}
.dot.s1{fill:var(--s1);stroke:var(--surface);stroke-width:2}.hit{fill:transparent}.hit:hover{fill:var(--ink);opacity:.04}
.seg{stroke:var(--surface);stroke-width:2}.s1{fill:var(--s1)}.s2{fill:var(--s2)}.s3{fill:var(--s3)}.s4{fill:var(--s4)}.s5{fill:var(--s5)}.other{fill:var(--other)}
.total{font-size:18px!important;font-weight:600}.donut{display:flex;gap:1rem;align-items:center}.donut svg{width:9.5rem;flex:none}
.legend{list-style:none;margin:0;padding:0;flex:1;min-width:0}.legend li{display:grid;grid-template-columns:.75rem 1fr auto;gap:.5rem;align-items:center;padding:.1rem 0}
.key{width:.75rem;height:.75rem;border-radius:3px;display:block;background:var(--other)}.key.s1{background:var(--s1)}.key.s2{background:var(--s2)}.key.s3{background:var(--s3)}.key.s4{background:var(--s4)}.key.s5{background:var(--s5)}
.pct{color:var(--ink2);font-variant-numeric:tabular-nums}.lab{font-variant-numeric:tabular-nums}.val{fill:var(--ink2)!important}
.keys{display:flex;gap:1rem;color:var(--ink2);margin:0 0 .5rem}.keys span::before{content:"";display:inline-block;width:1rem;height:2px;vertical-align:middle;margin-right:.35rem;background:var(--s1)}.keys .k2::before{background:var(--s2)}
.land,.map use{fill:var(--land)}.inset-box{fill:none;stroke:var(--axis);stroke-width:1}.mdot{fill:var(--s1);fill-opacity:.85;stroke:var(--ring)}.dotlab{fill:#fff!important;font-weight:600}
.maps{display:grid;grid-template-columns:2fr 1fr;gap:1rem;align-items:start}@media (max-width:900px){.maps{grid-template-columns:1fr}}
.inset-fig{margin:0;border:1px solid var(--grid);border-radius:8px;padding:.5rem}.inset-fig figcaption{color:var(--ink2)}
.flow{fill:none;stroke:var(--s1);stroke-opacity:.28}.flow.exit{stroke:var(--other);stroke-opacity:.3}.flow:hover{stroke-opacity:.55}
.node.s1{fill:var(--s1)}.node.other,.node.exit{fill:var(--other)}.num{fill:var(--ink2)}.halo{paint-order:stroke;stroke:var(--surface);stroke-width:4px;stroke-linejoin:round}
table{border-collapse:collapse;width:100%;margin:.5rem 0;font-variant-numeric:tabular-nums}caption{text-align:left;color:var(--ink2);padding:.25rem 0}
th,td{text-align:left;padding:.3rem .5rem;border-bottom:1px solid var(--grid)}th{font-weight:600;color:var(--ink2)}
details.tbl summary{cursor:pointer;color:var(--ink2);margin-top:.5rem}.note{color:var(--ink2)}
.photos{list-style:none;margin:0;padding:0;display:grid;gap:1rem;grid-template-columns:repeat(auto-fill,minmax(13rem,1fr))}
.photos figure{margin:0;border-radius:8px;overflow:hidden;border:1px solid var(--grid)}.photos img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;background:var(--land)}
.photos figcaption{padding:.6rem .7rem;display:grid;gap:.1rem}.rank{color:var(--ink2)}.name{font-weight:600;overflow-wrap:anywhere}.slug{color:var(--ink2);overflow-wrap:anywhere}
.photos dl{display:grid;grid-template-columns:1fr 1fr;gap:.25rem .75rem;margin:.5rem 0 0}.photos dt{color:var(--ink2);font-size:.75rem}.photos dd{margin:0;font-weight:600}
.visits{list-style:none;margin:0;padding:0}.visits>li{border-top:1px solid var(--grid);padding:.5rem 0}
.visits summary{cursor:pointer;display:flex;flex-wrap:wrap;gap:.25rem 1rem;align-items:baseline}.when{font-weight:600}.who,.meta{color:var(--ink2)}
.timeline{list-style:none;margin:.5rem 0 .25rem 1.6rem;padding:0 0 0 1rem;border-left:2px solid var(--grid)}
.ev{display:grid;grid-template-columns:3.5rem 1.2rem 1fr;gap:.5rem;padding:.15rem 0;position:relative}.t{color:var(--ink2);font-variant-numeric:tabular-nums}
.ev::before{content:"";position:absolute;left:-1.37rem;top:.6rem;width:.5rem;height:.5rem;border-radius:50%;background:var(--other);border:2px solid var(--surface)}
.ev-pageview::before{background:var(--s1)}.ev-photo_open::before,.ev-photo_close::before{background:var(--s3)}.ev-download::before,.ev-share::before{background:var(--s2)}
.err{color:#dc3c3d}`;

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(
    title,
  )}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

function rangeHref(scope: QueryScope, days: number): string {
  const q = new URLSearchParams({ days: String(days) });
  if (scope.host) q.set('site', scope.host);
  return `${DASHBOARD_PATH}?${q.toString()}`;
}

function controls(scope: QueryScope, hosts: string[]): string {
  const ranges = RANGES.map(
    (d) =>
      `<a href="${escapeHtml(rangeHref(scope, d))}"${d === scope.days ? ' aria-current="page"' : ''}>${d === 1 ? '24 h' : `${d} days`}</a>`,
  ).join('');
  const sites = ['', ...hosts]
    .map(
      (h) =>
        `<option value="${escapeHtml(h)}"${h === (scope.host ?? '') ? ' selected' : ''}>${escapeHtml(h || 'All sites')}</option>`,
    )
    .join('');
  return `<nav class="ranges" aria-label="Range">${ranges}</nav><form method="get" action="${DASHBOARD_PATH}"><input type="hidden" name="days" value="${scope.days}"><label>Site <select name="site">${sites}</select></label><button type="submit">Show</button></form>`;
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
  /** Each visit's pages in order, for the page-flow chart. */
  paths: string[][];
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
    paths: visitPaths(sequence),
  };
}

export function renderDashboard(data: DashboardData, scope: QueryScope, hosts: string[], now = Date.now()): string {
  const t = data.totals[0] ?? {};
  const visits = int(t.visits);
  const pageviews = int(t.pageviews);
  const opens = data.photos.reduce((a, p) => a + p.opens, 0);
  const slices = (key: string): Slice[] => rollup(data.tech, key, 'visits').map(([label, value]) => ({ label, value }));
  const days = fillDays(
    data.daily.map((r) => ({ day: String(r.day ?? ''), visits: int(r.visits), pageviews: int(r.pageviews) })),
    scope.days,
    now,
  );
  const sources = data.sources.map((r) => ({
    label: `${r.referrer || '(direct)'}${r.source ? ` [${String(r.source)}]` : ''}`,
    value: int(r.visits),
  }));
  const countries = data.places.map((r) => ({ country: String(r.country ?? ''), visits: int(r.visits) }));
  const tech = (title: string, key: string, id: string) => {
    const rows = slices(key);
    return card(
      title,
      donut(title, rows, id) +
        fallback(
          title,
          [title, 'Visits'],
          rows.map((r) => [r.label, num(r.value)]),
        ),
      'c4',
    );
  };

  const body = [
    `<header><h1>Portfolio analytics</h1>${controls(scope, hosts)}</header>`,
    `<div class="grid">`,
    card(
      'Visits',
      `<div class="kpi"><div class="v hero">${num(visits)}</div><div class="s">${scope.days === 1 ? 'last 24 hours' : `last ${scope.days} days`}</div></div>`,
      'c3',
    ),
    card('Pageviews', `<div class="kpi"><div class="v">${num(pageviews)}</div></div>`, 'c3'),
    card(
      'Pages per visit',
      `<div class="kpi"><div class="v">${visits ? (pageviews / visits).toFixed(1) : '0'}</div></div>`,
      'c3',
    ),
    card('Photo opens', `<div class="kpi"><div class="v">${num(opens)}</div></div>`, 'c3'),
    card(
      'Visits over time',
      `<p class="keys"><span>Visits</span><span class="k2">Pageviews</span></p>${timeChart(days)}${fallback(
        'Visits and pageviews by day (UTC)',
        ['Day', 'Visits', 'Pageviews'],
        days.map((d) => [d.day, num(d.visits), num(d.pageviews)]),
      )}`,
    ),
    card(
      'Top pages',
      hbars(
        'Top pages by pageviews',
        data.pages.map((r) => ({ label: String(r.path ?? ''), value: int(r.pageviews) })),
        'pages',
      ) +
        fallback(
          'Top pages',
          ['Path', 'Pageviews', 'Visits'],
          data.pages.map((r) => [r.path, num(r.pageviews), num(r.visits)]),
        ),
      'c6',
    ),
    card(
      'Referrers and sources',
      hbars('Visits by referrer and campaign source', sources, 'sources') +
        fallback(
          'Referrers and sources',
          ['Referrer', 'Source', 'Visits'],
          data.sources.map((r) => [r.referrer || '(direct)', r.source || '', num(r.visits)]),
        ),
      'c6',
    ),
    tech('Devices', 'device', 'dev'),
    tech('Browsers', 'browser', 'br'),
    tech('Operating systems', 'os', 'os'),
    card(
      'Where visits come from',
      worldMap(countries, countryName) +
        fallback(
          'Visits by country',
          ['Country', 'Visits'],
          countries.map((c) => [countryName(c.country), num(c.visits)]),
        ),
    ),
    card(
      'Page flow',
      sankeySvg(sankeyLayout(data.paths)) +
        fallback(
          'Most common page-to-page steps',
          ['From', 'To', 'Count'],
          data.transitions.map((x) => [x.from, x.to, num(x.count)]),
        ),
    ),
    card(
      'Most popular photos',
      photoGallery(data.photos) +
        fallback(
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
    ),
    card(
      'Filters, music, contact and outbound links',
      table(
        'Interactions',
        ['Event', 'Detail', 'Value', 'Count'],
        data.interactions.map((r) => [r.event, r.detail, r.detail2, num(r.count)]),
      ),
    ),
    card(
      'Recent visits',
      `<p class="note">Each visit is one browser on one network for one UTC day. Times are from the visit's first event.</p>${renderVisits(data.visits, scope)}`,
    ),
    `</div>`,
  ].join('');
  return shell('Portfolio analytics', body);
}

export function renderVisitPage(visit: Visit | undefined, scope: QueryScope, hosts: string[]): string {
  const back = new URLSearchParams({ days: String(scope.days) });
  if (scope.host) back.set('site', scope.host);
  const body = [
    `<header><h1>Visit</h1>${controls(scope, hosts)}</header>`,
    `<p><a href="${DASHBOARD_PATH}?${escapeHtml(back.toString())}">Back to the overview</a></p>`,
    visit ? card('Timeline', renderVisits([visit], scope, 1)) : '<p>No events for this visit in this range.</p>',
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
