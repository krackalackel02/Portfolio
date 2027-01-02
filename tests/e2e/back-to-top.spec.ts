import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MUSIC_BASE_URL } from './support/music-build';

const button = (page: Page) => page.getByRole('button', { name: 'back to top', exact: true });
// The raw element, found whether or not it's hidden (role queries skip hidden elements).
const raw = (page: Page) => page.locator('[data-back-to-top]');
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

async function scrollDown(page: Page, viewports = 2) {
  await page.evaluate((n) => window.scrollTo(0, window.innerHeight * n), viewports);
}

async function scrollToBottom(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe('back to top on /gallery/', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/gallery/');
    // The gallery is the longest page: well over two screens on every device.
    const ratio = await page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);
    expect(ratio).toBeGreaterThan(2.5);
  });

  test('is hidden at the top and out of the tab order', async ({ page }) => {
    await expect(raw(page)).toBeAttached();
    await expect(raw(page)).toBeHidden();
    await expect(raw(page)).toHaveAttribute('inert', '');
    await expect(button(page)).toHaveCount(0);
  });

  test('appears after scrolling down, at least 44×44px, inside the screen with no overflow', async ({ page }) => {
    await scrollDown(page);
    await expect(button(page)).toBeVisible();
    await expect(raw(page)).not.toHaveAttribute('inert');
    const box = (await button(page).boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    // Bottom-right corner.
    expect(box.x).toBeGreaterThan(viewport.width / 2);
    expect(box.y).toBeGreaterThan(viewport.height / 2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('hides again near the top', async ({ page }) => {
    await scrollDown(page);
    await expect(button(page)).toBeVisible();
    await scrollDown(page, 0.5);
    await expect(raw(page)).toBeHidden();
  });

  test('a click returns to the top and focuses main', async ({ page }) => {
    await scrollDown(page);
    await button(page).click();
    await expect.poll(() => scrollY(page)).toBe(0);
    await expect(page.locator('main#main')).toBeFocused();
    await expect(raw(page)).toBeHidden();
  });

  test('jumps straight to the top under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await scrollDown(page);
    await button(page).click();
    expect(await scrollY(page)).toBe(0);
  });

  test('hides while the footer is on screen, so it never covers the footer links', async ({ page }) => {
    await scrollToBottom(page);
    await expect(page.getByRole('contentinfo')).toBeInViewport();
    await expect(raw(page)).toBeHidden();
    // Belt and braces: whatever is visible in that corner doesn't sit on a footer link.
    const links = page.getByRole('contentinfo').getByRole('link');
    if (await button(page).isVisible()) {
      const b = (await button(page).boundingBox())!;
      for (const box of await links.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
        expect(overlaps(b, box)).toBe(false);
      }
    }
    // The footer's own link takes over there.
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'back to top' })).toBeVisible();
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has no serious axe violations while shown (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await scrollDown(page);
      await expect(button(page)).toBeVisible();
      expect(await blockingViolations(page)).toEqual([]);
    });
  }

  test('is set up again after a client-side navigation', async ({ page }) => {
    await page.getByRole('banner').getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about\/?$/);
    await page.getByRole('banner').getByRole('link', { name: 'Gallery' }).click();
    await expect(page).toHaveURL(/\/gallery\/?$/);
    await scrollDown(page);
    await expect(button(page)).toBeVisible();
  });
});

test("isn't rendered on a short page (/about/ on laptop)", async ({ page }) => {
  test.skip(test.info().project.name !== 'laptop', 'runs once, on laptop');
  await page.goto('/about/');
  const ratio = await page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);
  expect(ratio).toBeLessThanOrEqual(2);
  await expect(raw(page)).toHaveAttribute('hidden', '');
  await scrollToBottom(page);
  await expect(raw(page)).toBeHidden();
});

test.describe('with music on', () => {
  test.use({ baseURL: MUSIC_BASE_URL });

  test('sits above the player bar, not on it', async ({ page }) => {
    await page.goto('/gallery/');
    await scrollDown(page);
    await expect(button(page)).toBeVisible();
    const b = (await button(page).boundingBox())!;
    const bar = (await page.locator('[data-music-player]').boundingBox())!;
    expect(overlaps(b, bar)).toBe(false);
    expect(b.y + b.height).toBeLessThanOrEqual(bar.y);
  });
});
