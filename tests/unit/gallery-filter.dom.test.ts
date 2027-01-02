import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { getByRole, queryAllByRole } from '@testing-library/dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import GalleryCover from '../../src/components/GalleryCover.astro';
import GalleryIndex from '../../src/components/GalleryIndex.astro';
import { initGalleryFilters } from '../../src/lib/gallery-filter';
import { GALLERY_ENTRIES } from './gallery-fixtures';

let container: AstroContainer;
let cleanup: (() => void) | undefined;

beforeAll(async () => {
  container = await AstroContainer.create();
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  window.history.replaceState(null, '', '/gallery');
});

const artists = [{ name: 'Lumen Kid' }];
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

async function render(props: Record<string, unknown> = {}, url = '/gallery') {
  window.history.replaceState(null, '', url);
  const html = await container.renderToString(GalleryIndex, {
    props: { entries: GALLERY_ENTRIES, artists, ...props },
  });
  const main = document.createElement('main');
  main.innerHTML = `<h1>Gallery</h1>${html}`;
  document.body.replaceChildren(main);
  return main.querySelector<HTMLElement>('[data-gallery]')!;
}

const visibleTitles = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-gallery-entry]')]
    .filter((li) => !li.hidden)
    .map((li) => li.querySelector('a')!.textContent!.trim());

const status = (root: HTMLElement) => root.querySelector('[data-gallery-status]')!.textContent;
const count = (root: HTMLElement) => root.querySelector('[data-gallery-count]')!.textContent;
const button = (root: HTMLElement, name: string | RegExp) => getByRole(root, 'button', { name });

describe('GalleryIndex without JavaScript', () => {
  it('lists every entry newest first, with the controls hidden', async () => {
    const root = await render();
    expect(visibleTitles(root)).toEqual(['Lumen Kid', 'Harbour Walk', 'The Placeholders']);
    expect(root.querySelector<HTMLElement>('[data-gallery-controls]')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-gallery-empty]')!.hidden).toBe(true);
  });

  it('makes only the first cover eager and high priority, with width and height on every photo', async () => {
    const root = await render();
    const photos = [...root.querySelectorAll('img[srcset]')];
    expect(photos).toHaveLength(3);
    expect(photos.filter((img) => img.getAttribute('loading') === 'eager')).toHaveLength(1);
    expect(photos[0].getAttribute('fetchpriority')).toBe('high');
    for (const img of photos) {
      expect(img.getAttribute('width')).toMatch(/^\d+$/);
      expect(img.getAttribute('height')).toMatch(/^\d+$/);
    }
    for (const img of photos.slice(1)) expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('shows the cover, title link, date, place and count', async () => {
    const root = await render();
    const harbour = root.querySelectorAll('[data-gallery-entry]')[1] as HTMLElement;
    expect(getByRole(harbour, 'link', { name: 'Harbour Walk' }).getAttribute('href')).toBe(
      '/gallery/2026-05-02-harbour-walk/',
    );
    expect(getByRole(harbour, 'img', { name: 'A lighthouse against a grey sky' })).toBeTruthy();
    expect(harbour.querySelector('time')!.getAttribute('datetime')).toBe('2026');
    expect(harbour.textContent).toContain('Exampleport');
    expect(harbour.textContent).toContain('2 photos');
    const lumen = root.querySelector('[data-gallery-entry]') as HTMLElement;
    expect(lumen.querySelector('time')!.getAttribute('datetime')).toBe('2026-11-30');
    expect(lumen.textContent).toContain('30 November 2026');
    expect(lumen.textContent).toContain('The Example Hall, Sampleton');
  });

  it('renders no controls with the filters off', async () => {
    const root = await render({ filters: false });
    expect(root.querySelector('[data-gallery-controls]')).toBeNull();
    expect(root.querySelectorAll('[data-gallery-entry]')).toHaveLength(3);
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

describe('initGalleryFilters', () => {
  it('reveals the controls, offers only groups with two or more values, and counts', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    expect(root.querySelector<HTMLElement>('[data-gallery-controls]')!.hidden).toBe(false);
    const groups = queryAllByRole(root, 'group').map((g) => g.getAttribute('aria-labelledby'));
    expect(groups).toEqual(['filter-artist', 'filter-kind', 'filter-year', 'filter-location']);
    expect(count(root)).toBe('Showing 2 gigs and 1 series');
    // The live region stays empty on load, so nothing is announced until the visitor filters.
    expect(status(root)).toBe('');
    expect(root.querySelector('[data-gallery-status]')!.getAttribute('role')).toBe('status');
    for (const b of root.querySelectorAll('button[data-filter-key]'))
      expect(b.getAttribute('aria-pressed')).toBe('false');
  });

  it('filters in place, presses the button, updates the URL and announces the count', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    button(root, 'Lumen Kid').click();
    expect(button(root, 'Lumen Kid').getAttribute('aria-pressed')).toBe('true');
    expect(visibleTitles(root)).toEqual(['Lumen Kid']);
    expect(window.location.search).toBe('?artist=lumen-kid');
    expect(status(root)).toBe('Showing 1 gig');

    button(root, '2025').click();
    expect(visibleTitles(root)).toEqual([]);
    expect(window.location.search).toBe('?year=2025&artist=lumen-kid');
    expect(root.querySelector<HTMLElement>('[data-gallery-empty]')!.hidden).toBe(false);
    expect(status(root)).toBe('No gigs or series match these filters');
  });

  it('pressing an active button turns it off', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    button(root, 'series').click();
    expect(visibleTitles(root)).toEqual(['Harbour Walk']);
    button(root, 'series').click();
    expect(visibleTitles(root)).toHaveLength(3);
    expect(window.location.search).toBe('');
  });

  it('filters by tag with the select', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    const select = getByRole(root, 'combobox', { name: 'tag' }) as HTMLSelectElement;
    select.value = 'live';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(visibleTitles(root)).toEqual(['Lumen Kid', 'The Placeholders']);
    expect(window.location.search).toBe('?tag=live');
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(visibleTitles(root)).toHaveLength(3);
  });

  it('reads the state from the URL and restores it on popstate', async () => {
    const root = await render({}, '/gallery?artist=the-placeholders&tag=bogus');
    cleanup = initGalleryFilters(root);
    expect(visibleTitles(root)).toEqual(['The Placeholders']);
    expect(button(root, 'The Placeholders').getAttribute('aria-pressed')).toBe('true');

    window.history.pushState(null, '', '/gallery?kind=series');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(visibleTitles(root)).toEqual(['Harbour Walk']);
    expect(button(root, 'The Placeholders').getAttribute('aria-pressed')).toBe('false');
  });

  it('tidies a URL with values it dropped, without adding a history entry', async () => {
    const root = await render({}, '/gallery?artist=nobody&utm_source=x');
    const length = window.history.length;
    cleanup = initGalleryFilters(root);
    expect(window.location.search).toBe('');
    expect(window.history.length).toBe(length);
    expect(visibleTitles(root)).toHaveLength(3);
  });

  it('ignores a filter the page shows no control for', async () => {
    // The fixture has two years, so the year group exists; remove it as if there were only one.
    const root = await render({}, '/gallery?year=2026&artist=lumen-kid');
    root.querySelectorAll('[data-filter-key="year"]').forEach((el) => el.remove());
    cleanup = initGalleryFilters(root);
    expect(window.location.search).toBe('?artist=lumen-kid');
    expect(visibleTitles(root)).toEqual(['Lumen Kid']);
  });

  it('the select replaces the history entry, and buttons push one', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    const length = window.history.length;
    const select = getByRole(root, 'combobox', { name: 'tag' }) as HTMLSelectElement;
    for (const value of ['live', 'landscape', 'blue-light']) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(window.history.length).toBe(length);
    expect(window.location.search).toBe('?tag=blue-light');
    button(root, 'Lumen Kid').click();
    expect(window.history.length).toBe(length + 1);
    button(root, 'Lumen Kid').click();
    button(root, 'Lumen Kid').click();
    expect(window.history.length).toBe(length + 3);
  });

  it('keeps the history entry state (the ClientRouter ignores popstate for null state)', async () => {
    const root = await render();
    window.history.replaceState({ index: 3, scrollX: 0, scrollY: 0 }, '', '/gallery?artist=nobody');
    cleanup = initGalleryFilters(root);
    expect(window.location.search).toBe('');
    expect(window.history.state).toEqual({ index: 3, scrollX: 0, scrollY: 0 });
    button(root, 'Lumen Kid').click();
    expect(window.history.state).toEqual({ index: 3, scrollX: 0, scrollY: 0 });
    const select = getByRole(root, 'combobox', { name: 'tag' }) as HTMLSelectElement;
    select.value = 'live';
    select.dispatchEvent(new Event('change', { bubbles: true }));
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
    button(root, 'Lumen Kid').click(); // 1 gig
    button(root, '2026').click(); // still 1 gig: no new announcement
    await Promise.resolve();
    expect(writes).toEqual(['Showing 1 gig']);
  });

  it('Clear shows everything and keeps focus in the controls', async () => {
    const root = await render({}, '/gallery?artist=lumen-kid&year=2025');
    cleanup = initGalleryFilters(root);
    const emptyClear = root.querySelector<HTMLButtonElement>('[data-gallery-empty] [data-filter-clear]')!;
    emptyClear.focus();
    emptyClear.click();
    expect(visibleTitles(root)).toHaveLength(3);
    expect(window.location.search).toBe('');
    // jsdom has no layout, so which control is "visible" is checked in e2e; here it's just in the controls.
    expect(root.querySelector('[data-gallery-controls]')!.contains(document.activeElement)).toBe(true);
    const topClear = root.querySelector<HTMLButtonElement>('[data-gallery-controls] [data-filter-clear]')!;
    expect(topClear.hidden).toBe(true);
  });

  it('the phone toggle opens the panel and shows the active count', async () => {
    const root = await render({}, '/gallery?year=2026');
    cleanup = initGalleryFilters(root);
    const toggle = root.querySelector<HTMLButtonElement>('[data-filter-toggle]')!;
    expect(toggle.textContent).toBe('filter\u00a0(1)');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector<HTMLElement>('[data-filter-panel]')!.dataset.open).toBe('true');
  });

  it('is idempotent, and cleanup removes the listeners', async () => {
    const root = await render();
    cleanup = initGalleryFilters(root);
    expect(initGalleryFilters(root)).toBeTypeOf('function');
    button(root, 'Lumen Kid').click();
    expect(visibleTitles(root)).toEqual(['Lumen Kid']);
    cleanup();
    cleanup = undefined;
    button(root, 'Lumen Kid').click();
    expect(visibleTitles(root)).toEqual(['Lumen Kid']);
  });

  it('has no axe violations before and after filtering', async () => {
    const root = await render();
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
    cleanup = initGalleryFilters(root);
    button(root, 'Lumen Kid').click();
    expect(await axe(document.body, axeOptions)).toHaveNoViolations();
  });
});
