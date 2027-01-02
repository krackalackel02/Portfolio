import { describe, expect, it } from 'vitest';
import {
  downloadUrl,
  galleryOrigin,
  GALLERY_BASE,
  largestUrl,
  placeholderUrl,
  SIZES_LAYOUTS,
  sizesAttr,
  sortedSizes,
  srcset,
  webpUrl,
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
  it('returns the named layout', () => {
    expect(sizesAttr('full-bleed')).toBe('100vw');
    expect(sizesAttr('hero')).toBe(
      '(orientation: portrait) and (min-width: 1024px) calc(150vh - 11rem), (orientation: portrait) 99vh, 100vw',
    );
    expect(sizesAttr('split')).toBe('(min-width: 1280px) 56vw, (min-width: 1024px) 47vw, 94vw');
    expect(sizesAttr('grid-3')).toBe('(min-width: 1024px) 30vw, (min-width: 768px) 46vw, 94vw');
  });

  it('every layout ends with a default width with no media condition', () => {
    for (const value of Object.values(SIZES_LAYOUTS)) expect(value.split(',').at(-1)!.trim()).toMatch(/^\d+v[wh]$/);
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
