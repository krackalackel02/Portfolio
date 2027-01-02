import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { STRINGS } from '../../src/music/player';
import { spotifyCalls, spotifyOptions, stubSpotify } from './support/spotify-stub';

// Music player on every page (build spec §8, §11). Spotify is stubbed for every test: the IFrame API is
// a fake script and any other Spotify request is aborted, so nothing reaches the real network.

/** Every built route. Other streams add theirs here as their pages land. */
const ROUTES = ['/'];

const player = (page: Page) => page.getByRole('complementary', { name: 'Music' });
const toggle = (page: Page) => player(page).locator('[data-music-toggle]');
const playButton = (page: Page) => player(page).locator('[data-music-play]');
const iframes = (page: Page) => player(page).locator('iframe');

/** Clicks somewhere that isn't a link or the player: the first click anywhere starts music. */
const clickPage = (page: Page) => page.getByRole('heading', { level: 1 }).click();

async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

let requests: Request[] = [];

test.beforeEach(async ({ page }) => {
  requests = await stubSpotify(page);
});

test.describe('music player', () => {
  for (const route of ROUTES) {
    test(`is on ${route}, collapsed, bottom-right, with 44px controls`, async ({ page }) => {
      await page.goto(route);
      await expect(toggle(page)).toBeVisible();
      await expect(toggle(page)).toHaveAccessibleName(STRINGS.toggleCollapsed);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(playButton(page)).toHaveAccessibleName(STRINGS.play);
      await expect(player(page).locator('[data-music-panel]')).toBeHidden();

      const viewport = page.viewportSize()!;
      for (const control of [toggle(page), playButton(page)]) {
        const box = (await control.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }
      const bar = (await player(page).locator('.music-bar').boundingBox())!;
      expect(bar.x + bar.width).toBeGreaterThan(viewport.width * 0.75);
      expect(bar.y).toBeGreaterThan(viewport.height * 0.75);
    });
  }

  test('loads nothing from Spotify until the first click, then starts playing', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await toggle(page).hover();
    await page.mouse.move(10, 10);
    await page.waitForTimeout(300);
    expect(requests).toHaveLength(0);
    await expect(iframes(page)).toHaveCount(0);

    await clickPage(page);
    await expect(iframes(page)).toHaveCount(1);
    await expect(player(page)).toHaveAttribute('data-playing', 'true');
    await expect(playButton(page)).toHaveAccessibleName(STRINGS.pause);
    expect(requests.map((r) => new URL(r.url()).pathname)).toEqual(['/embed/iframe-api/v1']);
    expect(await spotifyCalls(page)).toContain('play');
  });

  test('expands and collapses with the keyboard, without starting music', async ({ page }) => {
    await page.goto('/');
    await toggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle(page)).toHaveAccessibleName(STRINGS.toggleExpanded);
    const panel = player(page).locator('[data-music-panel]');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(STRINGS.previewNote);

    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();
    await expect(panel).toBeHidden();

    await page.keyboard.press('Space');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    const hide = panel.getByRole('button', { name: STRINGS.collapse });
    await hide.focus();
    await page.keyboard.press('Enter');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();
    expect(requests).toHaveLength(0);
  });

  test('keeps the same player node, playing and expanded, across two client-side navigations', async ({ page }) => {
    await page.goto('/');
    // First load: focus isn't moved (only navigations move it to <main>).
    await expect(page.locator('main#main')).not.toBeFocused();
    await toggle(page).click();
    await clickPage(page);
    await expect(player(page)).toHaveAttribute('data-playing', 'true');
    await page.evaluate(() => {
      const w = window as unknown as { __swaps: number; __noReload: boolean };
      w.__swaps = 0;
      w.__noReload = true;
      document.addEventListener('astro:after-swap', () => w.__swaps++);
      (document.querySelector('[data-music-player]') as Element & { __marker?: string }).__marker = 'same node';
    });
    const state = () =>
      page.evaluate(() => {
        const w = window as unknown as { __swaps: number; __noReload: boolean };
        const el = document.querySelector('[data-music-player]') as (Element & { __marker?: string }) | null;
        return { swaps: w.__swaps, noReload: w.__noReload, marker: el?.__marker };
      });

    // Link clicks go through the ClientRouter: the page is swapped, not reloaded.
    for (const swaps of [1, 2]) {
      await page.getByRole('banner').getByRole('link', { name: 'paul kallarackel' }).click();
      await expect.poll(state).toEqual({ swaps, noReload: true, marker: 'same node' });
      await expect(page.locator('[data-music-player]')).toHaveCount(1);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(player(page)).toHaveAttribute('data-playing', 'true');
      await expect(iframes(page)).toHaveCount(1);
      // Focus moves to <main> after a client-side navigation (spec §11).
      await expect(page.locator('main#main')).toBeFocused();
    }
  });

  test('remembers Pause: after pausing, nothing starts on the next page', async ({ page }) => {
    await page.goto('/');
    await clickPage(page);
    await expect(playButton(page)).toHaveAccessibleName(STRINGS.pause);
    await playButton(page).click();
    await expect(playButton(page)).toHaveAccessibleName(STRINGS.play);
    await page.reload();
    await clickPage(page);
    await page.waitForTimeout(300);
    await expect(player(page)).toHaveAttribute('data-playing', 'false');
    await expect(iframes(page)).toHaveCount(0);
  });

  test('the theme toggle and skip link still work after a client-side navigation', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Dark theme' }).click();
    await page.getByRole('banner').getByRole('link', { name: 'paul kallarackel' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const skip = page.getByRole('link', { name: 'Skip to content' });
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    await expect(page.locator('main#main')).toBeFocused();
  });

  test("the footer's last line clears the bar at the bottom of the page", async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bar = (await player(page).locator('.music-bar').boundingBox())!;
    const items = page.getByRole('contentinfo').locator('a, p');
    const count = await items.count();
    expect(count).toBeGreaterThan(0);
    // Every footer line, the last one included, ends at least 8px above the bar (whose bottom offset
    // already includes the safe-area inset), wherever it sits horizontally.
    for (let i = 0; i < count; i++) {
      const box = (await items.nth(i).boundingBox())!;
      expect(box.y + box.height, `footer item ${i} bottom vs bar top`).toBeLessThanOrEqual(bar.y - 8);
    }
  });

  test('a button at the end of the page scrolls clear of the bar', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.textContent = 'Send';
      button.id = 'submit-probe';
      document.querySelector('main')!.append(button);
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const bar = (await player(page).locator('.music-bar').boundingBox())!;
    const submit = (await page.locator('#submit-probe').boundingBox())!;
    expect(submit.y + submit.height).toBeLessThanOrEqual(bar.y);
  });

  test('hides while a form field is focused on small screens only', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'field-probe';
      input.setAttribute('aria-label', 'Probe');
      document.querySelector('main')!.append(input);
    });
    const small = page.viewportSize()!.width < 640;
    await page.locator('#field-probe').focus();
    if (small) await expect(player(page)).toBeHidden();
    else await expect(toggle(page)).toBeVisible();
    await page.locator('#field-probe').blur();
    await expect(toggle(page)).toBeVisible();
  });

  test('uses the dark Spotify embed theme in dark mode only', async ({ page }) => {
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      await clickPage(page);
      await expect(iframes(page)).toHaveCount(1);
      const options = (await spotifyOptions(page))!;
      if (colorScheme === 'dark')
        expect(options.url).toMatch(/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}\?theme=0$/);
      else expect(options.url).toBeUndefined();
      // The embed container uses the block token.
      const bg = await player(page)
        .locator('[data-music-frame]')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toBe(colorScheme === 'dark' ? 'rgb(28, 28, 28)' : 'rgb(242, 241, 238)');
      await page.evaluate(() => sessionStorage.clear());
    }
  });

  test('the playing indicator stands still under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await clickPage(page);
    await expect(player(page)).toHaveAttribute('data-playing', 'true');
    const bar = player(page).locator('.music-indicator > span').first();
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  });

  for (const view of ['collapsed', 'expanded'] as const) {
    test(`has no horizontal overflow when ${view}`, async ({ page }) => {
      await page.goto('/');
      await clickPage(page);
      if (view === 'expanded') await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute('aria-expanded', String(view === 'expanded'));
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const box = (await player(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`has no serious or critical axe violations, ${view}, ${colorScheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto('/');
        await clickPage(page);
        await expect(iframes(page)).toHaveCount(1);
        if (view === 'expanded') await toggle(page).click();
        await expect(toggle(page)).toHaveAttribute('aria-expanded', String(view === 'expanded'));
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  }
});
