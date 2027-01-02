import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { toSlug } from '../../src/lib/slugify';

// Routes come from the real content, so a new gig is covered without editing this file.
const SERIES_DIR = new URL('../../content/series/', import.meta.url);
const GIGS = readdirSync(SERIES_DIR)
  .filter((f) => f.endsWith('.yaml'))
  .map((f) => {
    const yaml = readFileSync(new URL(f, SERIES_DIR), 'utf8');
    const field = (key: string) => yaml.match(new RegExp(`^${key}:\\s*'?(.*?)'?\\s*$`, 'm'))?.[1];
    // `support: ['A', 'B']` on one line, as the content files write it.
    const support = [...(field('support') ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    // `band:` members as `  - name: 'A'`, and photos' `    artists: ['A', 'B']`.
    const band = [...yaml.matchAll(/^ {2}- name: '([^']+)'$/gm)].map((m) => m[1]);
    const tagged = [...yaml.matchAll(/^ {4}artists: \[(.*)\]$/gm)].flatMap((m) =>
      [...m[1].matchAll(/'([^']+)'/g)].map((n) => n[1]),
    );
    return {
      slug: f.replace(/\.yaml$/, ''),
      title: field('title')!,
      artist: field('artist'),
      support,
      band,
      tagged,
      date: field('date')!,
    };
  })
  .sort((a, b) => b.date.localeCompare(a.date)); // newest first, like /gallery
// Headliners, support acts, band members and anyone tagged in a photo: all get artist pages.
const NAMES = [
  ...new Set(GIGS.flatMap((g) => [...(g.artist ? [g.artist] : []), ...g.support, ...g.band, ...g.tagged])),
];
const ARTISTS = [...new Set(NAMES.map(toSlug))];
const ROUTES = [
  ...GIGS.map((g) => `/gallery/${g.slug}/`),
  ...ARTISTS.map((a) => `/gallery/artists/${a}/`),
  '/gallery/artists/',
];

async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

for (const route of ROUTES) {
  test.describe(route, () => {
    test('returns 200 with one h1, a short description and a canonical URL', async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(description!.length).toBeGreaterThan(0);
      expect(description!.length).toBeLessThanOrEqual(155);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `https://portfolio.paulkallarackel.com${route}`,
      );
    });

    test('has no horizontal overflow', async ({ page }) => {
      await page.goto(route);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('has at most one eager image, and every image has width and height', async ({ request }) => {
      const html = await (await request.get(route)).text();
      expect(html.match(/loading="eager"/g)?.length ?? 0).toBeLessThanOrEqual(1);
      for (const img of html.match(/<img\b[^>]*>/g) ?? []) {
        expect(img).toMatch(/\swidth="\d+"/);
        expect(img).toMatch(/\sheight="\d+"/);
      }
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`has no serious or critical axe violations in the ${colorScheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  });
}

test.describe('gig page', () => {
  const elmiene = GIGS.find((g) => g.slug === '2026-11-29-concert-elmiene')!;
  const path = `/gallery/${elmiene.slug}/`;

  test('the meta line is a breadcrumb back through the gigs to the gallery, with the date and place', async ({
    page,
  }) => {
    await page.goto(path);
    const crumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumb).toHaveText(/gallery\s*\/\s*gigs\s*\/\s*29 November 2026 · Melkweg, Amsterdam/);
    await expect(crumb.getByRole('link', { name: 'gallery' })).toHaveAttribute('href', '/gallery/');
    await expect(crumb.getByRole('link', { name: 'gigs' })).toHaveAttribute('href', '/gallery/gigs/');
    await expect(crumb.locator('time')).toHaveAttribute('datetime', '2026-11-29');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Elmiene');
    // An ordered list whose last item is the current page.
    await expect(crumb.locator('ol > li')).toHaveCount(3);
    await expect(crumb.locator('ol > li').last()).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveTitle('Elmiene, 29 November 2026 · Paul Kallarackel');
  });

  test('links the artist and the tags', async ({ page }) => {
    await page.goto(path);
    await page.getByRole('link', { name: 'Elmiene', exact: true }).click();
    await expect(page).toHaveURL(/\/gallery\/artists\/elmiene\/$/);
    await page.goBack();
    await expect(page.getByRole('link', { name: 'black-and-white', exact: true })).toHaveAttribute(
      'href',
      '/gallery/?tag=black-and-white',
    );
  });

  test('every photo is a figure whose link carries the maximised-view hooks and opens the largest WebP', async ({
    page,
  }) => {
    await page.goto(path);
    const links = page.locator('[data-gallery-photos] a[data-photo]');
    const count = await links.count();
    expect(count).toBe(16);
    for (let i = 0; i < count; i++) {
      const link = links.nth(i);
      await expect(link).toHaveAttribute('data-photo-index', String(i));
      await expect(link).toHaveAttribute('data-photo-slug', elmiene.slug);
      // The same hooks as the /gallery grid, so one maximised view serves both.
      await expect(link).toHaveAttribute('data-photo-gig', elmiene.slug);
      const artists = JSON.parse((await link.getAttribute('data-photo-artists'))!);
      expect(Array.isArray(artists) && artists.length > 0).toBe(true);
      const file = await link.getAttribute('data-photo-file');
      expect(file).toMatch(/^[A-Za-z0-9_-]+$/);
      await expect(link).toHaveAttribute('href', new RegExp(`/${elmiene.slug}/${file}-(2400|1600)\\.webp$`));
      await expect(link).toHaveAttribute('data-photo-full', (await link.getAttribute('href'))!);
      expect(await link.evaluate((a) => a.closest('figure') !== null)).toBe(true);
    }
    // First photo only is eager.
    await expect(page.locator('main img[srcset][loading="eager"]')).toHaveCount(1);
    await expect(links.first().locator('img[srcset]')).toHaveAttribute('fetchpriority', 'high');
  });

  test('shows the compact specs line without the camera name', async ({ page }) => {
    await page.goto(path);
    const line = page.locator('[data-photo-specs-line]').first();
    await expect(line).toHaveText('49mm · f/4.5 · 1/1250 · iso 6400');
    await expect(page.locator('main')).not.toContainText('RX100');
  });

  test('lays landscapes full width and pairs portraits side by side from md up', async ({ page }) => {
    await page.goto(path);
    const full = page.locator('.photo-row--full').first();
    const pair = page.locator('.photo-row--pair').first();
    await expect(full.locator('figure')).toHaveCount(1);
    await expect(pair.locator('figure')).toHaveCount(2);
    const [a, b] = await pair
      .locator('img[srcset]')
      .evaluateAll((imgs) => imgs.map((img) => img.getBoundingClientRect().toJSON() as DOMRect));
    const viewport = page.viewportSize()!;
    if (viewport.width >= 768) {
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1); // same row
      expect(Math.abs(a.height - b.height)).toBeLessThanOrEqual(2); // same height
    } else {
      expect(b.y).toBeGreaterThan(a.y + a.height - 1); // stacked
    }
    // Never cropped: each photo keeps its own aspect ratio.
    for (const img of await page.locator('[data-gallery-photos] img[srcset]').all()) {
      const ratio = await img.evaluate((el: HTMLImageElement) => {
        const r = el.getBoundingClientRect();
        return {
          drawn: r.width / r.height,
          attr: +el.getAttribute('width')! / +el.getAttribute('height')!,
        };
      });
      expect(Math.abs(ratio.drawn - ratio.attr)).toBeLessThan(0.02);
    }
  });

  test('previous and next go to the neighbouring gigs in time', async ({ page }) => {
    const i = GIGS.indexOf(elmiene);
    const older = GIGS[i + 1];
    const newer = GIGS[i - 1];
    await page.goto(path);
    const nav = page.getByRole('navigation', { name: 'More from the gallery' });
    await nav.getByRole('link', { name: new RegExp(`older gig\\s*${older.title}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/gallery/${older.slug}/$`));
    await page.goto(path);
    await nav.getByRole('link', { name: new RegExp(`newer gig\\s*${newer.title}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/gallery/${newer.slug}/$`));
  });

  test('the newest gig has no next link, and the oldest no previous link', async ({ page }) => {
    await page.goto(`/gallery/${GIGS[0].slug}/`);
    await expect(page.locator('a[rel="next"]')).toHaveCount(0);
    await expect(page.locator('a[rel="prev"]')).toHaveCount(1);
    await page.goto(`/gallery/${GIGS.at(-1)!.slug}/`);
    await expect(page.locator('a[rel="prev"]')).toHaveCount(0);
  });

  test('uses the cover at 1600 as the Open Graph image', async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      new RegExp(`/${elmiene.slug}/[A-Za-z0-9_-]+-1600\\.webp$`),
    );
  });
});

test.describe('music JSON', () => {
  // A gig page carries its headliner's music, never a support act's.
  const pages = [
    ...GIGS.filter((g) => g.artist).map((g) => ({ path: `/gallery/${g.slug}/`, artist: g.artist! })),
    ...NAMES.map((name) => ({ path: `/gallery/artists/${toSlug(name)}/`, artist: name })),
  ];
  for (const { path, artist } of pages) {
    test(`${path} carries valid artist music`, async ({ request }) => {
      test.skip(test.info().project.name !== 'laptop', 'HTML only: runs once, on laptop');
      const html = await (await request.get(path)).text();
      const scripts = [...html.matchAll(/<script type="application\/json" data-music>([\s\S]*?)<\/script>/g)];
      expect(scripts).toHaveLength(1);
      const data = JSON.parse(scripts[0][1]);
      expect(data.artist).toBe(toSlug(artist));
      expect(data.title).toBe(artist);
      if (data.music !== undefined) expect(typeof data.music).toBe('object');
    });
  }
});

test.describe('artist page', () => {
  test('lists the gigs, then only the photos the artist is in, without filters', async ({ page }) => {
    await page.goto('/gallery/artists/elmiene/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Elmiene');
    // 16 photos at the gig, less Jahson Paynter's 2 and the backing singers' 1 without Elmiene.
    const photos = page.locator('[data-gallery-photos] a[data-photo]');
    await expect(photos).toHaveCount(13);
    for (const link of await photos.all()) {
      expect(JSON.parse((await link.getAttribute('data-photo-artists'))!)).toContain('elmiene');
    }
    await expect(page.locator('[data-gallery-controls]')).toHaveCount(0);
    await page.locator('[data-artist-gigs]').getByRole('link', { name: 'Elmiene', exact: true }).click();
    await expect(page).toHaveURL(/\/gallery\/2026-11-29-concert-elmiene\/$/);
  });

  test('the artists index links every artist', async ({ page }) => {
    await page.goto('/gallery/artists/');
    for (const slug of ARTISTS) {
      await expect(page.locator(`a[href="/gallery/artists/${slug}/"]`)).toHaveCount(1);
    }
  });
});

test('every link on /gallery and the new pages resolves (no 404s)', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'laptop', 'crawl: runs once, on laptop');
  const seen = new Set<string>();
  const queue = ['/gallery/'];
  while (queue.length) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    if (!path.startsWith('/gallery')) continue; // check the target, don't crawl the rest of the site
    await page.goto(path);
    const hrefs = await page.locator('main a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    for (const href of hrefs) {
      const clean = href.split('#')[0];
      if (!seen.has(clean)) queue.push(clean);
    }
  }
  expect(seen.size).toBeGreaterThan(ROUTES.length);
});

test('every built page has a unique title', async ({ request }) => {
  test.skip(test.info().project.name !== 'laptop', 'HTML only: runs once, on laptop');
  const xml = await (await request.get('/sitemap-0.xml')).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  expect(paths).toEqual(expect.arrayContaining(ROUTES));
  const titles = new Map<string, string>();
  for (const path of paths) {
    const html = await (await request.get(path)).text();
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
    expect(title, path).toBeTruthy();
    expect(titles.get(title!), `${path} repeats the title "${title}"`).toBeUndefined();
    titles.set(title!, path);
  }
  expect(titles.get('Elmiene: all gigs · Paul Kallarackel')).toBe('/gallery/artists/elmiene/');
});

test.describe('support acts', () => {
  const isaiah = GIGS.find((g) => g.slug === '2026-11-12-concert-isaiah-falls')!;

  test('the content lists the real support acts', () => {
    expect(isaiah.support).toEqual(['Raahiim']);
    expect(GIGS.find((g) => g.slug === '2026-11-29-concert-elmiene')!.support).toEqual(['Jahson Paynter']);
  });

  test("the gig page links the support act to their artist page, and stays the headliner's", async ({ page }) => {
    await page.goto(`/gallery/${isaiah.slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Isaiah Falls');
    await expect(page.getByRole('link', { name: 'Isaiah Falls', exact: true })).toHaveAttribute(
      'href',
      '/gallery/artists/isaiah-falls/',
    );
    await expect(page.locator('[data-gallery-photos]')).toHaveAttribute('data-artist', 'isaiah-falls');
    const music = JSON.parse((await page.locator('script[data-music]').textContent())!);
    expect(music.artist).toBe('isaiah-falls');
    await page.getByRole('link', { name: 'Raahiim', exact: true }).click();
    await expect(page).toHaveURL(/\/gallery\/artists\/raahiim\/$/);
  });

  test('a support act\'s artist page lists the gig, labelled "support", and only their photos', async ({ page }) => {
    await page.goto('/gallery/artists/raahiim/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Raahiim');
    await expect(page).toHaveTitle('Raahiim: all gigs · Paul Kallarackel');
    const gig = page.locator('[data-artist-gigs] li');
    await expect(gig).toHaveCount(1);
    await expect(gig.getByRole('link')).toHaveAttribute('href', `/gallery/${isaiah.slug}/`);
    await expect(gig.locator('[data-artist-gig-note]')).toHaveText('· support');
    const photos = page.locator('[data-gallery-photos] a[data-photo]');
    await expect(photos).toHaveCount(isaiah.tagged.filter((name) => name === 'Raahiim').length);
    for (const link of await photos.all()) {
      await expect(link).toHaveAttribute('href', `/gallery/${isaiah.slug}/`);
      await expect(link).toHaveAttribute('data-photo-artists', '["raahiim"]');
    }
    const music = JSON.parse((await page.locator('script[data-music]').textContent())!);
    expect(music).toMatchObject({ artist: 'raahiim', title: 'Raahiim' });
  });

  test("a headliner's own gigs carry no support label", async ({ page }) => {
    await page.goto('/gallery/artists/isaiah-falls/');
    await expect(page.locator('[data-artist-gig-note]')).toHaveCount(0);
  });
});

test.describe('band', () => {
  const elmiene = GIGS.find((g) => g.slug === '2026-11-29-concert-elmiene')!;

  test('the content lists the backing singers', () => {
    expect(elmiene.band).toEqual(['Rebecca McCartney', 'Aaron Wesly']);
  });

  test('the gig page says who played with the headliner, and links their artist pages', async ({ page }) => {
    await page.goto(`/gallery/${elmiene.slug}/`);
    const band = page.locator('[data-gig-band]');
    await expect(band).toHaveText(/Rebecca McCartney.*and\s*Aaron Wesly.*\(backing vocals\)/s);
    // The gig stays keyed to its headliner.
    expect(JSON.parse((await page.locator('script[data-music]').textContent())!).artist).toBe('elmiene');
    await band.getByRole('link', { name: 'Aaron Wesly', exact: true }).click();
    await expect(page).toHaveURL(/\/gallery\/artists\/aaron-wesly\/$/);
  });

  test("a band member's page labels the gig with their role and shows only their photos", async ({ page }) => {
    await page.goto('/gallery/artists/rebecca-mccartney/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rebecca McCartney');
    await expect(page.locator('[data-artist-gigs] [data-artist-gig-note]')).toHaveText('· backing vocals');
    await expect(page.getByRole('link', { name: 'Rebecca McCartney on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/rebeccamccartneymusic/',
    );
    const photos = page.locator('[data-gallery-photos] a[data-photo]');
    await expect(photos).toHaveCount(elmiene.tagged.filter((name) => name === 'Rebecca McCartney').length);
    for (const link of await photos.all()) {
      expect(JSON.parse((await link.getAttribute('data-photo-artists'))!)).toContain('rebecca-mccartney');
    }
  });
});

test.describe('artist links', () => {
  test("the artist page links the artist's official accounts, labelled with their name", async ({ page }) => {
    await page.goto('/gallery/artists/elmiene/');
    const links = page.locator('[data-artist-links] a');
    await expect(page.getByRole('link', { name: 'Elmiene on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/elmiene/',
    );
    await expect(page.getByRole('link', { name: "Elmiene's website (el-mean.com)" })).toHaveAttribute(
      'href',
      'https://el-mean.com/',
    );
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('rel', 'noopener');
      const box = (await link.boundingBox())!;
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    }
  });

  test("a gig page shows the headliner's and the support act's links next to their names", async ({ page }) => {
    await page.goto('/gallery/2026-11-12-concert-isaiah-falls/');
    await expect(page.getByRole('link', { name: 'Isaiah Falls on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/isaiahfalls/',
    );
    await expect(page.getByRole('link', { name: 'Isaiah Falls on Spotify' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Raahiim on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/raahiimmusic/',
    );
  });

  test('a support act with an artist file keeps the name and links from it', async ({ page }) => {
    await page.goto('/gallery/artists/jahson-paynter/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jahson Paynter');
    await expect(page.getByRole('link', { name: 'Jahson Paynter on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/jahsonpaynter/',
    );
  });
});
