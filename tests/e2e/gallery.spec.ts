import { expect, test, type Page } from '@playwright/test';

// Built from the real content/series: four gigs, newest first.
const ALL = ['EsDeeKid', 'Elmiene', 'Swae Lee', 'Isaiah Falls'];

const entries = (page: Page) => page.locator('[data-gallery-entry]');
const visibleTitles = (page: Page) =>
  entries(page)
    .locator('h2:visible')
    .allTextContents()
    .then((t) => t.map((s) => s.trim()));
const status = (page: Page) => page.getByRole('status');
const count = (page: Page) => page.locator('[data-gallery-count]');

/** On phones the filters fold behind the "filter" button. */
async function openFilters(page: Page) {
  const toggle = page.getByRole('button', { name: /^filter/ });
  if (await toggle.isVisible()) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
}

test.describe('/gallery', () => {
  test('lists every gig newest first, each linking to its page with a date, place and count', async ({ page }) => {
    await page.goto('/gallery/');
    expect(await visibleTitles(page)).toEqual(ALL);
    const first = entries(page).first();
    await expect(first.getByRole('link', { name: 'EsDeeKid' })).toHaveAttribute(
      'href',
      '/gallery/2026-11-30-concert-esdeekid/',
    );
    await expect(first.locator('time')).toHaveAttribute('datetime', '2026-11-30');
    await expect(first).toContainText('Gashouder, Amsterdam');
    await expect(first).toContainText(/\d+ photos/);
    await expect(count(page)).toHaveText('Showing 4 gigs');
    await expect(status(page)).toHaveText('');
  });

  test('the built HTML has at most one eager image, and every photo has width and height', async ({ request }) => {
    const html = await (await request.get('/gallery/')).text();
    expect(html.match(/loading="eager"/g)?.length ?? 0).toBeLessThanOrEqual(1);
    const imgs = html.match(/<img\b[^>]*>/g) ?? [];
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(img).toMatch(/\swidth="\d+"/);
      expect(img).toMatch(/\sheight="\d+"/);
    }
  });

  test('a cover click anywhere on the card follows the title link', async ({ page }) => {
    await page.goto('/gallery/');
    const link = entries(page).nth(1).getByRole('link');
    const photo = entries(page).nth(1).locator('img[srcset]');
    await photo.scrollIntoViewIfNeeded();
    const box = (await photo.boundingBox())!;
    // The stretched link covers the photo: the topmost element at the photo's centre is the link.
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href'),
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit).toBe(await link.getAttribute('href'));
  });

  test('filter controls are at least 44×44px', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    const controls = page.locator('[data-gallery-controls] button:visible, [data-gallery-controls] select:visible');
    const count = await controls.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i++) {
      const box = (await controls.nth(i).boundingBox())!;
      expect(Math.round(box.height), `control ${i} height`).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width), `control ${i} width`).toBeGreaterThanOrEqual(44);
    }
  });

  test('filters by artist with the keyboard, updates the URL and announces the count', async ({
    page,
    browserName,
  }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    const elmiene = page.getByRole('button', { name: 'Elmiene', exact: true });
    await elmiene.focus();
    await expect(elmiene).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(elmiene).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\?artist=elmiene$/);
    expect(await visibleTitles(page)).toEqual(['Elmiene']);
    await expect(status(page)).toHaveText('Showing 1 gig');
    await expect(count(page)).toHaveText('Showing 1 gig');

    // Space toggles it off again.
    await page.keyboard.press('Space');
    await expect(elmiene).toHaveAttribute('aria-pressed', 'false');
    await expect(page).toHaveURL(/\/gallery\/$/);
    expect(await visibleTitles(page)).toEqual(ALL);

    // Tab reaches the next artist button (WebKit tabs to buttons without Option).
    await elmiene.focus();
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('button', { name: 'EsDeeKid', exact: true })).toBeFocused();
  });

  test('filters by tag with the select', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    await page.getByRole('combobox', { name: 'tag' }).selectOption('black-and-white');
    await expect(page).toHaveURL(/\?tag=black-and-white$/);
    expect(await visibleTitles(page)).toEqual(['Elmiene', 'Isaiah Falls']);
  });

  test('a shared URL opens filtered, and Back and Forward restore each state', async ({ page }) => {
    await page.goto('/gallery/?artist=swae-lee');
    expect(await visibleTitles(page)).toEqual(['Swae Lee']);
    await openFilters(page);
    await page.getByRole('button', { name: 'EsDeeKid', exact: true }).click();
    await expect(page).toHaveURL(/\?artist=esdeekid$/);
    expect(await visibleTitles(page)).toEqual(['EsDeeKid']);

    await page.goBack();
    await expect(page).toHaveURL(/\?artist=swae-lee$/);
    expect(await visibleTitles(page)).toEqual(['Swae Lee']);
    await expect(page.getByRole('button', { name: 'Swae Lee', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.goForward();
    expect(await visibleTitles(page)).toEqual(['EsDeeKid']);
  });

  test('Back from another page restores the filtered view', async ({ page }) => {
    await page.goto('/gallery/?artist=elmiene');
    await page.goto('/about/');
    await page.goBack();
    await expect(page).toHaveURL(/\?artist=elmiene$/);
    expect(await visibleTitles(page)).toEqual(['Elmiene']);
  });

  // TODO(#14): enable once the music-player PR adds the ClientRouter. Under the router, Back must
  // restore the filtered grid after a cover click (filter entries keep the router's history state).
  test.fixme('under the ClientRouter, Back from a gig page restores the filtered grid', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    await page.getByRole('button', { name: 'Elmiene', exact: true }).click();
    await expect(page).toHaveURL(/\?artist=elmiene$/);
    await entries(page).first().getByRole('link').click();
    await expect(page).toHaveURL(/\/gallery\/2026-11-29-concert-elmiene\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/gallery\/\?artist=elmiene$/);
    expect(await visibleTitles(page)).toEqual(['Elmiene']);
    await expect(page.getByRole('button', { name: 'Elmiene', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('an impossible combination shows the empty message, and Clear shows everything', async ({ page }) => {
    await page.goto('/gallery/?artist=elmiene&tag=uk-rap');
    expect(await visibleTitles(page)).toEqual([]);
    const empty = page.locator('[data-gallery-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nothing matches those filters.');
    await empty.getByRole('button', { name: 'clear filters' }).click();
    await expect(page).toHaveURL(/\/gallery\/$/);
    expect(await visibleTitles(page)).toEqual(ALL);
    await expect(empty).toBeHidden();
    // Focus stays on a visible control (on phones the folded panel's buttons can't take it).
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el && el !== document.body ? el.getClientRects().length > 0 : false;
    });
    expect(focused).toBe(true);
  });

  test('a link with a value for a hidden group is tidied away', async ({ page }) => {
    // Every gig is in 2026, so there's no year control: the URL drops it rather than hiding it.
    await page.goto('/gallery/?year=2026&artist=elmiene&kind=series');
    await expect(page).toHaveURL(/\/gallery\/\?artist=elmiene$/);
    expect(await visibleTitles(page)).toEqual(['Elmiene']);
  });

  test('has no horizontal overflow with the filters open', async ({ page }) => {
    await page.goto('/gallery/?artist=elmiene');
    await openFilters(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('without JavaScript shows every entry and no filter controls', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/gallery/?artist=elmiene');
    expect(await visibleTitles(page)).toEqual(ALL);
    await expect(page.locator('[data-gallery-controls]')).toBeHidden();
    await context.close();
  });
});
