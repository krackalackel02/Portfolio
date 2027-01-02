import { describe, expect, it } from 'vitest';
import {
  downloadUrl,
  galleryOrigin,
  GALLERY_BASE,
  largestUrl,
  placeholderUrl,
  BREAKPOINTS,
  buildSizes,
  SIZES_LAYOUTS,
  sizesAttr,
  sortedSizes,
  srcset,
  webpUrl,
  ROW_CAP_VH,
  rowSizes,
} from '../../src/lib/images';

const slug = '2026-11-30-concert-lumen-kid';

describe('image URLs', () => {
  it('serves everything from gallery.paulkallarackel.com by default', () => {
    expect(GALLERY_BASE).toBe('https://gallery.paulkallarackel.com');
  });

  it('builds a WebP URL per size', () => {
    expect(webpUrl(slug, 'DSC04120-Edit', 800)).toBe(
      'https://gallery.paulkallarackel.com/2026-11-30-concert-lumen-kid/DSC04120-Edit-800.webp',
    );
  });

  it('srcset lists only the sizes in the YAML, smallest first, with w descriptors', () => {
    expect(srcset(slug, { file: 'IMG_1', sizes: [1600, 800] })).toBe(
      `${GALLERY_BASE}/${slug}/IMG_1-800.webp 800w, ${GALLERY_BASE}/${slug}/IMG_1-1600.webp 1600w`,
    );
    expect(srcset(slug, { file: 'IMG_1', sizes: [640] })).toBe(`${GALLERY_BASE}/${slug}/IMG_1-640.webp 640w`);
  });

  it('srcset includes the 400px phone-grid size first when it is listed', () => {
    const image = { file: 'IMG_1', sizes: [800, 1600, 2400, 400] };
    expect(srcset(slug, image)).toBe(
      [400, 800, 1600, 2400].map((w) => `${GALLERY_BASE}/${slug}/IMG_1-${w}.webp ${w}w`).join(', '),
    );
    expect(largestUrl(slug, image)).toBe(`${GALLERY_BASE}/${slug}/IMG_1-2400.webp`);
    expect(srcset(slug, { file: 'IMG_1', sizes: [400, 640] })).toBe(
      `${GALLERY_BASE}/${slug}/IMG_1-400.webp 400w, ${GALLERY_BASE}/${slug}/IMG_1-640.webp 640w`,
    );
  });

  it('sortedSizes sorts without changing the input', () => {
    const sizes = [2400, 800, 1600];
    expect(sortedSizes(sizes)).toEqual([800, 1600, 2400]);
    expect(sizes).toEqual([2400, 800, 1600]);
  });

  it('largestUrl is the widest listed WebP', () => {
    expect(largestUrl(slug, { file: 'IMG_1', sizes: [800, 2400, 1600] })).toBe(
      `${GALLERY_BASE}/${slug}/IMG_1-2400.webp`,
    );
  });

  it('placeholder URL', () => {
    expect(placeholderUrl(slug, 'IMG_1')).toBe(`${GALLERY_BASE}/${slug}/IMG_1-placeholder.webp`);
  });

  it('download URL is the JPEG, or undefined when download is false', () => {
    expect(downloadUrl(slug, { file: 'IMG_1', download: true })).toBe(`${GALLERY_BASE}/${slug}/IMG_1.jpg`);
    expect(downloadUrl(slug, { file: 'IMG_1', download: false })).toBeUndefined();
  });

  it('keeps safe_name file names as they are', () => {
    expect(placeholderUrl('a', '20260315_140210-1')).toBe(`${GALLERY_BASE}/a/20260315_140210-1-placeholder.webp`);
  });
});

describe('sizesAttr', () => {
  it('returns the named layout, with one entry per breakpoint that differs', () => {
    expect(sizesAttr('full-bleed')).toBe('100vw');
    expect(sizesAttr('content')).toBe('94vw');
    expect(sizesAttr('split')).toBe('(min-width: 1024px) 47vw, 94vw');
    expect(sizesAttr('grid-2')).toBe('(min-width: 768px) 46vw, 94vw');
    expect(sizesAttr('grid-3')).toBe('(min-width: 1024px) 30vw, (min-width: 768px) 46vw, 94vw');
    expect(sizesAttr('grid-4')).toBe('(min-width: 1024px) 23vw, (min-width: 768px) 31vw, 47vw');
    expect(sizesAttr('hero')).toBe(
      '(min-width: 1024px) and (orientation: portrait) calc(150vh - 11rem), (min-width: 1024px) 100vw, (orientation: portrait) 99vh, 100vw',
    );
  });

  it('uses only the three breakpoints: mobile, tablet (768px) and laptop (1024px)', () => {
    expect(BREAKPOINTS).toEqual({ tablet: 768, laptop: 1024 });
    for (const value of Object.values(SIZES_LAYOUTS)) {
      for (const width of value.matchAll(/min-width: (\d+)px/g)) expect(['768', '1024']).toContain(width[1]);
      expect(value).not.toMatch(/max-width/);
    }
  });

  it('every layout ends with a default width with no media condition', () => {
    for (const value of Object.values(SIZES_LAYOUTS)) expect(value.split(',').at(-1)!.trim()).toMatch(/^\d+v[wh]$/);
  });

  it('buildSizes keeps a breakpoint only when it differs from the one below', () => {
    expect(buildSizes({ mobile: '94vw', tablet: '94vw', laptop: '50vw' })).toBe('(min-width: 1024px) 50vw, 94vw');
    expect(buildSizes({ mobile: '94vw', tablet: '46vw', laptop: '46vw' })).toBe('(min-width: 768px) 46vw, 94vw');
  });

  it('throws on an unknown layout', () => {
    expect(() => sizesAttr('poster' as never)).toThrow(/Unknown image layout "poster"/);
  });
});

describe('galleryOrigin', () => {
  it('is the gallery base origin, with no path', () => {
    expect(galleryOrigin()).toBe(new URL(GALLERY_BASE).origin);
    expect(galleryOrigin()).not.toMatch(/\/$/);
  });
});

describe('rowSizes', () => {
  it('caps a full row at the column or the photo height allowance, whichever is narrower', () => {
    expect(rowSizes('full', 16 / 9)).toBe('min(94vw, 151.11vh)');
    expect(ROW_CAP_VH).toBe(85);
  });

  it('gives pairs and lone portraits half the column from md up, the column below', () => {
    expect(rowSizes('pair', 0.5626)).toBe('(min-width: 768px) min(46vw, 47.82vh), min(94vw, 47.82vh)');
    expect(rowSizes('single', 2 / 3)).toBe('(min-width: 768px) min(46vw, 56.67vh), min(94vw, 56.67vh)');
  });

  it('rejects a ratio that is not positive', () => {
    expect(() => rowSizes('full', 0)).toThrow(/positive aspect ratio/);
    expect(() => rowSizes('pair', Number.NaN)).toThrow(/positive aspect ratio/);
  });
});
