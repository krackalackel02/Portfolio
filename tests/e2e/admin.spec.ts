import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_BASE_URL, FAKE_ADMIN_API, FAKE_CLERK_HOST } from './support/admin-build';
import { STUB_TOKEN, STUB_USER_KEY } from './support/clerk-stub';

// The shipped site (features.admin off) has no admin page at all.
test.describe('admin off', () => {
  test('/admin/ is not built and the site never loads Clerk', async ({ page }) => {
    const clerk: string[] = [];
    await page.route(/clerk/, (route) => {
      clerk.push(route.request().url());
      return route.abort();
    });
    const res = await page.goto('/admin/');
    expect(res?.status()).toBe(404);
    await page.goto('/');
    expect(clerk).toEqual([]);
  });

  test('no page links to /admin/, the footer included', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'admin' })).toHaveCount(0);
    await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
  });
});

const ADMIN = { id: 'user_stub000admin', email: 'admin@example.com' };

async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

/**
 * Serves the fake Clerk UI script, refuses anything else on a Clerk host, and answers GET /me. Returns the
 * Authorization headers the API saw.
 */
async function stubNetwork(page: Page, me: { status: number; body?: unknown } = { status: 200 }) {
  const authHeaders: (string | null)[] = [];
  await page.route(`https://${FAKE_CLERK_HOST}/**`, (route) =>
    /\/npm\/@clerk\/ui@[\d.]+\/dist\/ui\.browser\.js$/.test(route.request().url())
      ? route.fulfill({ contentType: 'text/javascript', body: 'window.__internal_ClerkUICtor = function () {};' })
      : route.abort(),
  );
  await page.route(`${FAKE_ADMIN_API}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    authHeaders.push(req.headers()['authorization'] ?? null);
    const headers = { 'Access-Control-Allow-Origin': ADMIN_BASE_URL, 'Content-Type': 'application/json' };
    const body = me.body ?? (me.status === 200 ? { userId: ADMIN.id, email: ADMIN.email } : { error: 'forbidden' });
    return route.fulfill({ status: me.status, headers, body: JSON.stringify(body) });
  });
  return authHeaders;
}

const signIn = (page: Page) =>
  page.addInitScript(([key, user]) => localStorage.setItem(key, JSON.stringify(user)), [STUB_USER_KEY, ADMIN] as const);

test.describe('admin test build', () => {
  test.use({ baseURL: ADMIN_BASE_URL });

  test('is noindex and missing from the sitemap and the main nav', async ({ page, request }) => {
    await stubNetwork(page);
    const res = await page.goto('/admin/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle('Admin · Paul Kallarackel');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('navigation', { name: 'Main' }).locator('a[href^="/admin"]')).toHaveCount(0);
    const sitemap = await (await request.get('/sitemap-0.xml')).text();
    expect(sitemap).toContain('<loc>');
    expect(sitemap).not.toContain('/admin');
  });

  test('the footer links to the admin page, last and nofollow', async ({ page }) => {
    await stubNetwork(page);
    await page.goto('/');
    const footerNav = page.getByRole('navigation', { name: 'Footer' });
    const link = footerNav.getByRole('link', { name: 'admin' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('rel', 'nofollow');
    await expect(footerNav.getByRole('link').last()).toHaveText('admin');
    await link.click();
    await expect(page).toHaveURL(`${ADMIN_BASE_URL}/admin/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('admin');
  });

  test('signed out: shows the sign-in form without sign-up', async ({ page }) => {
    await stubNetwork(page);
    await page.goto('/admin/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('admin');
    await expect(page.locator('[data-admin]')).toHaveAttribute('data-admin-state', 'signed-out');
    await expect(page.getByLabel('email address')).toBeVisible();
    const props = JSON.parse((await page.locator('[data-admin-signin]').getAttribute('data-stub-sign-in-props'))!);
    expect(props).toMatchObject({ withSignUp: false });
    await expect(page.getByText(/sign up/i)).toHaveCount(0);
    await expect(page.locator('[data-admin-shell]')).toBeHidden();
  });

  test('signing in shows the shell, calls /me with the token, and signing out goes back', async ({ page }) => {
    const auth = await stubNetwork(page);
    await page.goto('/admin/');
    await page.getByLabel('email address').fill(ADMIN.email);
    await page.getByRole('button', { name: 'continue' }).click();

    await expect(page.locator('[data-admin]')).toHaveAttribute('data-admin-state', 'signed-in');
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
    await expect(page.getByTestId('admin-me')).toHaveText(`api: ok, ${ADMIN.email}`);
    expect(auth).toEqual([`Bearer ${STUB_TOKEN}`]);
    for (const name of ['library', 'upload', 'ratings']) {
      await expect(page.getByRole('region', { name })).toBeVisible();
    }

    await page.getByRole('button', { name: 'sign out' }).click();
    await expect(page.locator('[data-admin]')).toHaveAttribute('data-admin-state', 'signed-out');
    await expect(page.getByLabel('email address')).toBeVisible();
  });

  test('a signed-in account the API refuses is told so', async ({ page }) => {
    await stubNetwork(page, { status: 403 });
    await signIn(page);
    await page.goto('/admin/');
    await expect(page.getByTestId('admin-me')).toHaveText('api: this account is not an admin.');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious axe issues or overflow, signed out and in (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await stubNetwork(page);
      await page.goto('/admin/');
      await expect(page.getByLabel('email address')).toBeVisible();
      expect(await blockingViolations(page)).toEqual([]);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await overflow()).toBeLessThanOrEqual(0);

      await signIn(page);
      await page.reload();
      await expect(page.getByTestId('admin-me')).toHaveText(/^api: ok/);
      expect(await blockingViolations(page)).toEqual([]);
      expect(await overflow()).toBeLessThanOrEqual(0);
    });
  }

  test('the sign-out button is at least 44×44px', async ({ page }) => {
    await stubNetwork(page);
    await signIn(page);
    await page.goto('/admin/');
    const box = await page.getByRole('button', { name: 'sign out' }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  });
});
