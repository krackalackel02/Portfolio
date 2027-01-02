/** Ordering for the gallery and events pages: newest first. */
import type { Event, Series } from './content-schema';

type Dated = Pick<Series, 'year' | 'title'> & { date?: Date };

/** Series and gigs, newest first: by date when set, else by year (a dateless entry counts as 1 January). */
export function compareSeries(a: Dated, b: Dated): number {
  const time = (s: Dated) => s.date?.getTime() ?? Date.UTC(s.year, 0, 1);
  return time(b) - time(a) || a.title.localeCompare(b.title);
}

export function sortSeries<T extends Dated>(items: readonly T[]): T[] {
  return [...items].sort(compareSeries);
}

/** Events, newest first. Events with no date go last, in title order. */
export function sortEvents<T extends Pick<Event, 'title' | 'date'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.date && b.date) return b.date.getTime() - a.date.getTime() || a.title.localeCompare(b.title);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.title.localeCompare(b.title);
  });
}
