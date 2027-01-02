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
 * The site's three breakpoints, shared by the layout (Tailwind's md and lg) and every `sizes` value:
 * mobile below 768px, tablet 768–1023px, laptop 1024px and up. Between them photos scale with CSS
 * only; crossing one is where the browser may pick a different file.
 */
export const BREAKPOINTS = { tablet: 768, laptop: 1024 } as const;
export type Breakpoint = 'mobile' | 'tablet' | 'laptop';

/**
 * How wide a photo is drawn at each breakpoint. A value is a CSS length, or `{ portrait, landscape }`
 * when a cropped photo (the hero) is drawn wider in portrait than the screen.
 */
type Width = string | { portrait: string; landscape: string };
type LayoutWidths = Record<Breakpoint, Width>;

/**
 * Named layouts, so no page hand-writes `sizes`. Page margins are `clamp(1rem, 4vw, 3rem)` a side, so
 * the content column is about 94vw wide.
 */
export const LAYOUT_WIDTHS = {
  /** Edge to edge at the photo's own aspect ratio. */
  'full-bleed': { mobile: '100vw', tablet: '100vw', laptop: '100vw' },
  /**
   * The home hero, tied to its box in src/pages/index.astro. The 3:2 photo covers the box, so in
   * portrait it's drawn wider than the screen: the box is 66% of the viewport tall below laptop
   * (66 × 1.5 = 99vh wide) and the viewport less the header (about 7.4rem) from laptop up (about
   * 150vh − 11rem wide). Landscape screens are wider than the crop, so it's full width.
   */
  hero: {
    mobile: { portrait: '99vh', landscape: '100vw' },
    tablet: { portrait: '99vh', landscape: '100vw' },
    laptop: { portrait: 'calc(150vh - 11rem)', landscape: '100vw' },
  },
  /** The full content column, inside the page margins. */
  content: { mobile: '94vw', tablet: '94vw', laptop: '94vw' },
  /** The About portrait: half the content column from laptop up, the full column below. */
  split: { mobile: '94vw', tablet: '94vw', laptop: '47vw' },
  /** Two columns from tablet up. */
  'grid-2': { mobile: '94vw', tablet: '46vw', laptop: '46vw' },
  /** Three columns on laptops, two on tablets, one on phones. */
  'grid-3': { mobile: '94vw', tablet: '46vw', laptop: '30vw' },
  /** The /gallery photo grid: four columns on laptops, three on tablets, two on phones. */
  'grid-4': { mobile: '47vw', tablet: '31vw', laptop: '23vw' },
} as const satisfies Record<string, LayoutWidths>;

export type SizesLayout = keyof typeof LAYOUT_WIDTHS;

const MEDIA: Record<Breakpoint, string | undefined> = {
  laptop: `(min-width: ${BREAKPOINTS.laptop}px)`,
  tablet: `(min-width: ${BREAKPOINTS.tablet}px)`,
  mobile: undefined,
};

const same = (a: Width, b: Width) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Builds a `sizes` value from per-breakpoint widths: laptop, then tablet, then the mobile default. A
 * breakpoint drawn the same as the one below it is left out, since its entry would change nothing.
 */
export function buildSizes(widths: LayoutWidths): string {
  const entries: string[] = [];
  const below: Record<Breakpoint, Breakpoint | undefined> = { laptop: 'tablet', tablet: 'mobile', mobile: undefined };
  for (const bp of ['laptop', 'tablet', 'mobile'] as const) {
    const width = widths[bp];
    const lower = below[bp];
    if (lower && same(width, widths[lower])) continue;
    const media = MEDIA[bp];
    const join = (...conditions: (string | undefined)[]) => conditions.filter(Boolean).join(' and ');
    if (typeof width === 'string') {
      entries.push(media ? `${media} ${width}` : width);
    } else {
      entries.push(`${join(media, '(orientation: portrait)')} ${width.portrait}`);
      entries.push(media ? `${media} ${width.landscape}` : width.landscape);
    }
  }
  return entries.join(', ');
}

/** The `sizes` value for every named layout. */
export const SIZES_LAYOUTS = Object.fromEntries(
  Object.entries(LAYOUT_WIDTHS).map(([name, widths]) => [name, buildSizes(widths)]),
) as Record<SizesLayout, string>;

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

/** The share of the screen height a gig-page photo row may take (the `--row-cap` in [slug].astro). */
export const ROW_CAP_VH = 85;

/**
 * The `sizes` attribute for a photo on a series or gig page (photoRows in src/lib/gig-page.ts). Each
 * photo is at most ROW_CAP_VH of the screen tall, so it's at most `ratio × 85vh` wide (`ratio` is its
 * width over height). That cap is what keeps a tall portrait from asking for more pixels than it draws:
 * - `full` (a landscape or square across the column): min(94vw, ratio × 85vh).
 * - `pair` and `single` (portraits, half the column from md up): min(46vw, ratio × 85vh) from md, and
 *   the full column below it, where they stack.
 * `vh`, not `svh`: every browser that reads `sizes` understands it, and the two differ by little.
 */
export function rowSizes(kind: 'full' | 'pair' | 'single', ratio: number): string {
  if (!(ratio > 0)) throw new Error(`rowSizes needs a positive aspect ratio, got ${ratio}`);
  const cap = `${Math.round(ratio * ROW_CAP_VH * 100) / 100}vh`;
  const column = `min(${SIZES_LAYOUTS.content}, ${cap})`;
  return kind === 'full' ? column : `(min-width: 768px) min(46vw, ${cap}), ${column}`;
}
