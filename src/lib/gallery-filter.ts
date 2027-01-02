/**
 * The /gallery filters in the browser (build spec §7 and §10). The page renders every photo, so the
 * whole gallery shows without JavaScript; this script reveals the filter controls, hides the photos
 * that don't match, announces the count in a live region and keeps the state in the URL query string
 * (`?artist=elmiene&year=2026`), so a filtered view can be shared and back/forward restore it.
 *
 * Filters work per item: each `<li>` carries `data-filter-*` attributes (filterAttrs), read back by
 * entryFromDataset. An item can have several artists (a photo's `artists`, or a gig's whole bill), and
 * the artist filter keeps the items that include that artist. The values a URL may set are the ones
 * the page has controls for (optionsFromControls), parsed with the build-time rules in filters.ts.
 */
import type { Series } from './content-schema';
import { filtersToQuery, parseFilters, placeOf, type FilterOptions, type Filters, type Kind } from './filters';
import { billOf } from './gallery';
import { PHOTO_PARAM } from './photo-url';
import { toSlug } from './slugify';

export type FilterKey = keyof Filters;
export const FILTER_KEYS: readonly FilterKey[] = ['kind', 'year', 'location', 'artist', 'tag'];

/** What the filters need to know about one entry, as read back from its data attributes. */
export interface FilterEntry {
  kind: Kind;
  year: number;
  title: string;
  /** Artist slugs: who is in the photo, or everyone on a gig's bill. */
  artists: string[];
  /** placeOf() at build time. */
  location?: string;
  /** Tag slugs. */
  tags: string[];
}

type Entry = Pick<Series, 'kind' | 'year' | 'title' | 'tags'> & {
  artist?: string;
  support?: readonly string[];
  city?: string;
  venue?: string;
  location?: string;
};

/**
 * The `data-filter-*` attributes for an item's `<li>`: a photo (pass its photoArtists) or a whole
 * entry (its bill, by default).
 */
export function filterAttrs(entry: Entry, artists: readonly string[] = billOf(entry)): Record<string, string> {
  return {
    'data-filter-kind': entry.kind,
    'data-filter-year': String(entry.year),
    'data-filter-title': entry.title,
    'data-filter-artists': [...new Set(artists.map(toSlug))].join(' '),
    'data-filter-location': placeOf(entry) ?? '',
    'data-filter-tags': entry.tags.map(toSlug).join(' '),
  };
}

/** Reads filterAttrs back from an element's dataset. */
export function entryFromDataset(data: DOMStringMap): FilterEntry {
  return {
    kind: data.filterKind === 'series' ? 'series' : 'gig',
    year: Number(data.filterYear),
    title: data.filterTitle ?? '',
    artists: (data.filterArtists ?? '').split(' ').filter(Boolean),
    location: data.filterLocation || undefined,
    tags: (data.filterTags ?? '').split(' ').filter(Boolean),
  };
}

/** True when an item passes every filter that is set. */
export function matchesEntry(entry: FilterEntry, filters: Filters): boolean {
  if (filters.kind && entry.kind !== filters.kind) return false;
  if (filters.year !== undefined && entry.year !== filters.year) return false;
  if (filters.location && entry.location !== filters.location) return false;
  if (filters.artist && !entry.artists.includes(filters.artist)) return false;
  if (filters.tag && !entry.tags.includes(filters.tag)) return false;
  return true;
}

/**
 * The values each filter may take, read from the page's controls (`data-filter-key` buttons and
 * selects), so a URL can only set what the visitor can see and undo.
 */
export function optionsFromControls(controls: readonly HTMLElement[]): FilterOptions {
  const values = (key: FilterKey) =>
    controls
      .filter((el) => el.dataset.filterKey === key)
      .flatMap((el) =>
        el instanceof HTMLSelectElement
          ? [...el.options].map((o) => ({ value: o.value, label: o.textContent?.trim() ?? '' }))
          : [{ value: el.dataset.filterValue ?? '', label: el.textContent?.trim() ?? '' }],
      )
      .filter((v) => v.value !== '');
  const named = (key: FilterKey) => values(key).map((v) => ({ slug: v.value, name: v.label }));
  return {
    kinds: values('kind')
      .map((v) => v.value)
      .filter((v): v is Kind => v === 'gig' || v === 'series'),
    years: values('year').map((v) => Number(v.value)),
    locations: values('location').map((v) => v.value),
    artists: named('artist'),
    tags: named('tag'),
  };
}

/** Sets `key` to `value`, or clears it when it's already `value` (pressing an active button). */
export function toggleFilter(filters: Filters, key: FilterKey, value: string): Filters {
  const next: Filters = { ...filters };
  const current = filters[key] === undefined ? undefined : String(filters[key]);
  if (value === '' || current === value) {
    delete next[key];
  } else if (key === 'year') {
    next.year = Number(value);
  } else if (key === 'kind') {
    next.kind = value === 'series' ? 'series' : 'gig';
  } else {
    next[key] = value;
  }
  return next;
}

export function isFilterKey(key: string | undefined): key is FilterKey {
  return FILTER_KEYS.includes(key as FilterKey);
}

export function activeCount(filters: Filters): number {
  return FILTER_KEYS.filter((key) => filters[key] !== undefined).length;
}

/** The count text: "Showing 1 photo", "Showing 44 photos", or why there are none. */
export function statusText(visible: number, untaggedArtist?: string): string {
  if (visible > 0) return `Showing ${visible} ${visible === 1 ? 'photo' : 'photos'}`;
  return untaggedArtist ? `No photos of ${untaggedArtist} tagged yet` : 'No photos match these filters';
}

/**
 * The artist name to explain an empty result with: the filtered artist, when no item on the page has
 * them at all (a support act whose photos aren't tagged yet). Undefined otherwise.
 */
export function untaggedArtist(
  entries: readonly FilterEntry[],
  filters: Filters,
  options: Pick<FilterOptions, 'artists'>,
): string | undefined {
  const slug = filters.artist;
  if (!slug || entries.some((e) => e.artists.includes(slug))) return undefined;
  return options.artists.find((a) => a.slug === slug)?.name ?? slug;
}

/**
 * `pathname?query#hash` for a set of filters. Other query parameters are dropped, except the photo
 * view's `?photo=`, so a shared link to a photo in a filtered grid keeps both.
 */
export function urlFor(location: Pick<Location, 'pathname' | 'search' | 'hash'>, filters: Filters): string {
  const params = new URLSearchParams(filtersToQuery(filters));
  const photo = new URLSearchParams(location.search).get(PHOTO_PARAM);
  if (photo) params.set(PHOTO_PARAM, photo);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
}

const READY = 'filtersReady';

/**
 * Wires the filters inside `root` (the `[data-gallery]` element). Returns a cleanup that removes the
 * listeners. Safe to call twice: a second call on the same root does nothing until cleaned up.
 */
export function initGalleryFilters(root: HTMLElement, win: Window = window): () => void {
  if (root.dataset[READY]) return () => {};
  const controls = root.querySelector<HTMLElement>('[data-gallery-controls]');
  const items = [...root.querySelectorAll<HTMLElement>('[data-gallery-entry]')];
  if (!controls || items.length === 0) return () => {};
  root.dataset[READY] = 'true';

  const entries = items.map((el) => entryFromDataset(el.dataset));
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-filter-key]')];
  const selects = [...root.querySelectorAll<HTMLSelectElement>('select[data-filter-key]')];
  const options = optionsFromControls([...buttons, ...selects]);
  const clears = [...root.querySelectorAll<HTMLButtonElement>('[data-filter-clear]')];
  const status = root.querySelector<HTMLElement>('[data-gallery-status]');
  const count = root.querySelector<HTMLElement>('[data-gallery-count]');
  const empty = root.querySelector<HTMLElement>('[data-gallery-empty]');
  const emptyText = root.querySelector<HTMLElement>('[data-gallery-empty-text]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-filter-toggle]');
  const panel = root.querySelector<HTMLElement>('[data-filter-panel]');
  const toggleCount = root.querySelector<HTMLElement>('[data-filter-count]');

  const keyOf = (el: HTMLElement): FilterKey | undefined =>
    isFilterKey(el.dataset.filterKey) ? el.dataset.filterKey : undefined;
  const shown = (el: HTMLElement | null | undefined): el is HTMLElement =>
    !!el && (typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.getClientRects().length > 0);
  const currentUrl = () => `${win.location.pathname}${win.location.search}${win.location.hash}`;

  let filters: Filters = {};

  /** Updates the page for `filters`. `announce` is false for the first render, so loading the page is silent. */
  const render = (announce: boolean) => {
    for (const button of buttons) {
      const key = keyOf(button);
      const pressed =
        key !== undefined && filters[key] !== undefined && String(filters[key]) === button.dataset.filterValue;
      button.setAttribute('aria-pressed', String(pressed));
    }
    for (const select of selects) {
      const key = keyOf(select);
      const value = key && filters[key];
      select.value = value === undefined ? '' : String(value);
    }
    let visible = 0;
    items.forEach((item, i) => {
      const match = matchesEntry(entries[i], filters);
      item.hidden = !match;
      if (match) visible++;
    });
    const active = activeCount(filters);
    const untagged = visible === 0 ? untaggedArtist(entries, filters, options) : undefined;
    const text = statusText(visible, untagged);
    if (emptyText) emptyText.textContent = visible === 0 ? `${text}.` : '';
    if (count) count.textContent = text;
    // The live region only changes when the result does, so a screen reader hears it once.
    if (announce && status && status.textContent !== text) status.textContent = text;
    if (empty) empty.hidden = visible > 0;
    for (const clear of clears) if (!empty?.contains(clear)) clear.hidden = active === 0;
    if (toggleCount) toggleCount.textContent = active ? `\u00a0(${active})` : '';
  };

  /**
   * Applies new filters and records them in the URL: a new history entry for a button press, but
   * replaced for the select, whose arrow keys fire `change` on every step in some browsers.
   */
  const set = (next: Filters, mode: 'push' | 'replace' = 'push') => {
    filters = next;
    const url = urlFor(win.location, filters);
    // Keep the entry's state: Astro's ClientRouter (#14) stores its own there and ignores
    // popstate for entries whose state is null.
    if (url !== currentUrl()) win.history[mode === 'push' ? 'pushState' : 'replaceState'](win.history.state, '', url);
    render(true);
  };

  const onClick = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>('button[data-filter-key]');
    const key = button && keyOf(button);
    if (button && key && root.contains(button)) {
      set(toggleFilter(filters, key, button.dataset.filterValue ?? ''));
      return;
    }
    const clear = target?.closest<HTMLButtonElement>('[data-filter-clear]');
    if (clear && root.contains(clear)) {
      set({});
      // The Clear button just hid itself: keep focus on the first control the visitor can see
      // (on phones the panel may be folded away, leaving only the toggle).
      const controlsInOrder = [...buttons, ...selects, toggle];
      (controlsInOrder.find(shown) ?? controlsInOrder.find(Boolean))?.focus();
      return;
    }
    if (toggle && target?.closest('[data-filter-toggle]') === toggle) {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      if (panel) panel.dataset.open = String(open);
    }
  };

  const onChange = (event: Event) => {
    const select = event.target instanceof HTMLSelectElement ? event.target : null;
    const key = select && keyOf(select);
    if (select && key && selects.includes(select)) {
      const next = { ...filters };
      delete next[key];
      set(select.value ? toggleFilter(next, key, select.value) : next, 'replace');
    }
  };

  /** Reads the filters from the URL, and tidies the URL if it had values the page can't show. */
  const fromUrl = (announce: boolean) => {
    filters = parseFilters(new URLSearchParams(win.location.search), options);
    const url = urlFor(win.location, filters);
    if (url !== currentUrl()) win.history.replaceState(win.history.state, '', url);
    render(announce);
  };
  const onPopState = () => fromUrl(true);

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  win.addEventListener('popstate', onPopState);
  fromUrl(false);
  controls.hidden = false;

  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    win.removeEventListener('popstate', onPopState);
    delete root.dataset[READY];
  };
}
