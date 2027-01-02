// Turns SQL rows into what the dashboard shows. Pure, so grouping and ordering are unit-tested.
import type { Row } from './sqlapi';

export interface VisitEvent {
  at: number;
  event: string;
  path: string;
  slug: string;
  file: string;
  detail: string;
  detail2: string;
  dwellMs: number;
}

export interface Visit {
  id: string;
  start: number;
  end: number;
  country: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  events: VisitEvent[];
}

const s = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Groups event rows into visits, events oldest first, visits newest first. */
export function groupVisits(rows: readonly Row[], maxVisits = 50): Visit[] {
  const byId = new Map<string, Visit>();
  for (const r of rows) {
    const id = s(r.visit);
    if (!id) continue;
    let v = byId.get(id);
    if (!v) {
      v = {
        id,
        start: Infinity,
        end: -Infinity,
        country: s(r.country),
        city: s(r.city),
        device: s(r.device),
        browser: s(r.browser),
        os: s(r.os),
        events: [],
      };
      byId.set(id, v);
    }
    const at = n(r.at_ms);
    v.start = Math.min(v.start, at);
    v.end = Math.max(v.end, at);
    v.events.push({
      at,
      event: s(r.event),
      path: s(r.path),
      slug: s(r.slug),
      file: s(r.file),
      detail: s(r.detail),
      detail2: s(r.detail2),
      dwellMs: n(r.dwell_ms),
    });
  }
  const visits = [...byId.values()];
  for (const v of visits) v.events.sort((a, b) => a.at - b.at);
  return visits.sort((a, b) => b.end - a.end).slice(0, maxVisits);
}

export interface Transition {
  from: string;
  to: string;
  count: number;
}

/**
 * Most common page-to-page steps. Rows must be ordered by visit, then time (pageSequenceSql).
 * "(entry)" marks a visit's first page. Reloads of the same page are not counted as a step.
 */
export function transitions(rows: readonly Row[], limit = 20): Transition[] {
  const counts = new Map<string, Transition>();
  let prevVisit = '';
  let prevPath = '';
  for (const r of rows) {
    const visit = s(r.visit);
    const path = s(r.path);
    const from = visit === prevVisit ? prevPath : '(entry)';
    if (from !== path) {
      const key = `${from}\u0000${path}`;
      const t = counts.get(key) ?? { from, to: path, count: 0 };
      t.count += 1;
      counts.set(key, t);
    }
    prevVisit = visit;
    prevPath = path;
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .slice(0, limit);
}

/** Sums a numeric column per value of a key column, sorted by the sum, descending. */
export function rollup(rows: readonly Row[], key: string, value: string): Array<[string, number]> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = s(r[key]) || '(unknown)';
    out.set(k, (out.get(k) ?? 0) + n(r[value]));
  }
  return [...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export interface PhotoStats {
  slug: string;
  file: string;
  opens: number;
  downloads: number;
  shares: number;
  medianDwellMs: number | null;
}

/** Joins the per-photo counts with the median dwell rows. */
export function photoStats(counts: readonly Row[], dwell: readonly Row[]): PhotoStats[] {
  const dwellBy = new Map(dwell.map((r) => [`${s(r.slug)}/${s(r.file)}`, n(r.median_dwell_ms)]));
  return counts.map((r) => ({
    slug: s(r.slug),
    file: s(r.file),
    opens: n(r.opens),
    downloads: n(r.downloads),
    shares: n(r.shares),
    medianDwellMs: dwellBy.get(`${s(r.slug)}/${s(r.file)}`) ?? null,
  }));
}

/** 12.3 s, 2 min 5 s, or 850 ms. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)} s`;
  const m = Math.floor(sec / 60);
  return `${m} min ${Math.round(sec - m * 60)} s`;
}

/** Short label for one event in a visit path, for example "open lumen-kid/DSC0001.jpg". */
export function describeEvent(e: VisitEvent): string {
  const photo = e.slug ? `${e.slug}/${e.file}` : '';
  switch (e.event) {
    case 'pageview':
      return `view ${e.path}${e.detail ? ` (from ${e.detail})` : ''}${e.detail2 ? ` [${e.detail2}]` : ''}`;
    case 'photo_open':
      return `open ${photo}`;
    case 'photo_close':
      return `close ${photo} after ${formatDuration(e.dwellMs)}`;
    case 'download':
      return `download ${photo}`;
    case 'share':
      return `share ${photo} (${e.detail})`;
    case 'filter':
      return `filter ${e.detail}=${e.detail2}`;
    case 'music':
      return `music ${e.detail}${e.detail2 ? ` ${e.detail2}` : ''}`;
    case 'contact':
      return `contact ${e.detail}`;
    case 'outbound':
      return `leave to ${e.detail}`;
    default:
      return e.event;
  }
}
