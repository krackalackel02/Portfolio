import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Analytics from '../../src/components/Analytics.astro';
import { eventFromElement, start, type Tracker } from '../../src/lib/analytics';

type Batch = { events: Array<Record<string, unknown>> };

let sent: Batch[];
let tracker: Tracker | null;
// Listeners from earlier tests stay on the shared document, so each test gets its own sink.
let send: (body: string) => void;
const events = () => sent.flatMap((b) => b.events);

beforeEach(() => {
  const mine: Batch[] = [];
  sent = mine;
  send = (body) => void mine.push(JSON.parse(body) as Batch);
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/gallery?utm_source=instagram');
});

afterEach(() => {
  vi.restoreAllMocks();
});

function setNavigator(props: Record<string, unknown>) {
  for (const [k, v] of Object.entries(props)) {
    Object.defineProperty(window.navigator, k, { value: v, configurable: true });
  }
}

describe('start', () => {
  beforeEach(() => {
    setNavigator({ webdriver: false, doNotTrack: null, globalPrivacyControl: undefined, language: 'en-GB' });
  });

  it('sends a pageview with screen size, language and campaign source on flush', () => {
    tracker = start('https://stats.example/e', window, send);
    tracker?.flush();
    expect(events()).toEqual([
      expect.objectContaining({
        name: 'pageview',
        path: '/gallery',
        lang: 'en-GB',
        src: 'instagram',
        sw: expect.any(Number),
      }),
    ]);
  });

  /** What Astro's ClientRouter does on a client-side navigation: swap the document, then page-load. */
  const navigate = (path: string) => {
    window.history.pushState(null, '', path);
    document.dispatchEvent(new Event('astro:after-swap'));
    document.dispatchEvent(new Event('astro:page-load'));
  };

  it("doesn't count the router's astro:page-load on the first load twice", () => {
    tracker = start('https://stats.example/e', window, send);
    document.dispatchEvent(new Event('astro:page-load'));
    tracker?.flush();
    expect(events().map((e) => `${e.name} ${e.path}`)).toEqual(['pageview /gallery']);
  });

  it('sends a pageview for each client-side navigation, including back to the same page', () => {
    tracker = start('https://stats.example/e', window, send);
    document.dispatchEvent(new Event('astro:page-load'));
    navigate('/contact');
    navigate('/contact');
    // A page-load without a swap (no navigation) adds nothing.
    document.dispatchEvent(new Event('astro:page-load'));
    tracker?.flush();
    expect(events().map((e) => `${e.name} ${e.path}`)).toEqual([
      'pageview /gallery',
      'pageview /contact',
      'pageview /contact',
    ]);
  });

  it('sends the referrer and campaign source only with the first pageview of a page load', () => {
    Object.defineProperty(document, 'referrer', { value: 'https://l.instagram.com/', configurable: true });
    tracker = start('https://stats.example/e', window, send);
    navigate('/contact?utm_source=newsletter');
    tracker?.flush();
    const [first, second] = events();
    expect(first).toMatchObject({ ref: 'l.instagram.com', src: 'instagram' });
    expect(second).not.toHaveProperty('ref');
    expect(second).not.toHaveProperty('src');
    Object.defineProperty(document, 'referrer', { value: '', configurable: true });
  });

  it('tracks clicks on data-analytics elements with their fields', () => {
    document.body.innerHTML = `
      <button data-analytics="photo_open" data-analytics-slug="lumen-kid" data-analytics-file="a.jpg"><span id="inner">Open</span></button>
      <button data-analytics="photo_close" id="close">Close</button>
      <a href="#" data-analytics="download" data-analytics-slug="lumen-kid" data-analytics-file="a.jpg" id="dl">Download</a>
      <button data-analytics="not-an-event" id="bogus">Nope</button>`;
    tracker = start('https://stats.example/e', window, send);
    document.getElementById('inner')?.click();
    document.getElementById('dl')?.click();
    document.getElementById('close')?.click();
    document.getElementById('bogus')?.click();
    tracker?.flush();
    expect(events().map((e) => e.name)).toEqual(['pageview', 'photo_open', 'download', 'photo_close']);
    expect(events()[1]).toMatchObject({ slug: 'lumen-kid', file: 'a.jpg' });
    expect(events()[3]).toMatchObject({ slug: 'lumen-kid', file: 'a.jpg', dwell: expect.any(Number) });
  });

  it('tracks outbound links by host only', () => {
    document.body.innerHTML = `<a id="out" href="https://www.instagram.com/example/?x=1">IG</a><a id="in" href="/about">About</a>
      <a id="tagged" href="https://gallery.paulkallarackel.com/lumen-kid/a.jpg" data-analytics="download" data-analytics-slug="lumen-kid" data-analytics-file="a.jpg">Download</a>`;
    tracker = start('https://stats.example/e', window, send);
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener('click', stop);
    document.getElementById('out')?.click();
    document.getElementById('in')?.click();
    document.getElementById('tagged')?.click();
    document.removeEventListener('click', stop);
    tracker?.flush();
    expect(events().filter((e) => e.name === 'outbound')).toEqual([
      expect.objectContaining({ host: 'www.instagram.com' }),
    ]);
    // A tagged link sends its own event only, never a second outbound one.
    expect(events().filter((e) => e.name === 'download')).toHaveLength(1);
  });

  it('accepts programmatic events through the analytics CustomEvent', () => {
    tracker = start('https://stats.example/e', window, send);
    document.dispatchEvent(
      new CustomEvent('analytics', { detail: { name: 'filter', key: 'artist', value: 'Lumen Kid', volume: 7 } }),
    );
    document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'bogus' } }));
    document.dispatchEvent(new CustomEvent('analytics'));
    tracker?.flush();
    expect(events().map((e) => e.name)).toEqual(['pageview', 'filter']);
    expect(events()[1]).toMatchObject({ key: 'artist', value: 'Lumen Kid' });
    expect(events()[1]).not.toHaveProperty('volume');
  });

  it('flushes when the tab is hidden but keeps the photo open, and closes it on pagehide', () => {
    tracker = start('https://stats.example/e', window, send);
    document.dispatchEvent(
      new CustomEvent('analytics', { detail: { name: 'photo_open', slug: 'lumen-kid', file: 'a.jpg' } }),
    );
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sent).toHaveLength(1);
    expect(events().map((e) => e.name)).toEqual(['pageview', 'photo_open']);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    window.dispatchEvent(new Event('pagehide'));
    expect(sent).toHaveLength(2);
    expect(sent[1]?.events).toEqual([expect.objectContaining({ name: 'photo_close', file: 'a.jpg' })]);
  });

  it('does nothing under GPC, DNT, automation or without an endpoint', () => {
    expect(start('', window, send)).toBeNull();
    for (const signals of [{ globalPrivacyControl: true }, { doNotTrack: '1' }, { webdriver: true }]) {
      setNavigator({ webdriver: false, doNotTrack: null, globalPrivacyControl: undefined, ...signals });
      expect(start('https://stats.example/e', window, send)).toBeNull();
    }
    expect(sent).toHaveLength(0);
  });

  it('omits an unusual language tag rather than failing the batch', () => {
    setNavigator({ language: 'x' });
    tracker = start('https://stats.example/e', window, send);
    tracker?.flush();
    expect(events()[0]).not.toHaveProperty('lang');
  });

  it('never touches cookies or web storage', () => {
    const cookie = vi.spyOn(document, 'cookie', 'set');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    tracker = start('https://stats.example/e', window, send);
    document.dispatchEvent(new CustomEvent('analytics', { detail: { name: 'filter', key: 'artist', value: 'x' } }));
    tracker?.flush();
    expect(cookie).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('defaults to sendBeacon', () => {
    const beaconSpy = vi.fn(() => true);
    setNavigator({ sendBeacon: beaconSpy });
    start('https://stats.example/e', window)?.flush();
    expect(beaconSpy).toHaveBeenCalledWith('https://stats.example/e', expect.stringContaining('"pageview"'));
  });
});

describe('eventFromElement', () => {
  it('reads only allowed fields', () => {
    const el = document.createElement('button');
    el.setAttribute('data-analytics', 'share');
    el.setAttribute('data-analytics-method', 'copy');
    el.setAttribute('data-analytics-secret', 'x');
    expect(eventFromElement(el)).toEqual({ name: 'share', props: { method: 'copy' } });
  });
});

describe('Analytics component', () => {
  let container: AstroContainer;
  beforeAll(async () => {
    container = await AstroContainer.create();
  });

  it('renders the config block and module script when enabled', async () => {
    const html = await container.renderToString(Analytics, {
      props: { enabled: true, endpoint: 'https://stats.example/e' },
    });
    expect(html).toContain('id="analytics-config"');
    expect(html).toContain('{"endpoint":"https://stats.example/e"}');
    expect(html).toMatch(/<script type="module"/);
  });

  it('renders nothing when the flag is off or there is no endpoint', async () => {
    expect((await container.renderToString(Analytics, { props: { enabled: false } })).trim()).toBe('');
    expect((await container.renderToString(Analytics, { props: { enabled: true, endpoint: '' } })).trim()).toBe('');
  });
});
