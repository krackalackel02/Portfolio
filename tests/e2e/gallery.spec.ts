import { expect, test, type Page } from '@playwright/test';

// Built from the real content/series: 43 photos from four gigs. Support-act photos carry their own
// `artists` (Raahiim at Isaiah Falls, Jahson Paynter at Elmiene).
const TOTAL = 43;
const JAHSON = ['DSC01666', 'DSC01715'];

const photos = (page: Page) => page.locator('[data-gallery-entry]');
const visibleFiles = (page: Page) =>
  page
    .locator('[data-gallery-entry]:visible a[data-photo]')
    .evaluateAll((links) => links.map((a) => (a as HTMLElement).dataset.photoFile));
/**
 * Waits for the visible photos to settle. Under the ClientRouter, Back between filter entries can
 * re-fetch and swap the page, so the grid briefly shows every photo until the filters re-apply.
 */
const expectFiles = (page: Page, files: string[]) => expect.poll(() => visibleFiles(page)).toEqual(files);
const expectCount = (page: Page, n: number) => expect.poll(() => visibleFiles(page).then((f) => f.length)).toBe(n);
const count = (page: Page) => page.locator('[data-gallery-count]');
const status = (page: Page) => page.getByRole('status');

/** On phones the filters fold behind the "filter" button. */
async function openFilters(page: Page) {
  const toggle = page.getByRole('button', { name: /^filter/ });
  if (await toggle.isVisible()) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
}

test.describe('/gallery', () => {
  test('shows every photo, each linking to its gig page with the maximised-view hooks', async ({ page }) => {
    await page.goto('/gallery/');
    await expect(photos(page)).toHaveCount(TOTAL);
    await expectCount(page, TOTAL);
    await expect(count(page)).toHaveText(`Showing ${TOTAL} photos`);
    await expect(status(page)).toHaveText('');
    await expect(page.locator('[data-gallery-photos] a[data-photo]')).toHaveCount(TOTAL);
    const first = page.locator('a[data-photo]').first();
    await expect(first).toHaveAttribute('href', '/gallery/2026-11-30-concert-esdeekid/');
    await expect(first).toHaveAttribute('data-photo-index', '0');
    await expect(first).toHaveAttribute('data-photo-gig', '2026-11-30-concert-esdeekid');
    await expect(first).toHaveAttribute('data-photo-artists', '["esdeekid"]');
    await expect(first).toHaveAttribute('data-photo-full', /DSC02597-Edit-2-2400\.webp$/);
    await expect(page.locator('figcaption').first()).toHaveText(/EsDeeKid · 30 November 2026/);
    await expect(page.getByRole('link', { name: 'all gigs' })).toHaveAttribute('href', '/gallery/gigs/');
  });

  test('the built HTML has one eager image, and every photo has width, height and the grid sizes', async ({
    request,
  }) => {
    const html = await (await request.get('/gallery/')).text();
    expect(html.match(/loading="eager"/g)?.length ?? 0).toBe(1);
    const imgs = html.match(/<img\b[^>]*>/g) ?? [];
    expect(imgs.length).toBeGreaterThanOrEqual(TOTAL);
    for (const img of imgs) {
      expect(img).toMatch(/\swidth="\d+"/);
      expect(img).toMatch(/\sheight="\d+"/);
    }
    const photosOnly = imgs.filter((img) => img.includes('srcset'));
    expect(photosOnly).toHaveLength(TOTAL);
    for (const img of photosOnly)
      expect(img).toContain('sizes="(min-width: 1024px) 23vw, (min-width: 768px) 31vw, 47vw"');
  });

  test('photos below the fold load only as you scroll', async ({ page }) => {
    const requested = new Set<string>();
    await page.route('https://gallery.paulkallarackel.com/**', (route) => {
      if (!route.request().url().includes('-placeholder.')) requested.add(route.request().url());
      return route.abort();
    });
    await page.goto('/gallery/');
    await page.waitForLoadState('networkidle');
    const last = page.locator('a[data-photo]').last();
    const lastFile = (await last.getAttribute('data-photo-file'))!;
    const before = requested.size;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(TOTAL);
    expect([...requested].some((url) => url.includes(`/${lastFile}-`))).toBe(false);
    await last.scrollIntoViewIfNeeded();
    await expect.poll(() => [...requested].some((url) => url.includes(`/${lastFile}-`))).toBe(true);
  });

  test('the 4:5 crops line up in columns: 2 on phones, 3 on tablets, 4 on laptops', async ({ page }) => {
    await page.goto('/gallery/');
    const boxes = await page
      .locator('[data-gallery-entry] [data-responsive-image]')
      .evaluateAll((els) => els.slice(0, 8).map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    const width = page.viewportSize()!.width;
    const columns = new Set(boxes.map((b) => Math.round(b.x))).size;
    expect(columns).toBe(width >= 1024 ? 4 : width >= 768 ? 3 : 2);
    for (const b of boxes) expect(b.height / b.width).toBeCloseTo(1.25, 1);
  });

  test('filter controls are at least 44×44px', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    const controls = page.locator('[data-gallery-controls] button:visible, [data-gallery-controls] select:visible');
    const n = await controls.count();
    expect(n).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < n; i++) {
      const box = (await controls.nth(i).boundingBox())!;
      expect(Math.round(box.height), `control ${i} height`).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width), `control ${i} width`).toBeGreaterThanOrEqual(44);
    }
  });

  test('a support-act filter shows only their photos, with the keyboard, and updates the URL', async ({
    page,
    browserName,
  }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    const jahson = page.getByRole('button', { name: 'Jahson Paynter', exact: true });
    await jahson.focus();
    await page.keyboard.press('Enter');
    await expect(jahson).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/gallery\/\?artist=jahson-paynter$/);
    await expectFiles(page, JAHSON);
    await expect(status(page)).toHaveText('Showing 2 photos');

    // The headliner's filter no longer includes the support set.
    const elmiene = page.getByRole('button', { name: 'Elmiene', exact: true });
    await elmiene.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/\?artist=elmiene$/);
    // 16 photos, less Jahson Paynter's 2 and the backing singers' DSC02046, which Elmiene isn't in.
    await expectCount(page, 13);
    expect(await visibleFiles(page)).not.toContain('DSC01666');
    expect(await visibleFiles(page)).not.toContain('DSC02046');

    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/\/gallery\/$/);
    await expectCount(page, TOTAL);

    await elmiene.focus();
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('button', { name: 'EsDeeKid', exact: true })).toBeFocused();
  });

  test('filters by tag with the select', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    await page.getByRole('combobox', { name: 'tag' }).selectOption('uk-rap');
    await expect(page).toHaveURL(/\?tag=uk-rap$/);
    await expectCount(page, 6);
  });

  test('a shared URL opens filtered, and Back and Forward restore each state', async ({ page }) => {
    await page.goto('/gallery/?artist=raahiim');
    await expectCount(page, 4);
    await openFilters(page);
    await page.getByRole('button', { name: 'Jahson Paynter', exact: true }).click();
    await expect(page).toHaveURL(/\?artist=jahson-paynter$/);
    await expectFiles(page, JAHSON);

    await page.goBack();
    await expect(page).toHaveURL(/\?artist=raahiim$/);
    await expectCount(page, 4);
    // After a swap the phone panel is folded again (display: none), so find the button by its value.
    await expect(page.locator('[data-filter-value="raahiim"]')).toHaveAttribute('aria-pressed', 'true');

    await page.goForward();
    await expectFiles(page, JAHSON);
  });

  test('Back from another page restores the filtered view', async ({ page }) => {
    await page.goto('/gallery/?artist=jahson-paynter');
    await page.goto('/about/');
    await page.goBack();
    await expect(page).toHaveURL(/\?artist=jahson-paynter$/);
    await expectFiles(page, JAHSON);
  });

  // Under the ClientRouter, Back must restore the filtered grid after going to a gig (filter entries
  // keep the router's history state). A photo click opens the photo view, whose "view the gig →"
  // link goes to the gig; Back then reopens the photo, and Back again closes it onto the grid.
  test('under the ClientRouter, Back from a gig page restores the filtered grid', async ({ page }) => {
    await page.goto('/gallery/');
    await openFilters(page);
    await page.getByRole('button', { name: 'Jahson Paynter', exact: true }).click();
    await expect(page).toHaveURL(/\?artist=jahson-paynter$/);
    await page.locator('[data-gallery-entry]:visible a[data-photo]').first().click();
    const view = page.getByRole('dialog');
    const toggle = view.getByRole('button', { name: 'info' });
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await view.getByRole('link', { name: 'view the gig →' }).click();
    await expect(page).toHaveURL(/\/gallery\/2026-11-29-concert-elmiene\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/gallery\/\?artist=jahson-paynter&photo=/);
    await expect(view).toBeVisible();
    await page.goBack();
    await expect(view).toBeHidden();
    await expect(page).toHaveURL(/\/gallery\/\?artist=jahson-paynter$/);
    await expectFiles(page, JAHSON);
    await expect(page.locator('[data-filter-value="jahson-paynter"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('an impossible combination shows the empty message, and Clear shows everything', async ({ page }) => {
    await page.goto('/gallery/?artist=elmiene&tag=uk-rap');
    await expectFiles(page, []);
    const empty = page.locator('[data-gallery-empty]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('No photos match these filters.');
    await empty.getByRole('button', { name: 'clear filters' }).click();
    await expect(page).toHaveURL(/\/gallery\/$/);
    await expectCount(page, TOTAL);
    await expect(empty).toBeHidden();
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el && el !== document.body ? el.getClientRects().length > 0 : false;
    });
    expect(focused).toBe(true);
  });

  test('a link with a value for a hidden group is tidied away', async ({ page }) => {
    // Every gig is in 2026, so there's no year control: the URL drops it rather than hiding it.
    await page.goto('/gallery/?year=2026&artist=raahiim&kind=series');
    await expect(page).toHaveURL(/\/gallery\/\?artist=raahiim$/);
    await expectCount(page, 4);
  });

  test('has no horizontal overflow with the filters open', async ({ page }) => {
    await page.goto('/gallery/?artist=elmiene');
    await openFilters(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('without JavaScript shows every photo and no filter controls', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/gallery/?artist=elmiene');
    await expectCount(page, TOTAL);
    await expect(page.locator('[data-gallery-controls]')).toBeHidden();
    await context.close();
  });
});

test.describe('/gallery/gigs/', () => {
  test('lists every gig newest first as covers, linking back to all photos', async ({ page }) => {
    await page.goto('/gallery/gigs/');
    await expect(page.locator('main h2')).toHaveText(['EsDeeKid', 'Elmiene', 'Swae Lee', 'Isaiah Falls']);
    const first = page.locator('main li').first();
    await expect(first.getByRole('link', { name: 'EsDeeKid' })).toHaveAttribute(
      'href',
      '/gallery/2026-11-30-concert-esdeekid/',
    );
    await expect(first.locator('time')).toHaveAttribute('datetime', '2026-11-30');
    await expect(first).toContainText('Gashouder, Amsterdam');
    await expect(page.getByRole('link', { name: 'all photos' })).toHaveAttribute('href', '/gallery/');
    await expect(page.locator('main img[loading="eager"]')).toHaveCount(1);
  });
});
