/**
 * Where photo URLs point. Production always uses gallery.paulkallarackel.com (build spec §6).
 * For local previews, `PUBLIC_GALLERY_BASE` can point at a local copy of the photos instead
 * (`npm run gallery:serve`, see README "See real photos locally"). Pure, so it's unit-tested.
 */
export const DEFAULT_GALLERY_BASE = 'https://gallery.paulkallarackel.com';

/**
 * The gallery base URL, without a trailing slash.
 * Throws when the override is set on a Vercel production build, or isn't a plain http(s) URL.
 */
export function resolveGalleryBase(override: string | undefined, vercelEnv: string | undefined): string {
  const value = override?.trim();
  if (!value) return DEFAULT_GALLERY_BASE;
  if (vercelEnv === 'production') {
    throw new Error('PUBLIC_GALLERY_BASE is for local previews only and must not be set on a production build');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`PUBLIC_GALLERY_BASE is not a valid URL: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`PUBLIC_GALLERY_BASE must be an http or https URL: ${value}`);
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new Error(`PUBLIC_GALLERY_BASE must not have a query, hash or credentials: ${value}`);
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}
