import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { VERSION_LABEL_RE } from '../../src/lib/version';

/** Serious and critical axe violations on the current page. */
async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

/**
 * Records data-theme on <html> at the moment <body> is created, which is before first paint. If the head
 * script didn't run first, this is null and the page would flash the wrong theme.
 */
async function recordThemeAtFirstPaint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __themeAtBody?: string | null };
    const observer = new MutationObserver(() => {
      if (document.body) {
        w.__themeAtBody = document.documentElement.getAttribute('data-theme');
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
}

const themeAtFirstPaint = (page: Page) =>
  page.evaluate(() => (window as unknown as { __themeAtBody?: string | null }).__themeAtBody);

test.describe('home', () => {
  test('returns 200 and renders the main heading and version', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Paul Kallarackel · Concert photography');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My portfolio is coming soon.');
    await expect(page.getByTestId('app-version')).toHaveText(VERSION_LABEL_RE);
  });

  test('has no horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('layout', () => {
  test('renders the header, nav and footer', async ({ page }) => {
    await page.goto('/');
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'paul kallarackel' })).toHaveAttribute('href', '/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: 'About' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Gallery' })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Instagram/ })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Dark theme' })).toBeVisible();

    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText('© 2027 Paul Kallarackel. All rights reserved.');
    await expect(footer).toContainText(
      'Visits are counted anonymously. No cookies, and your IP address is never stored.',
    );
    for (const name of ['Events', 'Contact', 'Licensing', 'Instagram']) {
      await expect(footer.getByRole('link', { name })).toBeVisible();
    }
  });

  test('header controls are at least 44×44px', async ({ page }) => {
    await page.goto('/');
    const controls = page.getByRole('banner').locator('a, button');
    const count = await controls.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i++) {
      const box = await controls.nth(i).boundingBox();
      expect(box, `control ${i}`).not.toBeNull();
      expect(box!.height, `control ${i} height`).toBeGreaterThanOrEqual(44);
      expect(box!.width, `control ${i} width`).toBeGreaterThanOrEqual(44);
    }
  });

  test('the skip link is the first tab stop, becomes visible and moves focus to main', async ({
    page,
    browserName,
  }) => {
    // WebKit only tabs to links with Option held (macOS default), so press Alt+Tab there.
    await page.goto('/');
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    expect(box!.width).toBeGreaterThan(40);
    expect(box!.height).toBeGreaterThan(20);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    await expect(page.locator('main#main')).toBeFocused();
  });
});

test.describe('theme', () => {
  test('follows the system setting before first paint', async ({ page }) => {
    await recordThemeAtFirstPaint(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      expect(await themeAtFirstPaint(page)).toBe(colorScheme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    }
  });

  test('the toggle switches, persists across reload and applies before first paint', async ({ page }) => {
    await recordThemeAtFirstPaint(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Dark theme' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toHaveAttribute('title', 'Switch to dark theme');

    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAttribute('title', 'Switch to light theme');
    const paper = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(paper).toBe('rgb(17, 17, 17)');

    await page.reload();
    expect(await themeAtFirstPaint(page)).toBe('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Dark theme' }).click();
    await page.reload();
    expect(await themeAtFirstPaint(page)).toBe('light');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has no serious or critical axe violations in the ${colorScheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      expect(await blockingViolations(page)).toEqual([]);
    });
  }
});
