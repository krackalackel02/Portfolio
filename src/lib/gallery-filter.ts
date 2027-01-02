/**
 * The /gallery filters in the browser (build spec §7 and §10). The page renders every entry, so the
 * full gallery shows without JavaScript; this script reveals the filter controls, hides the entries
 * that don't match, announces the count in a live region and keeps the state in the URL query string
 * (`?artist=elmiene&year=2026`), so a filtered view can be shared and back/forward restore it.
 *
 * The matching and query rules are the build-time ones in filters.ts. Each entry carries what they
 * need as `data-filter-*` attributes (filterAttrs), read back by entryFromDataset.
 */
import type { Series } from './content-schema';
import {
  filterOptions,
  filtersToQuery,
  matchesFilters,
  parseFilters,
  placeOf,
  type FilterOptions,
  type Filters,
  type Kind,
} from './filters';
import { toSlug } from './slugify';

export type FilterKey = keyof Filters;
export const FILTER_KEYS: readonly FilterKey[] = ['kind', 'year', 'location', 'artist', 'tag'];

/** What the filters need to know about one entry, as read back from its data attributes. */
export interface FilterEntry {
  kind: Kind;
  year: number;
  title: string;
  /** Artist slug, gigs only. */
  artist?: string;
  /** placeOf() at build time. */
  location?: string;
  /** Tag slugs. */
  tags: string[];
}

type Entry = Pick<Series, 'kind' | 'year' | 'title' | 'tags'> & {
  artist?: string;
  city?: string;
  venue?: string;
  location?: string;
};

/** The `data-filter-*` attributes for an entry's `<li>`. */
export function filterAttrs(entry: Entry): Record<string, string> {
  return {
    'data-filter-kind': entry.kind,
    'data-filter-year': String(entry.year),
    'data-filter-title': entry.title,
    'data-filter-artist': entry.kind === 'gig' && entry.artist ? toSlug(entry.artist) : '',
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
    artist: data.filterArtist || undefined,
    location: data.filterLocation || undefined,
    tags: (data.filterTags ?? '').split(' ').filter(Boolean),
  };
}

/** The options the controls offer, from the entries on the page (so parseFilters keeps only those). */
export function optionsFromEntries(entries: readonly FilterEntry[]): FilterOptions {
  // An artist or tag slug slugs to itself, and placeOf() returns `location`, so these match the build's.
  return filterOptions(entries);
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

export function activeCount(filters: Filters): number {
  return FILTER_KEYS.filter((key) => filters[key] !== undefined).length;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The live-region text: "Showing 4 gigs", "Showing 1 series", "Showing 2 gigs and 1 series". */
export function statusText(visible: readonly Pick<FilterEntry, 'kind'>[]): string {
  if (visible.length === 0) return 'No gigs or series match these filters';
  const gigs = visible.filter((e) => e.kind === 'gig').length;
  const series = visible.length - gigs;
  const parts = [gigs && plural(gigs, 'gig', 'gigs'), series && plural(series, 'series', 'series')].filter(Boolean);
  return `Showing ${parts.join(' and ')}`;
}

/** `pathname?query#hash` for a set of filters. Other query parameters are dropped. */
export function urlFor(location: Pick<Location, 'pathname' | 'hash'>, filters: Filters): string {
  const query = filtersToQuery(filters);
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
  const options = optionsFromEntries(entries);
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-filter-key]')];
  const selects = [...root.querySelectorAll<HTMLSelectElement>('select[data-filter-key]')];
  const clears = [...root.querySelectorAll<HTMLButtonElement>('[data-filter-clear]')];
  const status = root.querySelector<HTMLElement>('[data-gallery-status]');
  const empty = root.querySelector<HTMLElement>('[data-gallery-empty]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-filter-toggle]');
  const panel = root.querySelector<HTMLElement>('[data-filter-panel]');
  const toggleCount = root.querySelector<HTMLElement>('[data-filter-count]');

  let filters: Filters = {};

  const render = () => {
    for (const button of buttons) {
      const key = button.dataset.filterKey as FilterKey;
      const pressed = filters[key] !== undefined && String(filters[key]) === button.dataset.filterValue;
      button.setAttribute('aria-pressed', String(pressed));
    }
    for (const select of selects) {
      const value = filters[select.dataset.filterKey as FilterKey];
      select.value = value === undefined ? '' : String(value);
    }
    const visible: FilterEntry[] = [];
    items.forEach((item, i) => {
      const match = matchesFilters(entries[i], filters);
      item.hidden = !match;
      if (match) visible.push(entries[i]);
    });
    const active = activeCount(filters);
    if (status) status.textContent = statusText(visible);
    if (empty) empty.hidden = visible.length > 0;
    for (const clear of clears) if (!empty?.contains(clear)) clear.hidden = active === 0;
    if (toggleCount) toggleCount.textContent = active ? `\u00a0(${active})` : '';
  };

  const set = (next: Filters) => {
    filters = next;
    win.history.pushState(null, '', urlFor(win.location, filters));
    render();
  };

  const onClick = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>('button[data-filter-key]');
    if (button && root.contains(button)) {
      set(toggleFilter(filters, button.dataset.filterKey as FilterKey, button.dataset.filterValue ?? ''));
      return;
    }
    const clear = target?.closest<HTMLButtonElement>('[data-filter-clear]');
    if (clear && root.contains(clear)) {
      set({});
      // The Clear button just hid itself: keep focus in the controls.
      (buttons[0] ?? selects[0] ?? toggle)?.focus();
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
    if (select && selects.includes(select)) {
      const key = select.dataset.filterKey as FilterKey;
      const next = { ...filters };
      delete next[key];
      set(select.value ? toggleFilter(next, key, select.value) : next);
    }
  };

  const fromUrl = () => {
    filters = parseFilters(new URLSearchParams(win.location.search), options);
    render();
  };

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  win.addEventListener('popstate', fromUrl);
  fromUrl();
  controls.hidden = false;

  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    win.removeEventListener('popstate', fromUrl);
    delete root.dataset[READY];
  };
}
