import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { getByRole, queryAllByRole } from '@testing-library/dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import GalleryCover from '../../src/components/GalleryCover.astro';
import GalleryGrid from '../../src/components/GalleryGrid.astro';
import GalleryIndex from '../../src/components/GalleryIndex.astro';
import { initGalleryFilters } from '../../src/lib/gallery-filter';
import { GALLERY_BASE } from '../../src/lib/images';
import { GALLERY_ENTRIES } from './gallery-fixtures';

let container: AstroContainer;
let cleanup: (() => void) | undefined;

beforeAll(async () => {
  container = await AstroContainer.create();
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  window.history.replaceState(null, '', '/gallery/');
});

const artists = [{ name: 'Lumen Kid' }];
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

async function render(props: Record<string, unknown> = {}, url = '/gallery/') {
  window.history.replaceState(null, '', url);
  const html = await container.renderToString(GalleryGrid, {
    props: { entries: GALLERY_ENTRIES, artists, ...props },
  });
  const main = document.createElement('main');
  main.innerHTML = `<h1>Gallery</h1>${html}`;
  document.body.replaceChildren(main);
  return main.querySelector<HTMLElement>('[data-gallery]')!;
}

const visibleFiles = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-gallery-entry]')]
    .filter((li) => !li.hidden)
    .map((li) => li.querySelector<HTMLElement>('[data-photo]')!.dataset.photoFile);

const status = (root: HTMLElement) => root.querySelector('[data-gallery-status]')!.textContent;
const count = (root: HTMLElement) => root.querySelector('[data-gallery-count]')!.textContent;
const button = (root: HTMLElement, name: string | RegExp) => getByRole(root, 'button', { name });
const ALL = ['DSC00020', 'DSC00021', 'DSC00010', 'DSC00011', 'DSC00001'];

describe('GalleryGrid without JavaScript', () => {
  it('shows every photo, newest entry first, with the controls hidden', async () => {
    const root = await render();
    expect(visibleFiles(root)).toEqual(ALL);
    expect(root.querySelector<HTMLElement>('[data-gallery-controls]')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-gallery-empty]')!.hidden).toBe(true);
  });

  it('makes only the first photo eager and high priority, with width and height on every photo', async () => {
    const root = await render();
    const imgs = [...root.querySelectorAll('img[srcset]')];
    expect(imgs).toHaveLength(5);
    expect(imgs.filter((img) => img.getAttribute('loading') === 'eager')).toHaveLength(1);
    expect(imgs[0].getAttribute('fetchpriority')).toBe('high');
    for (const img of imgs) {
      expect(img.getAttribute('width')).toMatch(/^\d+$/);
      expect(img.getAttribute('height')).toMatch(/^\d+$/);
      expect(img.getAttribute('sizes')).toBe('(min-width: 1024px) 23vw, (min-width: 768px) 31vw, 47vw');
    }
    for (const img of imgs.slice(1)) expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('links each photo to its gig page with the maximised-view hooks', async () => {
    const root = await render();
    expect(root.querySelector('[data-gallery-photos]')).not.toBeNull();
    const link = root.querySelectorAll<HTMLAnchorElement>('a[data-photo]')[1];
    expect(link.getAttribute('href')).toBe('/gallery/2026-11-30-concert-lumen-kid/');
    expect({ ...link.dataset }).toEqual({
      photo: '',
      photoIndex: '1',
      photoSlug: '2026-11-30-concert-lumen-kid',
      photoFile: 'DSC00021',
      photoFull: `${GALLERY_BASE}/2026-11-30-concert-lumen-kid/DSC00021-2400.webp`,
      photoWidth: '2400',
      photoHeight: '1600',
      photoDownload: `${GALLERY_BASE}/2026-11-30-concert-lumen-kid/DSC00021.jpg`,
      photoGig: '2026-11-30-concert-lumen-kid',
      photoArtists: '["opening-act"]',
      photoTitle: 'Opening Act',
      photoMeta: '30 November 2026 · The Example Hall, Sampleton',
    });
    expect(getByRole(link, 'img').getAttribute('alt')).toBe('A singer in a cap leans into a stand microphone');
  });

  it('captions each photo with who is in it and the date', async () => {
    const root = await render();
    const captions = [...root.querySelectorAll('figcaption')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
    expect(captions.slice(0, 3)).toEqual([
      'Lumen Kid · 30 November 2026',
      'Opening Act · 30 November 2026',
      'Harbour Walk · 2026',
    ]);
    expect(root.querySelector('figcaption time')!.getAttribute('datetime')).toBe('2026-11-30');
  });

  it('renders no controls with the filters off', async () => {
    const root = await render({ filters: false });
    expect(root.querySelector('[data-gallery-controls]')).toBeNull();
    expect(root.querySelectorAll('[data-gallery-entry]')).toHaveLength(5);
  });

  it('keeps the tag select at 16px at every width, so iOS never zooms on focus', async () => {
    const root = await render();
    const select = root.querySelector('select')!;
    expect(select.classList.contains('text-base')).toBe(true);
    expect([...select.classList].some((c) => /^(sm|md|lg|xl):text-/.test(c))).toBe(false);
  });
});

describe('cover components', () => {
  it('GalleryIndex lists every entry newest first as covers', async () => {
    const html = await container.renderToString(GalleryIndex, { props: { entries: GALLERY_ENTRIES } });
    const main = document.createElement('main');
    main.innerHTML = html;
    expect([...main.querySelectorAll('h2 a')].map((a) => a.textContent!.trim())).toEqual([
      'Lumen Kid',
      'Harbour Walk',
      'The Placeholders',
    ]);
    expect(main.querySelectorAll('img[loading="eager"]')).toHaveLength(1);
    const harbour = main.querySelectorAll('li')[1];
    expect(getByRole(harbour, 'img', { name: 'A lighthouse against a grey sky' })).toBeTruthy();
    expect(harbour.textContent).toContain('2 photos');
  });

  it('GalleryCover can be used on its own, with an h3', async () => {
    const html = await container.renderToString(GalleryCover, {
      props: { entry: GALLERY_ENTRIES[0], headingLevel: 3 },
    });
    const ul = document.createElement('ul');
    ul.innerHTML = html;
    expect(ul.querySelector('h3 a')!.getAttribute('href')).toBe('/gallery/2025-09-14-concert-the-placeholders/');
    expect(ul.querySelector('img[srcset]')!.getAttribute('loading')).toBe('lazy');
  });
});

describe('initGalleryFilters on the photo grid', () => {
  it('reveals the controls and counts photos, silently', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    expect(root.querySelector<HTMLElement>('[data-gallery-controls]')!.hidden).toBe(false);
    const groups = queryAllByRole(root, 'group').map((g) => g.getAttribute('aria-labelledby'));
    expect(groups).toEqual(['filter-artist', 'filter-kind', 'filter-year', 'filter-location']);
    expect(count(root)).toBe('Showing 5 photos');
    expect(status(root)).toBe('');
  });

  it('an artist filter shows only the photos they are in, not their whole gig', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    button(root, 'Opening Act').click();
    expect(visibleFiles(root)).toEqual(['DSC00021']);
    expect(window.location.search).toBe('?artist=opening-act');
    expect(status(root)).toBe('Showing 1 photo');
    button(root, 'Lumen Kid').click();
    expect(visibleFiles(root)).toEqual(['DSC00020']);
  });

  it('a support act with no tagged photos gets an honest empty state', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    button(root, 'Unseen Support').click();
    expect(visibleFiles(root)).toEqual([]);
    expect(root.querySelector<HTMLElement>('[data-gallery-empty]')!.hidden).toBe(false);
    expect(root.querySelector('[data-gallery-empty-text]')!.textContent).toBe(
      'No photos of Unseen Support tagged yet.',
    );
    button(root, '2025').click();
    button(root, 'The Placeholders').click();
    expect(visibleFiles(root)).toEqual(['DSC00001']);
    button(root, 'series').click();
    expect(root.querySelector('[data-gallery-empty-text]')!.textContent).toBe('No photos match these filters.');
  });

  it('filters by tag with the select, replacing the history entry', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    const length = window.history.length;
    const select = getByRole(root, 'combobox', { name: 'tag' }) as HTMLSelectElement;
    for (const value of ['landscape', 'live']) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(window.history.length).toBe(length);
    expect(visibleFiles(root)).toEqual(['DSC00020', 'DSC00021', 'DSC00001']);
    expect(window.location.search).toBe('?tag=live');
    button(root, '2026').click();
    expect(window.history.length).toBe(length + 1);
    expect(visibleFiles(root)).toEqual(['DSC00020', 'DSC00021']);
  });

  it('reads the state from the URL, tidies unknown values and restores on popstate', async () => {
    const root = await render({}, '/gallery/?artist=the-placeholders&tag=bogus&utm_source=x');
    cleanup = initGalleryFilters(root);
    expect(window.location.search).toBe('?artist=the-placeholders');
    expect(visibleFiles(root)).toEqual(['DSC00001']);
    expect(status(root)).toBe('');

    window.history.pushState(null, '', '/gallery/?kind=series');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(visibleFiles(root)).toEqual(['DSC00010', 'DSC00011']);
    expect(button(root, 'The Placeholders').getAttribute('aria-pressed')).toBe('false');
    expect(status(root)).toBe('Showing 2 photos');
  });

  it('ignores a value for a group the page shows no control for', async () => {
    const root = await render({}, '/gallery/?year=2026&artist=lumen-kid');
    root.querySelectorAll('[data-filter-key="year"]').forEach((el) => el.remove());
    cleanup = initGalleryFilters(root);
    expect(window.location.search).toBe('?artist=lumen-kid');
  });

  it('keeps the history entry state (the ClientRouter ignores popstate for null state)', async () => {
    const root = await render();
    window.history.replaceState({ index: 3, scrollX: 0, scrollY: 0 }, '', '/gallery/?artist=nobody');
    cleanup = initGalleryFilters(root);
    expect(window.history.state).toEqual({ index: 3, scrollX: 0, scrollY: 0 });
    button(root, 'Lumen Kid').click();
    expect(window.history.state).toEqual({ index: 3, scrollX: 0, scrollY: 0 });
  });

  it('announces only when the result text changes', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    const region = root.querySelector('[data-gallery-status]')!;
    const writes: string[] = [];
    new MutationObserver(() => writes.push(region.textContent ?? '')).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    button(root, 'Lumen Kid').click(); // 1 photo
    button(root, '2026').click(); // still 1 photo
    await Promise.resolve();
    expect(writes).toEqual(['Showing 1 photo']);
  });

  it('Clear shows everything and keeps focus in the controls', async () => {
    const root = await render({}, '/gallery/?artist=lumen-kid&year=2025');
    cleanup = initGalleryFilters(root);
    const emptyClear = root.querySelector<HTMLButtonElement>('[data-gallery-empty] [data-filter-clear]')!;
    emptyClear.click();
    expect(visibleFiles(root)).toEqual(ALL);
    expect(window.location.search).toBe('');
    expect(root.querySelector('[data-gallery-controls]')!.contains(document.activeElement)).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-gallery-controls] [data-filter-clear]')!.hidden).toBe(true);
  });

  it('the phone toggle opens the panel and shows the active count', async () => {
    const root = await render({}, '/gallery/?year=2026');
    cleanup = initGalleryFilters(root);
    const toggle = root.querySelector<HTMLButtonElement>('[data-filter-toggle]')!;
    expect(toggle.textContent).toBe('filter\u00a0(1)');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector<HTMLElement>('[data-filter-panel]')!.dataset.open).toBe('true');
  });

  it('is idempotent, and cleanup removes the listeners', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    initGalleryFilters(root);
    button(root, 'Lumen Kid').click();
    expect(visibleFiles(root)).toEqual(['DSC00020']);
    cleanup();
    cleanup = undefined;
    button(root, 'Lumen Kid').click();
    expect(visibleFiles(root)).toEqual(['DSC00020']);
  });

  it('has no axe violations before and after filtering', async () => {
    const root = await render();
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
    cleanup = initGalleryFilters(root);
    button(root, 'Opening Act').click();
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
  });
});
