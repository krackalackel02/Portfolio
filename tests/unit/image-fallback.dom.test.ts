import { afterEach, describe, expect, it } from 'vitest';
import { fallbackSrcset, handleImageError, initImageFallback, parseSrcset } from '../../src/lib/image-fallback';

const G = 'https://gallery.paulkallarackel.com/s/F';
const SRCSET = `${G}-800.webp 800w, ${G}-1600.webp 1600w, ${G}-2400.webp 2400w`;

describe('parseSrcset', () => {
  it('reads url and width, smallest first, skipping entries without a w descriptor', () => {
    expect(parseSrcset(`${G}-1600.webp 1600w, ${G}-800.webp 800w, ${G}-x.webp 2x, `)).toEqual([
      { url: `${G}-800.webp`, width: 800 },
      { url: `${G}-1600.webp`, width: 1600 },
    ]);
  });
});

describe('fallbackSrcset', () => {
  it('drops the failed width and everything wider', () => {
    expect(fallbackSrcset(SRCSET, `${G}-2400.webp`)).toEqual({
      srcset: `${G}-800.webp 800w, ${G}-1600.webp 1600w`,
      src: `${G}-1600.webp`,
    });
    expect(fallbackSrcset(SRCSET, `${G}-1600.webp`)).toEqual({ srcset: `${G}-800.webp 800w`, src: `${G}-800.webp` });
  });

  it('treats an unknown failed URL as the widest, and gives up when nothing smaller is left', () => {
    expect(fallbackSrcset(SRCSET, undefined)?.src).toBe(`${G}-1600.webp`);
    expect(fallbackSrcset(SRCSET, `${G}-800.webp`)).toBeNull();
    expect(fallbackSrcset('', undefined)).toBeNull();
  });
});

describe('handleImageError and initImageFallback', () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.replaceChildren();
  });

  const photo = () => {
    const img = document.createElement('img');
    img.setAttribute('data-photo-fallback', '');
    img.setAttribute('srcset', SRCSET);
    img.setAttribute('src', `${G}-2400.webp`);
    img.alt = 'A stage';
    document.body.append(img);
    return img;
  };

  it('steps down one width per failure, then marks the photo failed (alt text kept)', () => {
    const img = photo();
    expect(handleImageError(img)).toBe(true);
    expect(img.getAttribute('src')).toBe(`${G}-1600.webp`);
    expect(handleImageError(img)).toBe(true);
    expect(img.getAttribute('srcset')).toBe(`${G}-800.webp 800w`);
    expect(handleImageError(img)).toBe(false);
    expect(img.hasAttribute('data-failed')).toBe(true);
    expect(img.alt).toBe('A stage');
  });

  it('handles error events on ResponsiveImage photos only', () => {
    stop = initImageFallback(document);
    const img = photo();
    const other = document.createElement('img');
    other.setAttribute('srcset', SRCSET);
    document.body.append(other);
    img.dispatchEvent(new Event('error'));
    other.dispatchEvent(new Event('error'));
    expect(img.getAttribute('src')).toBe(`${G}-1600.webp`);
    expect(other.getAttribute('srcset')).toBe(SRCSET);
  });

  it('stops listening when disposed', () => {
    stop = initImageFallback(document);
    stop();
    stop = undefined;
    const img = photo();
    img.dispatchEvent(new Event('error'));
    expect(img.getAttribute('src')).toBe(`${G}-2400.webp`);
  });
});
