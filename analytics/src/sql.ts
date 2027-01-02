// SQL for the dashboard, as pure builders. Nothing a visitor or the dashboard URL supplies reaches
// the SQL as free text: the range is one of RANGES, the site host and visit ID must match strict
// patterns, and the dataset name is checked too. Column meanings are in datapoint.ts.
// Counts weight by _sample_interval, as Analytics Engine's sampling docs require.

export const RANGES = [1, 7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];
export const DEFAULT_RANGE: RangeDays = 7;

const DATASET_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const HOST_RE = /^[a-z0-9.-]{1,253}$/;
const VISIT_RE = /^[0-9a-f]{16}$/;
/** Characters allowed inside a quoted SQL string. Quotes and backslashes are never allowed. */
const SAFE_LITERAL_RE = /^[A-Za-z0-9 ._:/-]*$/;

export interface QueryScope {
  dataset: string;
  days: RangeDays;
  /** A site host to filter on, or null for all sites. */
  host: string | null;
}

/** Parses `?days=`. Anything not in RANGES falls back to the default. */
export function parseRange(value: string | null): RangeDays {
  const n = Number(value);
  return (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : DEFAULT_RANGE;
}

/** Parses `?site=` against the allowed hosts. Unknown values mean all sites. */
export function parseHost(value: string | null, allowedHosts: readonly string[]): string | null {
  return value !== null && HOST_RE.test(value) && allowedHosts.includes(value) ? value : null;
}

export function parseVisit(value: string | null): string | null {
  return value !== null && VISIT_RE.test(value) ? value : null;
}

/** Quotes a value as a SQL string literal, refusing anything outside a small safe alphabet. */
export function literal(value: string): string {
  if (!SAFE_LITERAL_RE.test(value)) throw new Error('unsafe SQL literal');
  return `'${value}'`;
}

function table(dataset: string): string {
  if (!DATASET_RE.test(dataset)) throw new Error('invalid dataset name');
  return dataset;
}

function where(scope: QueryScope, ...extra: string[]): string {
  const days = parseRange(String(scope.days));
  const parts = [`timestamp > NOW() - INTERVAL '${days}' DAY`];
  if (scope.host !== null) {
    if (!HOST_RE.test(scope.host)) throw new Error('invalid host');
    parts.push(`blob17 = ${literal(scope.host)}`);
  }
  return `WHERE ${[...parts, ...extra].join(' AND ')}`;
}

const PAGEVIEW = "blob1 = 'pageview'";
const VISITS = 'count(DISTINCT index1)';
const COUNT = 'SUM(_sample_interval)';

/** Visits and pageviews per UTC day. */
export function dailySql(s: QueryScope): string {
  return `SELECT toStartOfDay(timestamp) AS day, ${VISITS} AS visits, ${COUNT} AS pageviews FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} GROUP BY day ORDER BY day ASC FORMAT JSON`;
}

export function totalsSql(s: QueryScope): string {
  return `SELECT ${VISITS} AS visits, ${COUNT} AS pageviews FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} FORMAT JSON`;
}

export function topPagesSql(s: QueryScope, limit = 20): string {
  return `SELECT blob2 AS path, ${COUNT} AS pageviews, ${VISITS} AS visits FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} GROUP BY path ORDER BY pageviews DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Opens, downloads and shares per photo. Median dwell comes from dwellSql. */
export function topPhotosSql(s: QueryScope, limit = 30): string {
  return `SELECT blob3 AS slug, blob4 AS file, sumIf(_sample_interval, blob1 = 'photo_open') AS opens, sumIf(_sample_interval, blob1 = 'download') AS downloads, sumIf(_sample_interval, blob1 = 'share') AS shares FROM ${table(s.dataset)} ${where(s, "blob1 IN ('photo_open', 'download', 'share')")} GROUP BY slug, file ORDER BY opens DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

export function dwellSql(s: QueryScope, limit = 100): string {
  return `SELECT blob3 AS slug, blob4 AS file, quantileExactWeighted(0.5)(double1, _sample_interval) AS median_dwell_ms FROM ${table(s.dataset)} ${where(s, "blob1 = 'photo_close'")} GROUP BY slug, file LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Referrer host (blob5) and campaign source (blob6) of each pageview. */
export function sourcesSql(s: QueryScope, limit = 30): string {
  return `SELECT blob5 AS referrer, blob6 AS source, ${VISITS} AS visits, ${COUNT} AS pageviews FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} GROUP BY referrer, source ORDER BY visits DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Visits per country (the only location collected). */
export function placesSql(s: QueryScope, limit = 100): string {
  return `SELECT blob7 AS country, ${VISITS} AS visits FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} GROUP BY country ORDER BY visits DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** One visit has one user agent, so these groups partition visits and can be summed per column. */
export function techSql(s: QueryScope, limit = 200): string {
  return `SELECT blob12 AS device, blob13 AS browser, blob14 AS os, ${VISITS} AS visits FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} GROUP BY device, browser, os ORDER BY visits DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Filters, music, contact sends and outbound links, by their detail fields. */
export function interactionsSql(s: QueryScope, limit = 50): string {
  return `SELECT blob1 AS event, blob5 AS detail, blob6 AS detail2, ${COUNT} AS count FROM ${table(s.dataset)} ${where(s, "blob1 IN ('filter', 'music', 'contact', 'outbound')")} GROUP BY event, detail, detail2 ORDER BY count DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

const EVENT_COLUMNS =
  'index1 AS visit, timestamp, double4 AS at_ms, blob1 AS event, blob2 AS path, blob3 AS slug, blob4 AS file, blob5 AS detail, blob6 AS detail2, double1 AS dwell_ms, blob7 AS country, blob12 AS device, blob13 AS browser, blob14 AS os';

/** The newest events, grouped into visits by the dashboard. */
export function recentEventsSql(s: QueryScope, limit = 1000): string {
  return `SELECT ${EVENT_COLUMNS} FROM ${table(s.dataset)} ${where(s)} ORDER BY at_ms DESC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Every event of one visit, oldest first. */
export function visitEventsSql(s: QueryScope, visit: string, limit = 1000): string {
  if (!VISIT_RE.test(visit)) throw new Error('invalid visit ID');
  return `SELECT ${EVENT_COLUMNS} FROM ${table(s.dataset)} ${where(s, `index1 = ${literal(visit)}`)} ORDER BY at_ms ASC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}

/** Pageviews in visit order, for page-to-page transitions. */
export function pageSequenceSql(s: QueryScope, limit = 10000): string {
  return `SELECT index1 AS visit, double4 AS at_ms, blob2 AS path FROM ${table(s.dataset)} ${where(s, PAGEVIEW)} ORDER BY visit ASC, at_ms ASC LIMIT ${Math.trunc(limit)} FORMAT JSON`;
}
