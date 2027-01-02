import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { analyticsEnabled } from '../../src/lib/analytics-flag';
import {
  beacon,
  campaignSource,
  createTracker,
  EVENT_NAMES,
  FLUSH_DELAY_MS,
  HOST_RE,
  MAX_BATCH,
  referrerHost,
  safePath,
  shouldTrack,
} from '../../src/lib/analytics';

const CLIENT = resolve('src/lib/analytics.ts');
const SIZE_BUDGET_GZIP = 2048;

function manualTracker(start = 1000) {
  let now = start;
  const sent: Array<{ events: Array<Record<string, unknown>> }> = [];
  const timers: Array<() => void> = [];
  const tracker = createTracker({
    send: (body) => sent.push(JSON.parse(body)),
    now: () => now,
    path: () => '/gallery',
    schedule: (fn) => timers.push(fn),
  });
  return {
    tracker,
    sent,
    timers,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('shouldTrack', () => {
  it('respects GPC, DNT and automation', () => {
    expect(shouldTrack({})).toBe(true);
    expect(shouldTrack({ doNotTrack: '0' })).toBe(true);
    expect(shouldTrack({ globalPrivacyControl: true })).toBe(false);
    expect(shouldTrack({ doNotTrack: '1' })).toBe(false);
    expect(shouldTrack({ webdriver: true })).toBe(false);
  });
});

describe('referrerHost and campaignSource', () => {
  it('keeps only an external host', () => {
    expect(referrerHost('https://l.instagram.com/?u=x', 'portfolio.paulkallarackel.com')).toBe('l.instagram.com');
    expect(referrerHost('https://portfolio.paulkallarackel.com/gallery', 'portfolio.paulkallarackel.com')).toBe('');
    expect(referrerHost('', 'portfolio.paulkallarackel.com')).toBe('');
    expect(referrerHost('not a url', 'x')).toBe('');
    expect(referrerHost('http://[::1]:8080/', 'x')).toBe('');
  });

  it('reads utm_source, then ref, sanitised', () => {
    expect(campaignSource('?utm_source=Instagram&ref=x')).toBe('instagram');
    expect(campaignSource('?ref=ig-bio')).toBe('ig-bio');
    expect(campaignSource('?ref=<script>')).toBe('script');
    expect(campaignSource('?ref=--')).toBe('');
    expect(campaignSource(`?ref=${'a'.repeat(80)}`)).toHaveLength(40);
    expect(campaignSource('')).toBe('');
  });
});

describe('safePath', () => {
  it('keeps normal paths and encodes what the Worker rejects', () => {
    expect(safePath('/gallery/2026-11-30-concert-lumen-kid')).toBe('/gallery/2026-11-30-concert-lumen-kid');
    expect(safePath("/it's")).toBe('/it%27s');
    expect(safePath('/a(b)')).toBe('/a(b)');
    expect(safePath(`/${'a'.repeat(300)}`)).toHaveLength(200);
  });
});

describe('createTracker', () => {
  it('batches events and sends after the delay, with age instead of a timestamp', () => {
    const { tracker, sent, timers, advance } = manualTracker();
    tracker.track('pageview', { sw: 390 });
    advance(300);
    tracker.track('filter', { key: 'artist', value: 'Lumen Kid' });
    expect(timers).toHaveLength(1);
    expect(sent).toHaveLength(0);
    advance(FLUSH_DELAY_MS);
    timers[0]?.();
    expect(sent).toEqual([
      {
        events: [
          { name: 'pageview', path: '/gallery', sw: 390, age: FLUSH_DELAY_MS + 300 },
          { name: 'filter', path: '/gallery', key: 'artist', value: 'Lumen Kid', age: FLUSH_DELAY_MS },
        ],
      },
    ]);
  });

  it('sends at once when the batch is full', () => {
    const { tracker, sent } = manualTracker();
    for (let i = 0; i < MAX_BATCH; i++) tracker.track('share', { slug: 'lumen-kid', file: 'a.jpg', method: 'copy' });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.events).toHaveLength(MAX_BATCH);
  });

  it('times photo dwell from open to close', () => {
    const { tracker, sent, advance } = manualTracker();
    tracker.track('photo_open', { slug: 'lumen-kid', file: 'a.jpg' });
    advance(4200);
    tracker.track('photo_close');
    tracker.flush();
    expect(sent[0]?.events.map((e) => [e.name, e.dwell])).toEqual([
      ['photo_open', undefined],
      ['photo_close', 4200],
    ]);
    expect(sent[0]?.events[1]).toMatchObject({ slug: 'lumen-kid', file: 'a.jpg' });
  });

  it('closes the previous photo when another opens, ignores a stray close, and closes on end()', () => {
    const { tracker, sent, advance } = manualTracker();
    tracker.track('photo_close');
    tracker.track('photo_open', { slug: 's', file: 'a.jpg' });
    advance(1000);
    tracker.track('photo_open', { slug: 's', file: 'b.jpg' });
    advance(2500);
    tracker.end();
    expect(sent[0]?.events.map((e) => `${e.name}:${e.file}:${e.dwell ?? ''}`)).toEqual([
      'photo_open:a.jpg:',
      'photo_close:a.jpg:1000',
      'photo_open:b.jpg:',
      'photo_close:b.jpg:2500',
    ]);
  });

  it('flush() keeps an open photo open', () => {
    const { tracker, sent } = manualTracker();
    tracker.track('photo_open', { slug: 's', file: 'a.jpg' });
    tracker.flush();
    expect(sent[0]?.events.map((e) => e.name)).toEqual(['photo_open']);
  });

  it('flush with nothing queued sends nothing', () => {
    const { tracker, sent } = manualTracker();
    tracker.flush();
    expect(sent).toHaveLength(0);
  });
});

describe('beacon', () => {
  it('uses sendBeacon, and fetch keepalive when the beacon is refused', async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const ok = beacon('https://stats.example/e', { sendBeacon: () => true } as unknown as Navigator, f);
    ok('{}');
    expect(f).not.toHaveBeenCalled();
    const refused = beacon('https://stats.example/e', { sendBeacon: () => false } as unknown as Navigator, f);
    refused('{"events":[]}');
    expect(f).toHaveBeenCalledWith(
      'https://stats.example/e',
      expect.objectContaining({ keepalive: true, credentials: 'omit' }),
    );
    const failing = vi.fn(async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    beacon('https://stats.example/e', {} as Navigator, failing)('{}');
    expect(failing).toHaveBeenCalled();
  });
});

describe('contract with the Worker', () => {
  it('sends exactly the event names the Worker accepts', () => {
    const worker = readFileSync(resolve('analytics/src/events.ts'), 'utf8');
    const block = /EVENT_NAMES = \[([^\]]+)\]/.exec(worker)?.[1] ?? '';
    const names = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(names).toEqual([...EVENT_NAMES]);
  });

  it('uses exactly the Worker’s host pattern', () => {
    const worker = readFileSync(resolve('analytics/src/events.ts'), 'utf8');
    const pattern = /export const HOST_RE = (\/.+\/);/.exec(worker)?.[1];
    expect(pattern).toBeTruthy();
    expect(String(HOST_RE)).toBe(pattern);
    for (const bad of ['a..b', '-x.com', 'x-.com', '[::1]']) expect(HOST_RE.test(bad), bad).toBe(false);
  });

  it('uses no cookies or web storage', () => {
    const source = readFileSync(CLIENT, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(source).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB/);
  });
});

describe('size budget', () => {
  it(`the minified client is under ${SIZE_BUDGET_GZIP} bytes gzipped`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'analytics-size-'));
    try {
      const entry = join(dir, 'entry.ts');
      writeFileSync(entry, `import { start } from ${JSON.stringify(CLIENT)};\nstart('https://stats.example/e');\n`);
      const out = await build({
        configFile: false,
        logLevel: 'silent',
        build: { write: false, minify: true, lib: { entry, formats: ['es'], fileName: 'a' } },
      });
      const outputs = (Array.isArray(out) ? out : [out]) as Array<{ output: Array<{ type: string; code?: string }> }>;
      const code = outputs
        .flatMap((o) => o.output)
        .map((c) => (c.type === 'chunk' ? (c.code ?? '') : ''))
        .join('');
      const size = gzipSync(code).length;
      expect(code.length).toBeGreaterThan(500);
      expect(size).toBeLessThan(SIZE_BUDGET_GZIP);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('analyticsEnabled', () => {
  it('follows the flag, and the e2e test build switch only when it is exactly "true"', () => {
    expect(analyticsEnabled({ analytics: { enabled: true } }, {})).toBe(true);
    expect(analyticsEnabled({ analytics: { enabled: false } }, {})).toBe(false);
    expect(analyticsEnabled({ analytics: { enabled: false } }, { TEST_ANALYTICS_ON: 'true' })).toBe(true);
    expect(analyticsEnabled({ analytics: { enabled: false } }, { TEST_ANALYTICS_ON: '1' })).toBe(false);
    expect(analyticsEnabled({ analytics: { enabled: false } }, undefined)).toBe(false);
  });
});

describe('send throttle', () => {
  it('holds a flush that comes less than FLUSH_DELAY_MS after a send, and sends it when the time is up', () => {
    const { tracker, sent, timers, advance } = manualTracker();
    tracker.track('pageview');
    tracker.flush(); // first send: nothing sent before, so it goes at once
    expect(sent).toHaveLength(1);
    advance(2000);
    tracker.track('filter', { key: 'artist', value: 'Lumen Kid' });
    tracker.flush(); // tab hidden 2 s later: held
    tracker.flush();
    expect(sent).toHaveLength(1);
    advance(FLUSH_DELAY_MS - 2000);
    for (const fn of timers.splice(0)) fn();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.events.map((e) => e.name)).toEqual(['filter']);
  });

  it('never sends twice within FLUSH_DELAY_MS except on end()', () => {
    const { tracker, sent, timers, advance } = manualTracker();
    for (let i = 0; i < MAX_BATCH; i++) tracker.track('share', { slug: 's', file: 'a.jpg', method: 'copy' });
    expect(sent).toHaveLength(1);
    advance(1000);
    for (let i = 0; i < MAX_BATCH; i++) tracker.track('share', { slug: 's', file: 'b.jpg', method: 'copy' });
    tracker.flush();
    for (const fn of timers.splice(0)) fn(); // an early timer re-checks and waits again
    expect(sent).toHaveLength(1);
    tracker.end();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.events).toHaveLength(MAX_BATCH);
  });

  it('flush with nothing queued does nothing', () => {
    const { tracker, sent, timers } = manualTracker();
    tracker.flush();
    expect(sent).toHaveLength(0);
    expect(timers).toHaveLength(0);
  });
});
