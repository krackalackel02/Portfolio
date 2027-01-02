/**
 * SEO helpers for the `<head>` (build spec §7: unique title, meta description, canonical URL and Open
 * Graph image on every page). BaseLayout renders the tags; these build the values.
 */
import { webpUrl } from './images';
import type { SiteImage } from './content-schema';

/** Search results cut descriptions at about 155 characters, so every page's description fits in that. */
export const MAX_DESCRIPTION = 155;

/** The preferred Open Graph image width: big enough for large link previews, small enough to fetch fast. */
export const OG_WIDTH = 1600;

export interface OgImage {
  url: string;
  width: number;
  height: number;
  alt: string;
}

/**
 * The page's canonical URL on `site`, with no query or hash. It matches the sitemap: pages build as
 * `<route>/index.html` (Astro's directory format), so every path except a file (e.g. `/robots.txt`)
 * ends in a slash, and `/about` and `/about/` share `/about/`. Repeated slashes collapse to one, so a
 * path like `//example.com` stays on `site` instead of being read as another host.
 */
export function canonicalUrl(pathname: string, site: URL | string): string {
  let path = `/${pathname}`.replace(/\/{2,}/g, '/');
  if (!/\.[a-z0-9]+$/i.test(path) && !path.endsWith('/')) path += '/';
  const url = new URL(path, site);
  if (url.origin !== new URL(site).origin) throw new Error(`Canonical path left the site: ${pathname}`);
  return url.href;
}

/**
 * The description, trimmed. Throws if it's empty or longer than MAX_DESCRIPTION, so a page with a
 * description that search engines would cut off fails the build rather than shipping.
 */
export function checkDescription(description: string): string {
  const text = description.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error('A page description must not be empty');
  const length = Array.from(text).length; // code points, matching trimDescription
  if (length > MAX_DESCRIPTION) {
    throw new Error(`A page description is ${length} characters; keep it to ${MAX_DESCRIPTION}: "${text}"`);
  }
  return text;
}

/**
 * The Open Graph image for a photo: its 1600px WebP, or the nearest listed width below that (the
 * smallest listed width if every one is bigger). Height keeps the photo's aspect ratio.
 */
export function ogImage(image: Pick<SiteImage, 'slug' | 'file' | 'width' | 'height' | 'sizes' | 'alt'>): OgImage {
  const sorted = [...image.sizes].sort((a, b) => a - b);
  const width = [...sorted].reverse().find((size) => size <= OG_WIDTH) ?? sorted[0];
  return {
    url: webpUrl(image.slug, image.file, width),
    width,
    height: Math.round((width * image.height) / image.width),
    alt: image.alt,
  };
}

/**
 * A description cut to fit MAX_DESCRIPTION (or `max`) for the meta tag, e.g. a series description
 * written for the page. Whitespace collapses; a longer text is cut at the last word that fits and
 * ends in "…", with any trailing punctuation before it dropped. A text that fits is returned as is.
 */
export function trimDescription(description: string, max = MAX_DESCRIPTION): string {
  const text = description.trim().replace(/\s+/g, ' ');
  // Count code points, not UTF-16 units, so an emoji is never split in half.
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  // Leave one character for the ellipsis. If the first character that doesn't fit is a space, the cut
  // already ends on a whole word; otherwise step back to the last space.
  const cut = chars.slice(0, max - 1).join('');
  const boundary = chars[max - 1] === ' ' ? cut.length : cut.lastIndexOf(' ');
  const words = (boundary > 0 ? cut.slice(0, boundary) : cut).replace(/[\s.,;:!?·–—-]+$/u, '');
  return `${words}…`;
}
