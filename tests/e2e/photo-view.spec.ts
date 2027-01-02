import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The maximised photo view (build spec §7) on a real gig page, on every device project.
const SLUG = '2026-11-29-concert-elmiene';
const PATH = `/gallery/${SLUG}/`;

const photos = (page: Page) => page.locator('[data-gallery-photos] a[data-photo]');
const viewer = (page: Page) => page.getByRole('dialog');

/** Opens the info card if it started closed (it does on phones). */
async function expandInfo(page: Page) {
  const toggle = viewer(page).getByRole('button', { name: 'info' });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

async function openPhoto(page: Page, index: number) {
  const link = photos(page).nth(index);
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(viewer(page)).toBeVisible();
  // Past the fade-in, so contrast checks see the final colours.
  await expect(viewer(page)).toHaveCSS('opacity', '1');
  return link;
}

test.describe('photo view', () => {
  test('opens the clicked photo with its counter, caption and controls, and sets ?photo=', async ({ page }) => {
    await page.goto(PATH);
    const link = await openPhoto(page, 2);
    const file = await link.getAttribute('data-photo-file');
    await expect(page).toHaveURL(new RegExp(`\\?photo=${file}$`));
    const dialog = viewer(page);
    await expect(dialog.locator('[data-pv-counter]')).toHaveText('03 / 16');
    await expect(dialog.getByRole('status').filter({ hasText: /^Photo/ })).toHaveText('Photo 3 of 16');
    await expect(dialog.getByRole('button', { name: 'close' })).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Previous photo' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Next photo' })).toBeVisible();
    await expandInfo(page);
    await expect(dialog.getByRole('button', { name: 'share' })).toBeVisible();
    await expect(dialog.locator('[data-pv-title]')).toHaveText('Elmiene');
    await expect(dialog.locator('[data-pv-meta]')).toHaveText('29 November 2026 · Melkweg, Amsterdam');
    await expect(dialog.getByRole('link', { name: 'view the gig →' })).toHaveAttribute('href', PATH);
    await expect(dialog.getByRole('link', { name: 'download' })).toHaveAttribute(
      'href',
      (await link.getAttribute('data-photo-download'))!,
    );
    await expect(dialog.locator('[data-pv-specs]')).toHaveText(/f\/\d/);
    // The dialog is named after the photo.
    const alt = await link.locator('img[srcset]').getAttribute('alt');
    await expect(dialog).toHaveAttribute('aria-label', alt!);
  });

  test('every control is at least 44×44px and the photo area fits the screen', async ({ page }) => {
    await page.goto(PATH);
    await openPhoto(page, 0);
    const dialog = viewer(page);
    for (const name of ['close', 'Previous photo', 'Next photo', 'info']) {
      const box = (await dialog.getByRole('button', { name }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    const box = (await dialog.locator('[data-pv-stage]').boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('arrow keys move between photos without adding history, and Escape closes and returns focus', async ({
    page,
  }) => {
    await page.goto(PATH);
    await openPhoto(page, 0);
    const counter = viewer(page).locator('[data-pv-counter]');
    const length = await page.evaluate(() => history.length);
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('02 / 16');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('03 / 16');
    await page.keyboard.press('ArrowLeft');
    await expect(counter).toHaveText('02 / 16');
    await expect(page).toHaveURL(new RegExp(`\\?photo=${await photos(page).nth(1).getAttribute('data-photo-file')}$`));
    expect(await page.evaluate(() => history.length)).toBe(length);
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    // Focus goes back to the photo the visitor was looking at.
    await expect(photos(page).nth(1)).toBeFocused();
  });

  test('the close button closes and returns focus to the opening photo', async ({ page }) => {
    await page.goto(PATH);
    const link = await openPhoto(page, 4);
    await viewer(page).getByRole('button', { name: 'close' }).click();
    await expect(viewer(page)).toBeHidden();
    await expect(link).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  });

  test('Back closes the view in the same document, and Forward reopens it', async ({ page }) => {
    await page.goto(PATH);
    // A marker for a full reload, and a count of router navigations (Astro's ClientRouter fires
    // astro:before-preparation for each), so the test holds with or without the router.
    await page.evaluate(() => {
      const w = window as unknown as { marker: number; routed: number };
      w.marker = 1;
      w.routed = 0;
      document.addEventListener('astro:before-preparation', () => w.routed++);
    });
    const link = await openPhoto(page, 1);
    await page.goBack();
    await expect(viewer(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    await expect(link).toBeFocused();
    // No page load happened: the marker set before opening is still there.
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await page.goForward();
    await expect(viewer(page)).toBeVisible();
    await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('02 / 16');
    await viewer(page).getByRole('button', { name: 'close' }).click();
    await expect(viewer(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    expect(await page.evaluate(() => (window as unknown as { routed: number }).routed)).toBe(0);
  });

  test('a shared link opens that photo on load', async ({ page }) => {
    await page.goto(PATH);
    const file = await photos(page).nth(5).getAttribute('data-photo-file');
    await page.goto(`${PATH}?photo=${file}`);
    await expect(viewer(page)).toBeVisible();
    await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('06 / 16');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    await expect(photos(page).nth(5)).toBeFocused();
  });

  test('share copies the link when the Web Share API is missing', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      const copied: string[] = [];
      (window as unknown as { copied: string[] }).copied = copied;
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text: string) => void copied.push(text) },
        configurable: true,
      });
    });
    await page.goto(PATH);
    const link = await openPhoto(page, 0);
    await expandInfo(page);
    await viewer(page).getByRole('button', { name: 'share' }).click();
    await expect(viewer(page).getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();
    const copied = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
    expect(copied).toEqual([new URL(`${PATH}?photo=${await link.getAttribute('data-photo-file')}`, page.url()).href]);
  });

  test('swipes move between photos and swipe down closes (touch)', async ({ page, hasTouch }) => {
    test.skip(!hasTouch, 'touch devices only');
    await page.goto(PATH);
    await openPhoto(page, 0);
    const counter = viewer(page).locator('[data-pv-counter]');
    const stage = viewer(page).locator('[data-pv-stage]');
    const swipe = (dx: number, dy: number) =>
      stage.evaluate(
        (el, [dx, dy]) => {
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const fire = (type: string, px: number, py: number) =>
            el.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 7,
                pointerType: 'touch',
                isPrimary: true,
                clientX: px,
                clientY: py,
                bubbles: true,
              }),
            );
          fire('pointerdown', x, y);
          fire('pointermove', x + dx! / 2, y + dy! / 2);
          fire('pointerup', x + dx!, y + dy!);
        },
        [dx, dy],
      );
    await swipe(-150, 0);
    await expect(counter).toHaveText('02 / 16');
    await swipe(150, 0);
    await expect(counter).toHaveText('01 / 16');
    await swipe(0, 200);
    await expect(viewer(page)).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  });

  test.describe('dragging on touch screens', () => {
    /** A one-finger drag through `points` (offsets from the stage centre), `gap` ms between events. */
    const drag = (page: Page, points: [number, number][], gap = 16) =>
      viewer(page)
        .locator('[data-pv-stage]')
        .evaluate(
          async (el, [points, gap]) => {
            const r = el.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            const fire = (type: string, [dx, dy]: [number, number]) =>
              el.dispatchEvent(
                new PointerEvent(type, {
                  pointerId: 9,
                  pointerType: 'touch',
                  isPrimary: true,
                  clientX: x + dx,
                  clientY: y + dy,
                  bubbles: true,
                }),
              );
            const wait = () => new Promise((resolve) => setTimeout(resolve, gap as number));
            const list = points as [number, number][];
            fire('pointerdown', [0, 0]);
            for (const point of list.slice(0, -1)) {
              await wait();
              fire('pointermove', point);
            }
            await wait();
            fire('pointerup', list.at(-1)!);
          },
          [points, gap] as const,
        );
    const frameX = (page: Page) =>
      viewer(page)
        .locator('[data-pv-frame]')
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);

    test.beforeEach(({ hasTouch }) => test.skip(!hasTouch, 'touch devices only'));

    test('a short, slow drag springs back to the same photo', async ({ page }) => {
      await page.goto(PATH);
      await openPhoto(page, 3);
      await drag(
        page,
        [
          [-6, 0],
          [-14, 0],
          [-20, 0],
          [-20, 0],
        ],
        60,
      );
      await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('04 / 16');
      await expect.poll(() => frameX(page)).toBe(0);
    });

    test('a full swipe slides out, then the next photo slides in', async ({ page }) => {
      await page.goto(PATH);
      await openPhoto(page, 3);
      const frame = viewer(page).locator('[data-pv-frame]');
      // The slide is short: record that it happened rather than race it.
      await frame.evaluate((el) => {
        new MutationObserver(() => {
          if (el.classList.contains('is-sliding')) (window as unknown as { slid: boolean }).slid = true;
        }).observe(el, { attributes: true, attributeFilter: ['class'] });
      });
      await drag(page, [
        [-40, 0],
        [-150, 0],
        [-150, 0],
      ]);
      await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('05 / 16');
      expect(await page.evaluate(() => (window as unknown as { slid?: boolean }).slid)).toBe(true);
      await expect(frame).not.toHaveClass(/is-sliding/);
      await expect.poll(() => frameX(page)).toBe(0);
    });

    test('the photo follows the finger once the drag locks sideways', async ({ page }) => {
      await page.goto(PATH);
      await openPhoto(page, 3);
      await viewer(page)
        .locator('[data-pv-stage]')
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          const at = (type: string, dx: number, dy: number) =>
            el.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 9,
                pointerType: 'touch',
                isPrimary: true,
                clientX: r.left + r.width / 2 + dx,
                clientY: r.top + r.height / 2 + dy,
                bubbles: true,
              }),
            );
          at('pointerdown', 0, 0);
          at('pointermove', -12, 2);
          at('pointermove', -70, 30);
        });
      // Locked to the sideways axis: it follows the finger across and ignores the drift down.
      await expect.poll(() => frameX(page)).toBeCloseTo(-70, 0);
      const y = await viewer(page)
        .locator('[data-pv-frame]')
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
      expect(y).toBe(0);
    });

    test('at the first photo a drag rubber-bands instead of wrapping', async ({ page }) => {
      await page.goto(PATH);
      await openPhoto(page, 0);
      const stage = viewer(page).locator('[data-pv-stage]');
      // Hold the finger 200px to the right and look before letting go.
      await stage.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = (type: string, dx: number) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 9,
              pointerType: 'touch',
              isPrimary: true,
              clientX: r.left + r.width / 2 + dx,
              clientY: r.top + r.height / 2,
              bubbles: true,
            }),
          );
        at('pointerdown', 0);
        at('pointermove', 100);
        at('pointermove', 200);
      });
      const pulled = await frameX(page);
      expect(pulled).toBeGreaterThan(0);
      expect(pulled).toBeLessThan(100);
      // Letting go there springs back: there's no photo before the first.
      await stage.evaluate((el) => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: 9,
            pointerType: 'touch',
            isPrimary: true,
            clientX: r.left + r.width / 2 + 200,
            clientY: r.top + r.height / 2,
            bubbles: true,
          }),
        );
      });
      await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('01 / 16');
      await expect.poll(() => frameX(page)).toBe(0);
    });

    test('with reduced motion a swipe changes the photo at once', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(PATH);
      await openPhoto(page, 3);
      await drag(page, [
        [-80, 0],
        [-150, 0],
      ]);
      await expect(viewer(page).locator('[data-pv-counter]')).toHaveText('05 / 16');
      await expect(viewer(page).locator('[data-pv-frame]')).not.toHaveClass(/is-sliding/);
    });

    for (const [label, index] of [
      ['an upright photo', 3],
      ['a landscape photo turned sideways', 8],
    ] as const) {
      test(`the previous and next buttons are visible, 44px, clear of the card and work, on ${label}`, async ({
        page,
      }) => {
        await page.addInitScript(() => {
          if (screen.orientation) Object.defineProperty(screen.orientation, 'lock', { value: undefined });
        });
        await page.goto(PATH);
        await openPhoto(page, index);
        const viewport = page.viewportSize()!;
        for (const name of ['Previous photo', 'Next photo']) {
          const button = viewer(page).getByRole('button', { name });
          await expect(button).toBeVisible();
          const box = (await button.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
          expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
          // Nothing (the info card included) covers its centre.
          const hit = await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          });
          expect(hit).toBe(true);
        }
        await expandInfo(page);
        await viewer(page).getByRole('button', { name: 'Next photo' }).click();
        await expect(viewer(page).locator('[data-pv-counter]')).toHaveText(
          `${String(index + 2).padStart(2, '0')} / 16`,
        );
        await viewer(page).getByRole('button', { name: 'Previous photo' }).click();
        await expect(viewer(page).locator('[data-pv-counter]')).toHaveText(
          `${String(index + 1).padStart(2, '0')} / 16`,
        );
      });
    }
  });

  test('the info card starts closed on phones and open on larger screens, and remembers the choice', async ({
    page,
  }) => {
    await page.goto(PATH);
    await openPhoto(page, 0);
    const toggle = viewer(page).getByRole('button', { name: 'info' });
    const small = page.viewportSize()!.width < 768;
    await expect(toggle).toHaveAttribute('aria-expanded', String(!small));
    await expect(viewer(page).locator('[data-pv-info]')).toBeVisible({ visible: !small });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(small));
    await page.keyboard.press('Escape');
    await openPhoto(page, 1);
    await expect(toggle).toHaveAttribute('aria-expanded', String(small));
  });

  test('a landscape photo turns sideways on a portrait screen, and rotate switches it back', async ({ page }) => {
    // Headless browsers can't lock the orientation; take the CSS rotation path everywhere.
    await page.addInitScript(() => {
      if (screen.orientation) Object.defineProperty(screen.orientation, 'lock', { value: undefined });
    });
    await page.goto(PATH);
    await openPhoto(page, 8); // landscape
    const dialog = viewer(page);
    const rotate = dialog.getByRole('button', { name: 'rotate' });
    const viewport = page.viewportSize()!;
    if (viewport.height <= viewport.width) {
      await expect(dialog).not.toHaveClass(/is-rotated/);
      await expect(rotate).toBeHidden();
      return;
    }
    await expect(dialog).toHaveClass(/is-rotated/);
    await expect(rotate).toHaveAttribute('aria-pressed', 'true');
    // The frame is the screen turned sideways.
    const frame = (await dialog.locator('[data-pv-frame]').boundingBox())!;
    expect(Math.round(frame.width)).toBe(viewport.width);
    expect(Math.round(frame.height)).toBe(viewport.height);
    await rotate.click();
    await expect(dialog).not.toHaveClass(/is-rotated/);
    await expect(rotate).toHaveAttribute('aria-pressed', 'false');
    // A portrait photo stays upright and hides the toggle.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(rotate).toBeHidden();
    // The choice lasts the visit.
    await page.keyboard.press('Escape');
    await openPhoto(page, 9);
    await expect(dialog).not.toHaveClass(/is-rotated/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('a modified click still opens the raw image (no view)', async ({ page, browserName, isMobile }) => {
    test.skip(isMobile, 'no modifier clicks on phones');
    await page.goto(PATH);
    const link = photos(page).first();
    const modifier = browserName === 'webkit' ? 'Meta' : 'Control';
    const [popup] = await Promise.all([
      page
        .context()
        .waitForEvent('page', { timeout: 5000 })
        .catch(() => null),
      link.click({ modifiers: [modifier] }),
    ]);
    await expect(viewer(page)).toBeHidden();
    await popup?.close();
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has no serious or critical axe violations while open in the ${colorScheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(PATH);
      await openPhoto(page, 0);
      await expandInfo(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const blocking = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.help}`);
      expect(blocking).toEqual([]);
    });
  }
});

// The same view on /gallery's all-photos grid (#18), where photos from every gig mix and a filter
// can hide some. There the URL names the gig too, because file names repeat across gigs.
test.describe('photo view on /gallery', () => {
  const visiblePhotos = (page: Page) => page.locator('[data-gallery-entry]:visible a[data-photo]');

  test('opens from the grid with a gig-qualified URL and the photo’s own gig on the card', async ({ page }) => {
    await page.goto('/gallery/');
    const link = await openPhoto(page, 0);
    const gig = (await link.getAttribute('data-photo-gig'))!;
    const file = (await link.getAttribute('data-photo-file'))!;
    await expect(page).toHaveURL(new RegExp(`/gallery/\\?photo=${gig}%2F${file}$`));
    const dialog = viewer(page);
    const total = await photos(page).count();
    await expect(dialog.locator('[data-pv-counter]')).toHaveText(`01 / ${String(total).padStart(2, '0')}`);
    await expandInfo(page);
    await expect(dialog.locator('[data-pv-title]')).toHaveText((await link.getAttribute('data-photo-title'))!);
    await expect(dialog.locator('[data-pv-meta]')).toHaveText((await link.getAttribute('data-photo-meta'))!);
    await expect(dialog.getByRole('link', { name: 'view the gig →' })).toHaveAttribute('href', `/gallery/${gig}/`);
  });

  test('previous and next stay inside an active filter', async ({ page }) => {
    await page.goto('/gallery/?artist=jahson-paynter');
    await expect(visiblePhotos(page)).toHaveCount(2);
    const first = visiblePhotos(page).first();
    await first.click();
    const dialog = viewer(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-pv-counter]')).toHaveText('01 / 02');
    await expect(page).toHaveURL(/\?artist=jahson-paynter&photo=/);
    await dialog.getByRole('button', { name: 'Next photo' }).click();
    await expect(dialog.locator('[data-pv-counter]')).toHaveText('02 / 02');
    const second = (await visiblePhotos(page).nth(1).getAttribute('data-photo-file'))!;
    await expect(page).toHaveURL(new RegExp(`photo=[^&]*${second}$`));
    await expect(dialog.getByRole('button', { name: 'Next photo' })).toBeDisabled();
    // The card's gig link is the support act's gig (Elmiene's), not the artist.
    await expandInfo(page);
    await expect(dialog.getByRole('link', { name: 'view the gig →' })).toHaveAttribute(
      'href',
      `/gallery/${await first.getAttribute('data-photo-gig')}/`,
    );
  });

  test('"view the gig →" goes to that photo’s gig page', async ({ page }) => {
    await page.goto('/gallery/');
    const link = await openPhoto(page, 3);
    const gig = (await link.getAttribute('data-photo-gig'))!;
    await expandInfo(page);
    await viewer(page).getByRole('link', { name: 'view the gig →' }).click();
    await expect(page).toHaveURL(new RegExp(`/gallery/${gig}/$`));
    await expect(page.locator('[data-gallery-photos]')).toHaveAttribute('data-slug', gig);
    await expect(page.locator('dialog[data-photo-viewer][open]')).toHaveCount(0);
  });

  test('Back closes the view and keeps the filter, with no router navigation', async ({ page }) => {
    await page.goto('/gallery/?artist=jahson-paynter');
    await page.evaluate(() => {
      const w = window as unknown as { routed: number };
      w.routed = 0;
      document.addEventListener('astro:before-preparation', () => w.routed++);
    });
    const link = visiblePhotos(page).first();
    await link.click();
    await expect(viewer(page)).toBeVisible();
    await page.goBack();
    await expect(viewer(page)).toBeHidden();
    await expect(page).toHaveURL(/\/gallery\/\?artist=jahson-paynter$/);
    await expect(visiblePhotos(page)).toHaveCount(2);
    await expect(link).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { routed: number }).routed)).toBe(0);
  });

  test('a shared /gallery link opens that photo on load', async ({ page }) => {
    await page.goto('/gallery/');
    const link = photos(page).nth(5);
    const key = `${await link.getAttribute('data-photo-gig')}/${await link.getAttribute('data-photo-file')}`;
    await page.goto(`/gallery/?photo=${encodeURIComponent(key)}`);
    await expect(viewer(page)).toBeVisible();
    await expect(viewer(page).locator('[data-pv-counter]')).toHaveText(/^06 \//);
  });
});

test('the built CSS keeps -webkit-backdrop-filter for Safari before 18', async ({ page, request }) => {
  await page.goto(PATH);
  // Raw text, not CSSOM: browsers that don't know the prefix drop it from document.styleSheets.
  const inline = await page.locator('style').evaluateAll((els) => els.map((el) => el.textContent ?? ''));
  const hrefs = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLLinkElement).href));
  const linked = await Promise.all(hrefs.map(async (href) => (await request.get(href)).text()));
  const css = [...inline, ...linked].join('\n');
  expect(css).toMatch(/-webkit-backdrop-filter:\s*blur\(20px\)/);
  expect(css).toMatch(/[^-]backdrop-filter:\s*blur\(20px\)/);
});

test.describe('photo view without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a photo link goes straight to the full-size WebP', async ({ page }) => {
    await page.goto(PATH);
    const link = photos(page).first();
    const href = await link.getAttribute('href');
    expect(href).toMatch(/\.webp$/);
    await expect(page.locator('dialog[data-photo-viewer]')).toBeHidden();
    // Follow the link without loading the (remote) image.
    let requested = '';
    await page.route('**/*.webp', (route) => {
      if (route.request().isNavigationRequest()) requested = route.request().url();
      return route.fulfill({ status: 200, contentType: 'image/webp', body: '' });
    });
    await link.click();
    await expect.poll(() => requested).toBe(href);
  });
});
