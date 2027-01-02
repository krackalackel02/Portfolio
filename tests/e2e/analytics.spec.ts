import { expect, test, type Page } from '@playwright/test';
import { features } from '../../config/features';
import { MUSIC_BASE_URL } from './support/music-build';

// Pageviews on client-side navigations (Astro's ClientRouter). Analytics is off in the shipped site,
// so this runs against the test build (TEST_ANALYTICS_ON=true). The collector endpoint is mocked:
// nothing reaches the real network.
test.use({ baseURL: MUSIC_BASE_URL });

type SentEvent = { name: string; path: string };

/** Mocks the collector and returns the events it receives. */
async function mockCollector(page: Page): Promise<SentEvent[]> {
  const received: SentEvent[] = [];
  await page.route(features.analytics.endpoint, async (route) => {
    const body = route.request().postData();
    if (body) received.push(...(JSON.parse(body) as { events: SentEvent[] }).events);
    await route.fulfill({ status: 204 });
  });
  return received;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // Playwright sets navigator.webdriver, which the script treats as "don't track".
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    // Send with fetch, which page.route intercepts in every browser engine.
    Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: undefined, configurable: true });
  });
  // Nothing else leaves the machine: photos and the (test build's) Spotify player are aborted.
  await page.route(/^https:\/\/(gallery\.paulkallarackel\.com|open\.spotify\.com)\//, (route) => route.abort());
});

/** Hides the tab, which makes the script send its queue straight away. */
const flush = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

test('counts one pageview per page, including client-side navigations', async ({ page }, testInfo) => {
  // One Chromium and one WebKit device are enough for this behaviour.
  test.skip(!['laptop', 'iphone-15'].includes(testInfo.project.name), 'runs on laptop and iphone-15 only');
  const received = await mockCollector(page);
  await page.goto('/');
  // Survives a client-side navigation, not a full page load.
  await page.evaluate(() => ((window as Window & { sameDocument?: boolean }).sameDocument = true));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { sameDocument?: boolean }).sameDocument)).toBe(true);
  await flush(page);
  await expect.poll(() => received.filter((e) => e.name === 'pageview').length, { timeout: 15_000 }).toBe(2);
  expect(received.filter((e) => e.name === 'pageview').map((e) => e.path)).toEqual(['/', '/about']);
});
