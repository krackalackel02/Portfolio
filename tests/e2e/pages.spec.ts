import AxeBuilder from '@axe-core/playwright';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

const SITE = 'https://portfolio.paulkallarackel.com';
const ROUTES = [
  {
    path: '/',
    h1: /^hello\. i'm paul\. i photograph live music/,
    canonical: `${SITE}/`,
    og: 'DSC02597-Edit-2-1600.webp',
  },
  { path: '/about', h1: 'About', canonical: `${SITE}/about/`, og: 'DSC00191-1600.webp' },
  // The covers grid: the newest gig's cover is the OG image and the one eager photo.
  { path: '/gallery/', h1: 'Gallery', canonical: `${SITE}/gallery/`, og: 'DSC02597-Edit-2-1600.webp', photos: 'many' },
  {
    path: '/gallery/gigs/',
    h1: 'All gigs',
    canonical: `${SITE}/gallery/gigs/`,
    og: 'DSC02597-Edit-2-1600.webp',
    photos: 'many',
  },
];

async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

/** Waits for the hero entrance (if any) to finish, so axe checks the final colours. */
async function settled(page: Page) {
  for (const el of await page.locator('[data-hero-entrance]').all()) await expect(el).toHaveCSS('opacity', '1');
}

for (const route of ROUTES) {
  test.describe(route.path, () => {
    test('returns 200 with one h1, a short description, canonical and Open Graph image', async ({ page }) => {
      const response = await page.goto(route.path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(route.h1);
      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(description!.length).toBeLessThanOrEqual(155);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', route.canonical);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', new RegExp(`${route.og}$`));
    });

    test('has no horizontal overflow', async ({ page }) => {
      await page.goto(route.path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('its first photo is eager, high priority and has width and height', async ({ page }) => {
      await stubGallery(page);
      await page.goto(route.path);
      const img = page.locator('main img[srcset]').first();
      await expect(img).toHaveAttribute('width', /^\d+$/);
      await expect(img).toHaveAttribute('height', /^\d+$/);
      await expect(img).toHaveAttribute('loading', 'eager');
      await expect(img).toHaveAttribute('fetchpriority', 'high');
      await expect(img).toHaveAttribute('srcset', /800w.*1600w.*2400w/);
      expect((await img.getAttribute('alt'))!.length).toBeGreaterThan(10);
      if (route.photos === 'many') {
        expect(await page.locator('main img[srcset]').count()).toBeGreaterThan(1);
        await expect(page.locator('main img[srcset][loading="eager"]')).toHaveCount(1);
      } else {
        await expect(page.locator('main img[srcset]')).toHaveCount(1);
      }
      await expect(page.locator('link[rel="preconnect"]')).toHaveAttribute(
        'href',
        'https://gallery.paulkallarackel.com',
      );
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`has no serious or critical axe violations in the ${colorScheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(route.path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        await settled(page);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  });
}

test('the sitemap lists each route at its canonical URL', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'laptop', 'runs once, on laptop');
  const xml = await (await request.get('/sitemap-0.xml')).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const route of ROUTES) {
    await page.goto(route.path);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(locs).toContain(canonical);
  }
});

/**
 * A 1600×1 grey PNG stands in for every photo (CI has none). It's as wide as a real 1600 file, so the
 * browser's density-corrected naturalWidth stays above 0 (a 1×1 image listed as 1600w rounds to 0).
 */
function stubPng(width = 1600): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 0x80)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(row)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PHOTO = stubPng();

/** Serves the stand-in photo for every gallery URL, so pages render as they would with photos. */
async function stubGallery(page: Page) {
  await page.route('https://gallery.paulkallarackel.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PHOTO }),
  );
}

test.describe('hero on resize', () => {
  // A desktop window resized narrower, as people do. The 2400px file is missing (as in a cache that
  // only has 800 and 1600), so the photo must fall back to a smaller width instead of showing alt text.
  test('keeps showing a photo, never alt text, from laptop to tablet to phone', async ({ page }) => {
    test.skip(test.info().project.name !== 'laptop', 'runs once, on laptop (2x, so it picks 2400 first)');
    const requested: string[] = [];
    await page.route('https://gallery.paulkallarackel.com/**', (route) => {
      const url = route.request().url();
      requested.push(url);
      return url.endsWith('-2400.webp')
        ? route.fulfill({ status: 404, body: '' })
        : route.fulfill({ status: 200, contentType: 'image/png', body: PHOTO });
    });
    await page.goto('/');
    const img = page.locator('[data-hero] img[srcset]');
    for (const [width, height] of [
      [1440, 900],
      [820, 1180],
      [393, 852],
    ]) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
          message: `${width}px`,
        })
        .toBe(true);
      expect(await img.evaluate((el: HTMLImageElement) => el.currentSrc)).not.toMatch(/-2400\.webp$/);
      await expect(img).not.toHaveAttribute('data-failed');
      await expect(img).toHaveCSS('opacity', '1');
      // Alt text, if the browser ever paints it, is transparent.
      await expect(img).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    }
    expect(requested.some((url) => url.endsWith('-2400.webp'))).toBe(true);
  });

  test('a photo missing at every width is hidden, leaving the colour block', async ({ page }) => {
    test.skip(test.info().project.name !== 'laptop', 'runs once, on laptop');
    await page.route('https://gallery.paulkallarackel.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    const img = page.locator('[data-hero] img[srcset]');
    await expect(img).toHaveAttribute('data-failed', '');
    await expect(img).toHaveCSS('opacity', '0');
    await expect(img).toHaveAttribute('alt', /masked figures/);
  });
});

test.describe('home hero', () => {
  test('the Enter link is fully on screen without scrolling', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const box = (await page.getByRole('link', { name: 'Enter' }).boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  });

  test('from lg up, or on a landscape phone, the hero fills the screen below the header', async ({ page }) => {
    await page.goto('/');
    const viewport = page.viewportSize()!;
    test.skip(viewport.width < 1024 && viewport.width < viewport.height, 'portrait below lg: the hero is 66% tall');
    const header = (await page.getByRole('banner').boundingBox())!;
    const hero = (await page.locator('[data-hero]').boundingBox())!;
    expect(Math.abs(hero.y - (header.y + header.height))).toBeLessThanOrEqual(2);
    // The hero may grow past the screen only if its text needs more room than is left.
    expect(hero.height).toBeGreaterThanOrEqual(viewport.height - header.height - 2);
    if (viewport.width >= 1024)
      expect(Math.abs(hero.height - (viewport.height - header.height))).toBeLessThanOrEqual(2);
  });

  test('the Enter link goes to the gallery and is at least 44px tall', async ({ page }) => {
    await page.goto('/');
    const enter = page.getByRole('link', { name: 'Enter' });
    await expect(enter).toHaveAttribute('href', '/gallery');
    await expect(enter).toHaveCSS('opacity', '1');
    // Sub-pixel layout can report 43.99997; round to whole CSS pixels.
    const box = (await enter.boundingBox())!;
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
  });

  test('the photo fills the hero edge to edge', async ({ page }) => {
    await page.goto('/');
    const hero = (await page.locator('[data-hero]').boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(hero.x).toBe(0);
    expect(Math.round(hero.width)).toBe(width);
    const img = (await page.locator('[data-hero] img[srcset]').boundingBox())!;
    expect(Math.round(img.width)).toBe(width);
    expect(Math.round(img.height)).toBe(Math.round(hero.height));
  });

  test('under reduced motion the text is fully visible straight away', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('opacity', '1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('transform', 'none');
  });

  test('the entrance plays once per session', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('opacity', '1');
    expect(await page.evaluate(() => sessionStorage.getItem('hero-entrance-played'))).toBe('1');
    await page.reload();
    // Not animating on the second load: fully visible at once, with no inline GSAP styles.
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveAttribute('style', /opacity/);
  });

  test('works without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Enter' })).toBeVisible();
    await context.close();
  });
});

test.describe('about', () => {
  test('shows the portrait, the about text, a contact link and Instagram', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByRole('img', { name: /bench in front of a graffiti-covered train carriage/ })).toBeVisible();
    await expect(page.locator('main p').first()).toContainText(/I['’]m Paul\./);
    expect(await page.locator('main p').count()).toBeGreaterThanOrEqual(4);
    await expect(page.getByRole('main').getByRole('link', { name: 'Get in touch' })).toHaveAttribute(
      'href',
      '/contact',
    );
    await expect(page.getByRole('main').getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/kalla.snaps/',
    );
  });

  test('the header marks About as the current page', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
