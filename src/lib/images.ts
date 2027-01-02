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

/**
 * Named layouts for the `sizes` attribute, so no page hand-writes one. Each says how wide the photo is
 * drawn at each breakpoint. Page margins are `clamp(1rem, 4vw, 3rem)` a side, so content is about 94vw
 * wide on phones. Breakpoints match Tailwind's md (768px) and lg (1024px).
 */
export const SIZES_LAYOUTS = {
  /** Edge to edge at the photo's own aspect ratio. */
  'full-bleed': '100vw',
  /**
   * The home hero. Tied to the hero box in src/pages/index.astro: edge to edge, and cropped to cover a box
   * 66% of a portrait viewport tall, so the 3:2 photo is drawn about 99vh wide (66 × 1.5). From lg up in
   * portrait (e.g. iPad Pro, 1024×1366) the box is the viewport less the header (about 7.4rem), so the
   * photo is about 150vh − 11rem wide. Landscape screens are wider than the 3:2 crop: full width.
   */
  hero: '(orientation: portrait) and (min-width: 1024px) calc(150vh - 11rem), (orientation: portrait) 99vh, 100vw',
  /** The full content column, inside the page margins. */
  content: '94vw',
  /** The About portrait: 7 of 12 columns from xl, 6 of 12 from lg, the content column below. */
  split: '(min-width: 1280px) 56vw, (min-width: 1024px) 47vw, 94vw',
  /** Two columns from md up. */
  'grid-2': '(min-width: 768px) 46vw, 94vw',
  /** Three columns from lg up, two from md. */
  'grid-3': '(min-width: 1024px) 30vw, (min-width: 768px) 46vw, 94vw',
} as const;

export type SizesLayout = keyof typeof SIZES_LAYOUTS;

/** The `sizes` attribute for a named layout. Throws on an unknown name. */
export function sizesAttr(layout: SizesLayout): string {
  const value = (SIZES_LAYOUTS as Record<string, string>)[layout];
  if (!value) throw new Error(`Unknown image layout "${layout}"; use one of ${Object.keys(SIZES_LAYOUTS).join(', ')}`);
  return value;
}

/** The gallery's origin, for `<link rel="preconnect">` on pages that show photos. */
export function galleryOrigin(): string {
  return new URL(GALLERY_BASE).origin;
}
