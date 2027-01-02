import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isEnabled } from '../../config/features';
import {
  CSP_REPORT_ONLY,
  cspHash,
  parsePolicy,
  policyHeader,
  siteHeaders,
  type VercelConfig,
} from '../../scripts/csp.ts';
import { DEFAULT_GALLERY_BASE } from '../../src/lib/gallery-base';
import { IFRAME_API_SRC } from '../../src/music/spotify';
import { THEME_INIT_SCRIPT } from '../../src/lib/theme';

// Security headers Vercel sends on every response (docs/SECURITY.md).
const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as VercelConfig;
const headers = new Map(siteHeaders(config).map((h) => [h.key, h.value]));
const csp = parsePolicy(policyHeader(config).value);

describe('vercel.json security headers', () => {
  it('sends HSTS for two years with subdomains, without preload', () => {
    const hsts = headers.get('Strict-Transport-Security');
    expect(hsts).toBe('max-age=63072000; includeSubDomains');
    expect(hsts).not.toMatch(/preload/);
  });

  it('sends nosniff, the referrer policy and frame denial', () => {
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
  });

  it('denies device features and delegates only autoplay and encrypted media to Spotify', () => {
    const policy = new Map(
      (headers.get('Permissions-Policy') ?? '').split(/,\s*/).map((p) => p.split('=') as [string, string]),
    );
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'display-capture']) {
      expect(policy.get(feature), feature).toBe('()');
    }
    const spotify = `(self "${new URL(IFRAME_API_SRC).origin}")`;
    expect(policy.get('autoplay')).toBe(spotify);
    expect(policy.get('encrypted-media')).toBe(spotify);
    const allowed = [...policy].filter(([, v]) => v !== '()').map(([k]) => k);
    expect(allowed.sort()).toEqual(['autoplay', 'encrypted-media']);
  });
});

describe('content security policy', () => {
  it('is report-only until launch', () => {
    expect(policyHeader(config).key).toBe(CSP_REPORT_ONLY);
  });

  it('never allows unsafe-inline, unsafe-eval or unsafe-hashes', () => {
    for (const [name, sources] of csp) {
      for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'"]) {
        expect(sources, name).not.toContain(bad);
      }
    }
  });

  it('allows only the site and the services it uses', () => {
    const spotify = new URL(IFRAME_API_SRC).origin;
    const turnstile = 'https://challenges.cloudflare.com';
    const hosts = (name: string) => (csp.get(name) ?? []).filter((s) => !s.startsWith("'sha"));
    expect(hosts('default-src')).toEqual(["'self'"]);
    // The IFrame API loader at open.spotify.com injects the real script from Spotify's CDN.
    expect(hosts('script-src')).toEqual(["'self'", spotify, 'https://embed-cdn.spotifycdn.com', turnstile]);
    expect(hosts('style-src')).toEqual(["'self'"]);
    // style="…" attributes are reported now and blocked once enforced; docs/SECURITY.md has the follow-up.
    expect(hosts('style-src-attr')).toEqual(["'none'"]);
    expect(hosts('img-src')).toEqual(["'self'", DEFAULT_GALLERY_BASE]);
    expect(hosts('font-src')).toEqual(["'self'"]);
    expect(hosts('connect-src')).toEqual([
      "'self'",
      'https://contact.paulkallarackel.com',
      'https://stats.paulkallarackel.com',
    ]);
    expect(hosts('frame-src')).toEqual([spotify, turnstile]);
    expect(hosts('object-src')).toEqual(["'none'"]);
    expect(hosts('base-uri')).toEqual(["'self'"]);
    expect(hosts('form-action')).toEqual(["'self'", 'https://contact.paulkallarackel.com']);
    expect(hosts('frame-ancestors')).toEqual(["'none'"]);
  });

  it('allows the theme script by its hash', () => {
    if (!isEnabled('themeToggle')) return;
    expect(csp.get('script-src')).toContain(cspHash(THEME_INIT_SCRIPT));
  });
});
