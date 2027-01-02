import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { isEnabled } from '../../config/features';
import { parsePolicy, policyHeader, siteHeaders, type VercelConfig } from '../../scripts/csp.ts';

/*
 * `astro preview` doesn't send vercel.json's headers, so these tests add them to every page response
 * themselves, then load each built page and record Content Security Policy violations. The full policy is
 * report-only, so a violation doesn't break the page, but it would once enforced. See docs/SECURITY.md.
 */

const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as VercelConfig;
const headers = Object.fromEntries(siteHeaders(config).map((h) => [h.key.toLowerCase(), h.value]));
const policy = parsePolicy(policyHeader(config).value);

/** Every built page as a URL path: dist/index.html → /, dist/about/index.html → /about/. */
function builtRoutes(): string[] {
  return readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => relative('dist', join(e.parentPath, e.name)).split(sep).join('/'))
    .map((f) => `/${f.replace(/(^|\/)index\.html$/, '$1')}`)
    .sort();
}

type Violation = { directive: string; blocked: string; sample: string };

/** Adds vercel.json's headers to page responses and collects securitypolicyviolation events. */
async function withVercelHeaders(page: Page) {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: Violation[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__cspViolations.push({
        directive: e.effectiveDirective || e.violatedDirective,
        blocked: e.blockedURI,
        sample: e.sample,
      });
    });
  });
}

const violations = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cspViolations: Violation[] }).__cspViolations);

/**
 * style="…" attributes break `style-src-attr 'none'`. Like `npm run csp:check`, they're a warning for now
 * (noted on the test, not failing it) until they move into classes. See docs/SECURITY.md.
 */
function failing(found: Violation[], route: string): Violation[] {
  const attrs = found.filter((v) => v.directive === 'style-src-attr');
  if (attrs.length) {
    test.info().annotations.push({ type: 'warning', description: `${route}: ${attrs.length} style attribute(s)` });
  }
  return found.filter((v) => v.directive !== 'style-src-attr');
}

// One Chromium and one WebKit project is enough: the policy is the same on every device.
test.beforeEach(() => {
  test.skip(!['laptop', 'iphone-15'].includes(test.info().project.name), 'runs on laptop and iphone-15 only');
});

test.describe('content security policy', () => {
  test('every built page loads with no violations', async ({ page }) => {
    await withVercelHeaders(page);
    const routes = builtRoutes();
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const response = await page.goto(route);
      expect(response?.headers()['content-security-policy-report-only'], route).toBe(
        headers['content-security-policy-report-only'],
      );
      await page.waitForLoadState('load');
      expect(failing(await violations(page), route), route).toEqual([]);
    }
  });

  test('every inline script and style on each page has its hash in the policy', async ({ page }) => {
    const scriptSrc = policy.get('script-src') ?? [];
    const styleSrc = policy.get('style-src') ?? [];
    const hash = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
    for (const route of builtRoutes()) {
      await page.goto(route);
      const inline = await page.evaluate(() => ({
        scripts: [...document.querySelectorAll('script:not([src])')]
          .filter((s) => ['', 'module', 'text/javascript'].includes(s.getAttribute('type') ?? ''))
          .map((s) => s.textContent ?? ''),
        styles: [...document.querySelectorAll('style')].map((s) => s.textContent ?? ''),
      }));
      for (const s of inline.scripts) expect(scriptSrc, `${route} script`).toContain(hash(s));
      for (const s of inline.styles) expect(styleSrc, `${route} style`).toContain(hash(s));
    }
  });

  test('the check catches an inline script with no hash, and a style attribute', async ({ page }) => {
    await withVercelHeaders(page);
    await page.route('**/__csp-probe', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers,
        body: '<!doctype html><title>probe</title><script>window.ran = true</script><p style="color:red">x</p>',
      }),
    );
    await page.goto('/__csp-probe');
    await expect
      .poll(async () => (await violations(page)).map((v) => v.directive).sort())
      .toEqual(['script-src-elem', 'style-src-attr']);
    expect(failing(await violations(page), '/__csp-probe')).toHaveLength(1);
    // Report-only: the script still runs, it's only reported.
    expect(await page.evaluate(() => (window as unknown as { ran?: boolean }).ran)).toBe(true);
  });

  test('the theme still initialises under the policy', async ({ page }) => {
    test.skip(!isEnabled('themeToggle'), 'no theme script without the toggle');
    await withVercelHeaders(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(failing(await violations(page), '/')).toEqual([]);
  });
});
