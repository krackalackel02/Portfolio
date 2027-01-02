import { describe, expect, it } from 'vitest';
import { DEFAULT_GALLERY_BASE, resolveGalleryBase } from '../../src/lib/gallery-base';

describe('resolveGalleryBase', () => {
  it('uses the gallery domain when no override is set', () => {
    expect(DEFAULT_GALLERY_BASE).toBe('https://gallery.paulkallarackel.com');
    expect(resolveGalleryBase(undefined, undefined)).toBe(DEFAULT_GALLERY_BASE);
    expect(resolveGalleryBase('', 'preview')).toBe(DEFAULT_GALLERY_BASE);
    expect(resolveGalleryBase('   ', undefined)).toBe(DEFAULT_GALLERY_BASE);
  });

  it('production with no override is fine', () => {
    expect(resolveGalleryBase(undefined, 'production')).toBe(DEFAULT_GALLERY_BASE);
  });

  it('uses a local override and strips trailing slashes', () => {
    expect(resolveGalleryBase('http://127.0.0.1:4330', undefined)).toBe('http://127.0.0.1:4330');
    expect(resolveGalleryBase('http://127.0.0.1:4330/', 'development')).toBe('http://127.0.0.1:4330');
    expect(resolveGalleryBase(' https://photos.example.test/cache// ', 'preview')).toBe(
      'https://photos.example.test/cache',
    );
  });

  it('refuses any override on a production build', () => {
    expect(() => resolveGalleryBase('http://127.0.0.1:4330', 'production')).toThrow(/production/);
  });

  it('refuses values that are not plain http(s) URLs', () => {
    expect(() => resolveGalleryBase('127.0.0.1:4330', undefined)).toThrow(/http or https|not a valid URL/);
    expect(() => resolveGalleryBase('not a url', undefined)).toThrow(/not a valid URL/);
    expect(() => resolveGalleryBase('ftp://example.test', undefined)).toThrow(/http or https/);
    expect(() => resolveGalleryBase('javascript:alert(1)', undefined)).toThrow(/http or https/);
    expect(() => resolveGalleryBase('http://example.test/?a=1', undefined)).toThrow(/query/);
    expect(() => resolveGalleryBase('http://user:pw@example.test', undefined)).toThrow(/credentials/);
  });
});
