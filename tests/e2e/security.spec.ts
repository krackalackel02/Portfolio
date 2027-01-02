import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { isEnabled } from '../../config/features';
import {
  EXECUTABLE_SCRIPT_TYPES,
  cspHash,
  parsePolicy,
  policyHeader,
  siteHeaders,
  type VercelConfig,
} from '../../scripts/csp.ts';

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
  // Tests are listed before Playwright's web server builds the site, so on a clean checkout build it
  // here first. Workers load this file after the server is up, when dist/ already exists.
  if (!existsSync('dist/index.html')) execSync('npm run build', { stdio: 'inherit' });
  return readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => relative('dist', join(e.parentPath, e.name)).split(sep).join('/'))
    .map((f) => `/${f.replace(/(^|\/)index\.html$/, '$1')}`)
    .sort();
}

const ROUTES = builtRoutes();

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
  for (const route of ROUTES) {
    test(`${route} loads with no violations`, async ({ page }) => {
      await withVercelHeaders(page);
      const response = await page.goto(route);
      expect(response?.headers()['content-security-policy-report-only']).toBe(
        headers['content-security-policy-report-only'],
      );
      await page.waitForLoadState('load');
      expect(failing(await violations(page), route)).toEqual([]);
    });

    test(`${route} has a hash in the policy for every inline script and style`, async ({ page }) => {
      await page.goto(route);
      const inline = await page.evaluate(
        (types) => ({
          scripts: [...document.querySelectorAll('script:not([src])')]
            .filter((s) => types.includes((s.getAttribute('type') ?? '').trim().toLowerCase()))
            .map((s) => s.textContent ?? ''),
          styles: [...document.querySelectorAll('style')].map((s) => s.textContent ?? ''),
        }),
        [...EXECUTABLE_SCRIPT_TYPES],
      );
      for (const s of inline.scripts) expect(policy.get('script-src'), 'inline script').toContain(cspHash(s));
      for (const s of inline.styles) expect(policy.get('style-src'), 'inline style').toContain(cspHash(s));
    });
  }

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
