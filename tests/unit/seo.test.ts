import { describe, expect, it } from 'vitest';
import { GALLERY_BASE } from '../../src/lib/images';
import { canonicalUrl, checkDescription, MAX_DESCRIPTION, ogImage } from '../../src/lib/seo';

const SITE = 'https://portfolio.example.com';

describe('canonicalUrl', () => {
  it('joins the path to the site with a trailing slash, like the sitemap', () => {
    expect(canonicalUrl('/about', SITE)).toBe(`${SITE}/about/`);
    expect(canonicalUrl('/about/', SITE)).toBe(`${SITE}/about/`);
    expect(canonicalUrl('/', new URL(SITE))).toBe(`${SITE}/`);
    expect(canonicalUrl('', SITE)).toBe(`${SITE}/`);
  });

  it('keeps files without a slash', () => {
    expect(canonicalUrl('/robots.txt', SITE)).toBe(`${SITE}/robots.txt`);
  });

  it('collapses repeated slashes, so the path never becomes another host', () => {
    expect(canonicalUrl('//evil.example/x', SITE)).toBe(`${SITE}/evil.example/x/`);
    expect(canonicalUrl('/gallery//some-gig//', SITE)).toBe(`${SITE}/gallery/some-gig/`);
    expect(canonicalUrl('about', SITE)).toBe(`${SITE}/about/`);
  });
});

describe('checkDescription', () => {
  it('returns the trimmed text with single spaces', () => {
    expect(checkDescription('  I photograph\n  live music.  ')).toBe('I photograph live music.');
  });

  it('allows exactly the maximum and rejects one more', () => {
    expect(checkDescription('a'.repeat(MAX_DESCRIPTION))).toHaveLength(MAX_DESCRIPTION);
    expect(() => checkDescription('a'.repeat(MAX_DESCRIPTION + 1))).toThrow(/156 characters; keep it to 155/);
  });

  it('rejects an empty description', () => {
    expect(() => checkDescription('   ')).toThrow(/must not be empty/);
  });
});

describe('ogImage', () => {
  const photo = { slug: 'a-gig', file: 'IMG_1', width: 2400, height: 1600, alt: 'A stage', sizes: [2400, 800, 1600] };

  it('uses the 1600px WebP, with the height scaled to match', () => {
    expect(ogImage(photo)).toEqual({
      url: `${GALLERY_BASE}/a-gig/IMG_1-1600.webp`,
      width: 1600,
      height: 1067,
      alt: 'A stage',
    });
  });

  it('falls back to the nearest smaller width, or the smallest if all are bigger', () => {
    expect(ogImage({ ...photo, sizes: [800, 1200] }).width).toBe(1200);
    expect(ogImage({ ...photo, sizes: [2400] }).url).toBe(`${GALLERY_BASE}/a-gig/IMG_1-2400.webp`);
  });
});
