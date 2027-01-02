// Maps a validated event plus request context to one Analytics Engine data point.
// This layout is the dataset's schema: the dashboard's SQL (sql.ts) and docs/ANALYTICS.md use it.
// Append new fields at the end; never reorder, or older rows will read wrong.
//
//   index1   visit ID (daily HMAC, see visit.ts). Also the sampling key, so a visit is kept or
//            sampled as a whole.
//   blob1    event name              blob10  continent (cf.continent)
//   blob2    page path               blob11  timezone (cf.timezone)
//   blob3    photo slug              blob12  device type (mobile | tablet | desktop | unknown)
//   blob4    photo file              blob13  browser family
//   blob5    detail (see events.ts)  blob14  OS family
//   blob6    detail2 (see events.ts) blob15  language (pageview only)
//   blob7    country (cf.country)    blob16  network owner (cf.asOrganization)
//   blob8    city (cf.city)          blob17  site host (portfolio / dev / localhost)
//   blob9    region (cf.region)
//
//   double1  dwell in ms (photo_close)
//   double2  screen width (pageview)
//   double3  screen height (pageview)
//   double4  event time in ms since the epoch (server time minus the client's age), for ordering
//            events inside a visit more finely than the row timestamp
import type { TrackedEvent } from './events';
import type { UserAgentInfo } from './ua';

export interface RequestContext {
  visitId: string;
  host: string;
  ua: UserAgentInfo;
  /** Subset of request.cf. Every field may be missing (local dev, tests). */
  geo: Geo;
  /** Server receive time in ms. */
  now: number;
}

export interface Geo {
  country: string;
  city: string;
  region: string;
  continent: string;
  timezone: string;
  asOrganization: string;
}

/** Blobs are capped well under Analytics Engine's 16 KB per data point. */
const MAX_BLOB = 200;

function clip(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, MAX_BLOB) : '';
}

/** Reads the geo fields from request.cf. Nothing else from cf is kept (no latitude, longitude or postcode). */
export function geoFrom(cf: unknown): Geo {
  const c = (cf && typeof cf === 'object' ? cf : {}) as Record<string, unknown>;
  return {
    country: clip(c.country),
    city: clip(c.city),
    region: clip(c.region),
    continent: clip(c.continent),
    timezone: clip(c.timezone),
    asOrganization: clip(c.asOrganization),
  };
}

export function toDataPoint(ev: TrackedEvent, ctx: RequestContext): AnalyticsEngineDataPoint {
  return {
    indexes: [ctx.visitId],
    blobs: [
      ev.name,
      ev.path,
      ev.slug,
      ev.file,
      ev.detail,
      ev.detail2,
      ctx.geo.country,
      ctx.geo.city,
      ctx.geo.region,
      ctx.geo.continent,
      ctx.geo.timezone,
      ctx.ua.device,
      ctx.ua.browser,
      ctx.ua.os,
      ev.lang,
      ctx.geo.asOrganization,
      ctx.host,
    ],
    doubles: [ev.dwellMs, ev.screenW, ev.screenH, ctx.now - ev.age],
  };
}
