// Event schema. Only the names and fields below are accepted; any other event is skipped.
// The site's client (src/lib/analytics.ts) sends the same names; tests/unit/analytics.test.ts
// checks the two lists match.

export const EVENT_NAMES = [
  'pageview',
  'photo_open',
  'photo_close',
  'download',
  'share',
  'filter',
  'music',
  'contact',
  'outbound',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const MAX_EVENTS_PER_BATCH = 20;
/** Events older than this (client clock offset) are clamped, so a stale queue can't rewrite history. */
export const MAX_AGE_MS = 30 * 60 * 1000;
export const MAX_DWELL_MS = 60 * 60 * 1000;

export const SHARE_METHODS = ['native', 'copy'] as const;
export const MUSIC_ACTIONS = ['play', 'pause', 'next'] as const;
export const URI_KINDS = ['track', 'playlist', 'album', 'artist', 'episode', 'show'] as const;
export const CONTACT_STATUSES = ['sent', 'error'] as const;

/** A validated event. Empty strings and zeros mean "not applicable" for that event. */
export interface TrackedEvent {
  name: EventName;
  /** Page path the event happened on, without query or hash. */
  path: string;
  /** Milliseconds between the event and the send, from the client. Clamped to [0, MAX_AGE_MS]. */
  age: number;
  slug: string;
  file: string;
  /** pageview: referrer host; share: method; filter: key; music: action; contact: status; outbound: host. */
  detail: string;
  /** pageview: campaign source (utm_source or ref); filter: value; music: URI kind. */
  detail2: string;
  lang: string;
  dwellMs: number;
  screenW: number;
  screenH: number;
}

// RFC 3986 path characters except the quote, which browsers leave unencoded; the client encodes it.
const PATH_RE = /^\/[A-Za-z0-9\-._~/%!$&()*+,;=:@]{0,199}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,149}$/;
/** Shared with the client (src/lib/analytics.ts); a test checks they're identical. */
export const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
// Letters, digits and a few punctuation marks (for values like "Drum & Bass"). The dashboard
// escapes everything it shows, and no value ever reaches SQL.
const FILTER_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._&'+,()/-]{0,59}$/;
const LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

/** Fields each event may carry, beyond the common name, path and age. Required ones are marked. */
const FIELDS: Record<EventName, Record<string, 'required' | 'optional'>> = {
  pageview: { ref: 'optional', src: 'optional', sw: 'optional', sh: 'optional', lang: 'optional' },
  photo_open: { slug: 'required', file: 'required' },
  photo_close: { slug: 'required', file: 'required', dwell: 'required' },
  download: { slug: 'required', file: 'required' },
  share: { slug: 'required', file: 'required', method: 'required' },
  filter: { key: 'required', value: 'required' },
  music: { action: 'required', kind: 'optional' },
  contact: { status: 'required' },
  outbound: { host: 'required' },
};

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function str(v: unknown, re: RegExp): string | null {
  return typeof v === 'string' && re.test(v) ? v : null;
}

function int(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null;
}

function isEventName(v: unknown): v is EventName {
  return oneOf(v, EVENT_NAMES) !== null;
}

/** Validates one raw event object. Unknown names, unknown fields or bad values are errors. */
export function parseEvent(raw: unknown): Result<TrackedEvent> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'not_object' };
  const o = raw as Record<string, unknown>;
  if (!isEventName(o.name)) return { ok: false, error: 'unknown_event' };
  const name = o.name;
  const allowed = FIELDS[name];
  for (const key of Object.keys(o)) {
    if (key !== 'name' && key !== 'path' && key !== 'age' && !(key in allowed)) {
      return { ok: false, error: `unknown_field:${key}` };
    }
  }
  for (const [key, need] of Object.entries(allowed)) {
    if (need === 'required' && o[key] === undefined) return { ok: false, error: `missing:${key}` };
  }

  const path = str(o.path, PATH_RE);
  if (path === null) return { ok: false, error: 'bad:path' };
  const age = o.age === undefined ? 0 : int(o.age, 0, Number.MAX_SAFE_INTEGER);
  if (age === null) return { ok: false, error: 'bad:age' };

  const ev: TrackedEvent = {
    name,
    path,
    age: Math.min(age, MAX_AGE_MS),
    slug: '',
    file: '',
    detail: '',
    detail2: '',
    lang: '',
    dwellMs: 0,
    screenW: 0,
    screenH: 0,
  };

  const bad = (field: string): Result<TrackedEvent> => ({ ok: false, error: `bad:${field}` });
  const optional = <T>(key: string, parse: (v: unknown) => T | null): T | null | undefined =>
    o[key] === undefined ? undefined : parse(o[key]);

  if ('slug' in allowed) {
    const slug = str(o.slug, SLUG_RE);
    const file = str(o.file, FILE_RE);
    if (slug === null) return bad('slug');
    if (file === null) return bad('file');
    ev.slug = slug;
    ev.file = file;
  }

  switch (name) {
    case 'pageview': {
      const ref = optional('ref', (v) => str(v, HOST_RE));
      const src = optional('src', (v) => str(v, TOKEN_RE));
      const sw = optional('sw', (v) => int(v, 0, 20000));
      const sh = optional('sh', (v) => int(v, 0, 20000));
      const lang = optional('lang', (v) => str(v, LANG_RE));
      if (ref === null) return bad('ref');
      if (src === null) return bad('src');
      if (sw === null) return bad('sw');
      if (sh === null) return bad('sh');
      if (lang === null) return bad('lang');
      ev.detail = ref ?? '';
      ev.detail2 = src ?? '';
      ev.screenW = sw ?? 0;
      ev.screenH = sh ?? 0;
      ev.lang = lang ?? '';
      break;
    }
    case 'photo_close': {
      const dwell = int(o.dwell, 0, Number.MAX_SAFE_INTEGER);
      if (dwell === null) return bad('dwell');
      ev.dwellMs = Math.min(dwell, MAX_DWELL_MS);
      break;
    }
    case 'share': {
      const method = oneOf(o.method, SHARE_METHODS);
      if (method === null) return bad('method');
      ev.detail = method;
      break;
    }
    case 'filter': {
      const key = str(o.key, TOKEN_RE);
      const value = str(o.value, FILTER_VALUE_RE);
      if (key === null) return bad('key');
      if (value === null) return bad('value');
      ev.detail = key;
      ev.detail2 = value;
      break;
    }
    case 'music': {
      const action = oneOf(o.action, MUSIC_ACTIONS);
      const kind = optional('kind', (v) => oneOf(v, URI_KINDS));
      if (action === null) return bad('action');
      if (kind === null) return bad('kind');
      ev.detail = action;
      ev.detail2 = kind ?? '';
      break;
    }
    case 'contact': {
      const status = oneOf(o.status, CONTACT_STATUSES);
      if (status === null) return bad('status');
      ev.detail = status;
      break;
    }
    case 'outbound': {
      const host = str(o.host, HOST_RE);
      if (host === null) return bad('host');
      ev.detail = host;
      break;
    }
    default:
      break;
  }
  return { ok: true, value: ev };
}

/**
 * Validates a batch: `{ "events": [ ... ] }` with 1 to MAX_EVENTS_PER_BATCH events. Invalid events
 * are skipped and counted; a malformed envelope or an oversized batch rejects the whole request.
 */
export function parseBatch(raw: unknown): Result<{ events: TrackedEvent[]; skipped: number }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'not_object' };
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'events')) return { ok: false, error: 'unknown_field' };
  if (!Array.isArray(o.events) || o.events.length === 0) return { ok: false, error: 'no_events' };
  if (o.events.length > MAX_EVENTS_PER_BATCH) return { ok: false, error: 'too_many_events' };
  const events: TrackedEvent[] = [];
  for (const e of o.events) {
    const parsed = parseEvent(e);
    if (parsed.ok) events.push(parsed.value);
  }
  return { ok: true, value: { events, skipped: o.events.length - events.length } };
}
