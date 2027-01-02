import type { FlagName } from '../../config/features';

/**
 * Site navigation (spec §7). The spec's four items, in its order. The header shows the two the owner's
 * brief asks for (About and Gallery); Events and Contact sit in the footer nav. See DECISIONS.md.
 */

export interface NavItem {
  href: string;
  label: string;
  /** True for the items shown in the header nav; the rest go in the footer nav. */
  header: boolean;
  /** The feature flag the page depends on. When it's off the page isn't built, so the link is dropped. */
  flag?: FlagName;
}

export const SITE_NAV: readonly NavItem[] = [
  { href: '/about', label: 'About', header: true },
  { href: '/events', label: 'Events', header: false, flag: 'events' },
  { href: '/gallery', label: 'Gallery', header: true },
  { href: '/contact', label: 'Contact', header: false },
];

/** The items whose flag (if any) is on. */
export function enabledNav(items: readonly NavItem[], isOn: (flag: FlagName) => boolean): NavItem[] {
  return items.filter((item) => !item.flag || isOn(item.flag));
}

export const INSTAGRAM_URL = 'https://www.instagram.com/kalla.snaps/';

/** Strips a trailing slash (except on the root) so `/about/` and `/about` compare equal. */
export function normalisePath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

/**
 * The aria-current value for a nav link: `page` on its own page, `true` on a page inside its section
 * (a series page under /gallery), otherwise undefined so the attribute is left off.
 */
export function ariaCurrent(href: string, pathname: string): 'page' | 'true' | undefined {
  const path = normalisePath(pathname);
  const target = normalisePath(href);
  if (path === target) return 'page';
  if (target !== '/' && path.startsWith(`${target}/`)) return 'true';
  return undefined;
}
