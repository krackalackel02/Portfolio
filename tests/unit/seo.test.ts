import { describe, expect, it } from 'vitest';
import { GALLERY_BASE } from '../../src/lib/images';
import { canonicalUrl, checkDescription, MAX_DESCRIPTION, ogImage, trimDescription } from '../../src/lib/seo';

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

describe('trimDescription', () => {
  it('returns a text that fits unchanged, with whitespace collapsed', () => {
    expect(trimDescription('  A made-up band\n in a made-up town. ')).toBe('A made-up band in a made-up town.');
    expect(trimDescription('a'.repeat(MAX_DESCRIPTION))).toHaveLength(MAX_DESCRIPTION);
  });

  it('cuts a longer text at the last whole word and adds an ellipsis, within the limit', () => {
    const long = `${'word '.repeat(40)}end`;
    const out = trimDescription(long);
    expect(out.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    expect(out).toMatch(/ word…$/);
    expect(checkDescription(out)).toBe(out);
  });

  it('keeps a word that ends exactly at the cut', () => {
    // "aaaa bbbb cc" cut to 10 leaves 9 characters plus the ellipsis; the 10th is a space.
    expect(trimDescription('aaaa bbbb cc', 10)).toBe('aaaa bbbb…');
    expect(trimDescription('aaaa bbbbb cc', 10)).toBe('aaaa…');
  });

  it('drops punctuation before the ellipsis', () => {
    expect(trimDescription('One, two, three four five', 11)).toBe('One, two…');
    expect(trimDescription('Night one. Night two', 13)).toBe('Night one…');
  });

  it('hard-cuts a single word longer than the limit', () => {
    expect(trimDescription('a'.repeat(20), 10)).toBe(`${'a'.repeat(9)}…`);
  });
});

describe('trimDescription and emoji', () => {
  it('counts an emoji as one character and never splits it', () => {
    const text = `${'🎸'.repeat(20)} end`;
    const out = trimDescription(text, 10);
    expect(Array.from(out)).toHaveLength(10);
    expect(out).toBe(`${'🎸'.repeat(9)}…`);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // no lone high surrogate
  });

  it('lets checkDescription accept what it returns, emoji included', () => {
    const out = trimDescription(`${'🎸 '.repeat(120)}`);
    expect(checkDescription(out)).toBe(out);
  });
});
