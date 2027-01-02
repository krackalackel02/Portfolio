/**
 * Image URLs on gallery.paulkallarackel.com (build spec §6). R2 holds, per photo, what
 * portfolio-image-sync uploads: <file>-<size>.webp for each listed size, <file>-placeholder.webp
 * and <file>.jpg. Only sizes listed in the YAML are used, so the site never asks for a missing file.
 * Local previews can point elsewhere with PUBLIC_GALLERY_BASE (see gallery-base.ts).
 */
import type { Image } from './content-schema';
import { resolveGalleryBase } from './gallery-base';

export const GALLERY_BASE = resolveGalleryBase(import.meta.env.PUBLIC_GALLERY_BASE, import.meta.env.VERCEL_ENV);

type Photo = Pick<Image, 'file' | 'sizes'>;

const base = (slug: string, file: string) => `${GALLERY_BASE}/${encodeURIComponent(slug)}/${encodeURIComponent(file)}`;

/** `https://gallery.paulkallarackel.com/<slug>/<file>-<size>.webp` */
export function webpUrl(slug: string, file: string, size: number): string {
  return `${base(slug, file)}-${size}.webp`;
}

/** Listed sizes, smallest first. The schema already rejects repeats. */
export function sortedSizes(sizes: readonly number[]): number[] {
  return [...sizes].sort((a, b) => a - b);
}

/** `srcset` value: one `<url> <size>w` per listed size, smallest first. */
export function srcset(slug: string, image: Photo): string {
  return sortedSizes(image.sizes)
    .map((size) => `${webpUrl(slug, image.file, size)} ${size}w`)
    .join(', ');
}

/** The largest listed WebP: the `src` fallback and the no-JavaScript full-size link. */
export function largestUrl(slug: string, image: Photo): string {
  return webpUrl(slug, image.file, Math.max(...image.sizes));
}

/** `https://gallery.paulkallarackel.com/<slug>/<file>-placeholder.webp` (~24px wide, shown blurred). */
export function placeholderUrl(slug: string, file: string): string {
  return `${base(slug, file)}-placeholder.webp`;
}

/** `https://gallery.paulkallarackel.com/<slug>/<file>.jpg`, or undefined when `download: false`. */
export function downloadUrl(slug: string, image: Pick<Image, 'file' | 'download'>): string | undefined {
  return image.download ? `${base(slug, image.file)}.jpg` : undefined;
}
