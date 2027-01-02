/** Dates in content are calendar days at midnight UTC, so always format them in UTC. */

const LONG = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

/** "30 November 2026" */
export function formatDate(date: Date): string {
  return LONG.format(date);
}

/** "2026-11-30", for `<time datetime>`. */
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
