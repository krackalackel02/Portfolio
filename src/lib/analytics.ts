// First-party, cookie-free analytics client. Sends events to the analytics Worker (analytics/),
// which works out the visit server-side. Nothing is stored in the browser: no cookies, no
// localStorage or sessionStorage. The event names and fields must match analytics/src/events.ts.
//
// Attribute contract (docs/ANALYTICS.md): a click on an element with data-analytics="<event>"
// sends that event, with fields from data-analytics-<field> attributes, for example
//   <button data-analytics="photo_open" data-analytics-slug="lumen-kid" data-analytics-file="a.jpg">
// Code can also send events with
//   document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'music', action: 'play' } }))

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

/** Fields an element may set with data-analytics-<field>. */
export const FIELDS = ['slug', 'file', 'method', 'key', 'value', 'action', 'kind', 'status', 'host'] as const;

export type Props = Record<string, string | number>;
export type Send = (body: string) => void;

/** The Worker accepts at most 20 events per request. */
export const MAX_BATCH = 20;
/** At most one request every 10 seconds while someone is active (the Worker allows 10 a minute). */
export const FLUSH_DELAY_MS = 10_000;

interface Queued extends Props {
  name: EventName;
  path: string;
  t: number;
}

export interface PrivacySignals {
  globalPrivacyControl?: boolean;
  doNotTrack?: string | null;
  webdriver?: boolean;
}

/** False when the visitor asked not to be tracked (GPC, DNT) or the browser is automated. */
export function shouldTrack(nav: PrivacySignals): boolean {
  return !(nav.globalPrivacyControl === true || nav.doNotTrack === '1' || nav.webdriver === true);
}

/** Same pattern as the Worker's HOST_RE (analytics/src/events.ts); a test keeps them identical. */
export const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** The referrer's host, or '' for none, the same site, an IPv6 literal, or anything unparsable. */
export function referrerHost(referrer: string, ownHost: string): string {
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return host === ownHost.toLowerCase() || !HOST_RE.test(host) ? '' : host;
  } catch {
    return '';
  }
}

/** utm_source or ref from the query string, reduced to what the Worker accepts. */
export function campaignSource(search: string): string {
  const q = new URLSearchParams(search);
  const raw = (q.get('utm_source') ?? q.get('ref') ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return /^[a-z0-9]/.test(raw) ? raw.slice(0, 40) : '';
}

/** The path, with any character the Worker doesn't accept percent-encoded, at most 200 characters. */
export function safePath(pathname: string): string {
  return pathname
    .replace(/[^\w\-.~/%!$&()*+,;=:@]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
    .slice(0, 200);
}

/** Reads data-analytics and the allowed data-analytics-<field> attributes from an element. */
export function eventFromElement(el: Element): { name: EventName; props: Props } | null {
  const name = el.getAttribute('data-analytics') as EventName;
  if (!EVENT_NAMES.includes(name)) return null;
  const props: Props = {};
  for (const f of FIELDS) {
    const v = el.getAttribute(`data-analytics-${f}`);
    if (v !== null) props[f] = v;
  }
  return { name, props };
}

export interface TrackerOptions {
  send: Send;
  now: () => number;
  path: () => string;
  /** Schedules a flush; defaults to setTimeout. Tests pass a manual timer. */
  schedule?: (fn: () => void, ms: number) => unknown;
}

export interface Tracker {
  track(name: EventName, props?: Props): void;
  /**
   * Sends what's queued, unless a batch went out less than FLUSH_DELAY_MS ago: then it goes when that
   * time is up. An open photo stays open (the visitor may come back to the tab).
   */
  flush(): void;
  /** Closes an open photo, then sends everything now: the page is going away. */
  end(): void;
}

/**
 * Queues events and sends them in batches, at most one send per FLUSH_DELAY_MS: after the delay, when
 * MAX_BATCH is reached, or on flush(). Only end() (the page closing) sends straight away, so a page
 * makes at most 6 requests a minute plus one as it closes, inside the Worker's 10 a minute.
 * Tracks photo dwell: photo_open starts a timer, photo_close (or leaving the page) ends it.
 */
export function createTracker(o: TrackerOptions): Tracker {
  const schedule = o.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const queue: Queued[] = [];
  let timer = false;
  let lastSent = -Infinity;
  let open: { slug: string | number; file: string | number; at: number } | null = null;

  const sendAll = () => {
    const at = o.now();
    if (queue.length) lastSent = at;
    while (queue.length) {
      const events = queue.splice(0, MAX_BATCH).map(({ t, ...e }) => ({ ...e, age: Math.max(0, Math.round(at - t)) }));
      o.send(JSON.stringify({ events }));
    }
  };

  /** Sends now if the last send was long enough ago, otherwise once it is. */
  const flush = () => {
    if (!queue.length) return;
    const wait = lastSent + FLUSH_DELAY_MS - o.now();
    if (wait <= 0) return sendAll();
    if (timer) return;
    timer = true;
    schedule(() => {
      timer = false;
      flush();
    }, wait);
  };

  const track = (name: EventName, props: Props = {}) => {
    const t = o.now();
    if (name === 'photo_open') {
      if (open) track('photo_close', { slug: open.slug, file: open.file });
      open = { slug: props.slug ?? '', file: props.file ?? '', at: t };
    } else if (name === 'photo_close') {
      if (!open) return;
      props = { slug: open.slug, file: open.file, dwell: Math.round(t - open.at) };
      open = null;
    }
    queue.push({ ...props, name, path: safePath(o.path()), t });
    if (queue.length >= MAX_BATCH) flush();
    else if (!timer) {
      timer = true;
      schedule(() => {
        timer = false;
        flush();
      }, FLUSH_DELAY_MS);
    }
  };

  return {
    track,
    flush,
    end() {
      if (open) track('photo_close');
      sendAll();
    },
  };
}

/** sendBeacon with a string body (text/plain, no CORS preflight), falling back to fetch keepalive. */
export function beacon(endpoint: string, nav: Navigator, f: typeof fetch): Send {
  return (body) => {
    if (nav.sendBeacon?.(endpoint, body)) return;
    f(endpoint, { method: 'POST', body, keepalive: true, credentials: 'omit', mode: 'no-cors' }).catch(() => {});
  };
}

/** Wires the tracker to the page. Returns it, or null when tracking is off for this visitor. */
export function start(endpoint: string, win: Window = window, send?: Send): Tracker | null {
  const nav = win.navigator as Navigator & PrivacySignals;
  if (!endpoint || !shouldTrack(nav)) return null;
  const doc = win.document;
  const loc = win.location;
  const tracker = createTracker({
    send: send ?? beacon(endpoint, nav, win.fetch.bind(win)),
    now: () => Date.now(),
    path: () => loc.pathname,
    schedule: (fn, ms) => win.setTimeout(fn, ms),
  });

  let first = true;
  const pageview = () => {
    const props: Props = { sw: win.screen.width, sh: win.screen.height };
    if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(nav.language)) props.lang = nav.language;
    // Only the page the visitor landed on has a meaningful referrer and campaign source.
    if (first) {
      const ref = referrerHost(doc.referrer, loc.hostname);
      const src = campaignSource(loc.search);
      if (ref) props.ref = ref;
      if (src) props.src = src;
    }
    first = false;
    tracker.track('pageview', props);
  };

  pageview();
  // With Astro's ClientRouter, later navigations don't reload the page: each one swaps the document,
  // then fires astro:page-load. The router also fires astro:page-load on the first load, which the
  // pageview above already counted, so only a page-load that follows a swap is a new pageview.
  let swapped = false;
  doc.addEventListener('astro:after-swap', () => (swapped = true));
  doc.addEventListener('astro:page-load', () => {
    if (!swapped) return;
    swapped = false;
    pageview();
  });

  doc.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    if (!target?.closest) return;
    const tagged = target.closest('[data-analytics]');
    const ev = tagged && eventFromElement(tagged);
    if (ev) return tracker.track(ev.name, ev.props);
    const link = target.closest<HTMLAnchorElement>('a[href]');
    const host = link?.hostname.toLowerCase() ?? '';
    if (HOST_RE.test(host) && host !== loc.hostname) {
      tracker.track('outbound', { host });
    }
  });

  doc.addEventListener('analytics', (e) => {
    const detail = ((e as CustomEvent).detail ?? {}) as Props;
    const name = detail.name as EventName;
    if (!EVENT_NAMES.includes(name)) return;
    // Only the documented fields travel; anything else would make the Worker skip the event.
    const props: Props = {};
    for (const f of FIELDS) if (detail[f] !== undefined) props[f] = detail[f];
    tracker.track(name, props);
  });

  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') tracker.flush();
  });
  win.addEventListener('pagehide', () => tracker.end());
  return tracker;
}
