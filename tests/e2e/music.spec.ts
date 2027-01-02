import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { STRINGS } from '../../src/music/player';
import { MUSIC_BASE_URL } from './support/music-build';
import { spotifyCalls, spotifyOptions, stubSpotify } from './support/spotify-stub';

// Music player on every page (build spec §8, §11). Spotify is stubbed for every test: the IFrame API is
// a fake script and any other Spotify request is aborted, so nothing reaches the real network.

// Music is off in the shipped site for now, so this suite runs against the music test build.
test.use({ baseURL: MUSIC_BASE_URL });

/** Every built route. Other streams add theirs here as their pages land. */
const ROUTES = [
  '/',
  '/about/',
  '/gallery/',
  '/gallery/gigs/',
  // A gig page and an artist page (both carry data-music), a support act's page and the artists list.
  '/gallery/2026-11-29-concert-elmiene/',
  '/gallery/artists/elmiene/',
  '/gallery/artists/raahiim/',
  '/gallery/artists/',
  '/contact/',
  '/events/',
  '/licensing/',
];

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

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`shows the Spotify icon by the guidelines (${colorScheme}): 21px+, clear space, monochrome`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      const icon = (await toggle(page).locator('[data-spotify-icon]').boundingBox())!;
      const button = (await toggle(page).boundingBox())!;
      const word = (await toggle(page).getByText('music', { exact: true }).boundingBox())!;
      expect(icon.height).toBeGreaterThanOrEqual(21);
      const clear = icon.height / 2;
      expect(icon.x - button.x).toBeGreaterThanOrEqual(clear);
      expect(icon.y - button.y).toBeGreaterThanOrEqual(clear);
      expect(button.y + button.height - (icon.y + icon.height)).toBeGreaterThanOrEqual(clear);
      expect(word.x - (icon.x + icon.width)).toBeGreaterThanOrEqual(clear);
      // Spotify's monochrome icon: pure black on the light theme, pure white on dark.
      const fill = await toggle(page)
        .locator('[data-spotify-icon]')
        .evaluate((el) => getComputedStyle(el).fill);
      expect(fill).toBe(colorScheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)');
    });
  }

  test('loads nothing from Spotify until the first click, then starts playing', async ({ page }) => {
    await page.goto('/');
    await expect(player(page)).toHaveAttribute('data-enhanced', 'true');
    await toggle(page).hover();
    await page.mouse.move(10, 10);
    await expect.poll(() => requests.length).toBe(0);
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

  test('keeps the same player node and open state across two client-side navigations', async ({ page }) => {
    await page.goto('/');
    await toggle(page).click();
    await clickPage(page);
    await expect(player(page)).toHaveAttribute('data-playing', 'true');
    // Chromium has moveBefore(), so the embed moves without reloading and keeps playing. WebKit and
    // Firefox don't: the embed reloads and (like Safari, in the stub) refuses to resume until the next
    // click or key press, which starts it again.
    const moveBefore = await page.evaluate(() => 'moveBefore' in Element.prototype);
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
      await expect(iframes(page)).toHaveCount(1);
      // Focus moves to <main> after a client-side navigation (spec §11).
      await expect(page.locator('main#main')).toBeFocused();
      if (moveBefore) {
        await expect(player(page)).toHaveAttribute('data-playing', 'true');
      } else {
        await expect.poll(() => spotifyCalls(page)).toContain('refused');
        await expect(player(page)).toHaveAttribute('data-playing', 'false');
        await expect(playButton(page)).toHaveAccessibleName(STRINGS.play);
        await clickPage(page); // the next click anywhere resumes
        await expect(player(page)).toHaveAttribute('data-playing', 'true');
      }
    }
  });

  test('remembers Pause: after pausing, nothing starts on the next page', async ({ page }) => {
    await page.goto('/');
    await clickPage(page);
    await expect(playButton(page)).toHaveAccessibleName(STRINGS.pause);
    await playButton(page).click();
    await expect(playButton(page)).toHaveAccessibleName(STRINGS.play);
    await page.reload();
    const before = requests.length;
    await clickPage(page);
    await expect.poll(() => requests.length).toBe(before);
    await expect(player(page)).toHaveAttribute('data-playing', 'false');
    await expect(iframes(page)).toHaveCount(0);
  });

  test('the theme toggle and skip link still work after a client-side navigation', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Dark theme' }).click();
    // That was the first click on the site, so it also started the music (spec §8).
    await expect(player(page)).toHaveAttribute('data-playing', 'true');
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
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = 'box-probe';
      box.setAttribute('aria-label', 'Box');
      document.querySelector('main')!.append(input, box);
    });
    const small = page.viewportSize()!.width < 640;
    await page.locator('#field-probe').focus();
    if (small) await expect(player(page)).toBeHidden();
    else await expect(toggle(page)).toBeVisible();
    // A checkbox brings up no keyboard, so the player comes back.
    await page.locator('#box-probe').focus();
    await expect(toggle(page)).toBeVisible();
    await page.locator('#field-probe').focus();
    await page.locator('#field-probe').blur();
    await expect(toggle(page)).toBeVisible();
  });

  for (const colorScheme of ['dark', 'light'] as const) {
    test(`asks Spotify for the dark embed theme only in dark mode (${colorScheme})`, async ({ browser }) => {
      // A fresh context per colour scheme, so nothing carries over in sessionStorage.
      const context = await browser.newContext({ colorScheme, baseURL: MUSIC_BASE_URL });
      const page = await context.newPage();
      await stubSpotify(page);
      await page.goto('/');
      await clickPage(page);
      await expect(iframes(page)).toHaveCount(1);
      const options = (await spotifyOptions(page))!;
      expect(options.theme).toBe(colorScheme === 'dark' ? 'dark' : undefined);
      // The embed container uses the block token.
      const bg = await player(page)
        .locator('[data-music-frame]')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toBe(colorScheme === 'dark' ? 'rgb(28, 28, 28)' : 'rgb(242, 241, 238)');
      await context.close();
    });
  }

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
