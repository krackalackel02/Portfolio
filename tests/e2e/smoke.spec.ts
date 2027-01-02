import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { features } from '../../config/features';
import { THEME_COLOR } from '../../src/lib/theme';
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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^hello\. i'm paul\./);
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
    // The privacy line follows the analytics flag, which stays off until the Worker is deployed.
    const privacy = footer.getByText(
      'Visits are counted anonymously. No cookies, and your IP address is never stored.',
    );
    await (features.analytics.enabled ? expect(privacy).toBeVisible() : expect(privacy).toHaveCount(0));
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

// Each test sets its own viewport, so the device project doesn't matter: @once runs them on laptop only.
test.describe('header layout', { tag: '@once' }, () => {
  for (const [width, stacked] of [
    [320, true],
    [640, true],
    [768, true],
    [820, true],
    [1023, true],
    [1024, false],
    [1440, false],
  ] as const) {
    test(`is ${stacked ? 'stacked' : 'one row'} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const wordmark = (await page.getByRole('link', { name: 'paul kallarackel' }).boundingBox())!;
      const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
      if (stacked) {
        expect(nav.y).toBeGreaterThanOrEqual(wordmark.y + wordmark.height - 1);
        // Full width: links at the left edge, icons at the right.
        const about = (await page.getByRole('link', { name: 'About' }).boundingBox())!;
        const toggle = (await page.getByRole('button', { name: 'Dark theme' }).boundingBox())!;
        expect(about.x).toBeLessThan(width / 2);
        expect(toggle.x + toggle.width).toBeGreaterThan(width * 0.8);
      } else {
        expect(nav.y).toBeLessThan(wordmark.y + wordmark.height);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('theme', () => {
  test('follows the system setting before first paint', async ({ page }) => {
    await recordThemeAtFirstPaint(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      expect(await themeAtFirstPaint(page)).toBe(colorScheme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(colorScheme);
    }
  });

  test('a stored choice sets color-scheme and both theme-color metas, whatever the system says', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    await page.goto('/');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
    const colors = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas) => metas.map((m) => m.getAttribute('content')));
    expect(colors).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    await page.getByRole('button', { name: 'Dark theme' }).click();
    const after = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas) => metas.map((m) => m.getAttribute('content')));
    expect(after).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });

  // Reads the order of tags in the built HTML, which is the same on every device.
  test('the theme script runs before the stylesheet in the built page', { tag: '@once' }, async ({ page }) => {
    await page.goto('/');
    const order = await page.evaluate(() => {
      const children = [...document.head.children];
      return {
        script: children.findIndex((el) => el.tagName === 'SCRIPT' && !el.hasAttribute('type')),
        stylesheet: children.findIndex((el) => el.matches('link[rel="stylesheet"], style')),
      };
    });
    expect(order.script).toBeGreaterThan(-1);
    expect(order.stylesheet).toBeGreaterThan(order.script);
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

  test('reduced motion zeroes the motion durations', async ({ page }) => {
    // The build minifies durations (300ms becomes .3s), so compare in milliseconds.
    const duration = async () => {
      const raw = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--duration-base').trim(),
      );
      const value = parseFloat(raw);
      return raw.endsWith('ms') ? value : value * 1000;
    };
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    expect(await duration()).toBe(300);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await duration()).toBe(0);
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
