import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isEnabled } from '../../config/features';
import {
  ADMIN_SOURCE,
  adminPolicy,
  adminPolicyHeader,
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

describe('admin content security policy', () => {
  const admin = adminPolicyHeader(config);
  const adminCsp = parsePolicy(admin.value);
  const hosts = (name: string) => (adminCsp.get(name) ?? []).filter((s) => !s.startsWith("'sha"));

  it('is report-only, and is the site policy plus the Clerk and admin API sources', () => {
    expect(admin.key).toBe(CSP_REPORT_ONLY);
    expect(admin.value).toBe(adminPolicy(policyHeader(config).value));
  });

  it('comes after the site-wide rule, so it replaces the site policy on /admin/', () => {
    const sources = (config.headers ?? []).map((h) => h.source);
    expect(sources.indexOf(ADMIN_SOURCE)).toBeGreaterThan(sources.indexOf('/(.*)'));
    const rule = config.headers?.find((h) => h.source === ADMIN_SOURCE);
    expect(rule?.headers.map((h) => h.key)).toEqual([CSP_REPORT_ONLY]);
  });

  it('allows the Clerk Frontend API, Clerk images and the admin API', () => {
    const clerk = ['https://*.clerk.accounts.dev', 'https://clerk.paulkallarackel.com'];
    for (const host of clerk) {
      expect(hosts('script-src')).toContain(host);
      expect(hosts('connect-src')).toContain(host);
    }
    expect(hosts('connect-src')).toContain('https://admin-api.paulkallarackel.com');
    expect(hosts('img-src')).toEqual(["'self'", DEFAULT_GALLERY_BASE, 'https://img.clerk.com']);
    expect(hosts('worker-src')).toEqual(["'self'", 'blob:']);
  });

  it('keeps the Clerk hosts off the rest of the site', () => {
    for (const [, sources] of csp) {
      expect(sources.join(' ')).not.toMatch(/clerk|admin-api/);
    }
  });

  it('never allows unsafe-inline, unsafe-eval or unsafe-hashes', () => {
    for (const [name, sources] of adminCsp) {
      for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'"]) {
        expect(sources, name).not.toContain(bad);
      }
    }
  });
});
