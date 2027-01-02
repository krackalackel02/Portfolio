import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import ResponsiveImage from '../../src/components/ResponsiveImage.astro';
import { GALLERY_BASE, SIZES_LAYOUTS } from '../../src/lib/images';

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

const photo = {
  slug: '2026-11-30-concert-lumen-kid',
  file: 'DSC04120-Edit',
  width: 2400,
  height: 1600,
  sizes: [1600, 800, 2400],
  alt: 'A singer lit from behind, arms raised over a crowd of phones',
};
const url = (suffix: string) => `${GALLERY_BASE}/${photo.slug}/${photo.file}-${suffix}`;

async function render(props: Record<string, unknown>) {
  const html = await container.renderToString(ResponsiveImage, { props: { ...photo, ...props } });
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.replaceChildren(root);
  const img = root.querySelector<HTMLImageElement>('img:not([data-placeholder])')!;
  return { root, img, box: root.querySelector<HTMLElement>('[data-responsive-image]')! };
}

describe('ResponsiveImage', () => {
  it('renders one img with srcset, the largest src, width, height, alt and async decoding', async () => {
    const { root, img } = await render({});
    expect(root.querySelectorAll('img:not([data-placeholder])')).toHaveLength(1);
    expect(root.querySelector('picture')).toBeNull();
    expect(img.getAttribute('srcset')).toBe(
      `${url('800.webp')} 800w, ${url('1600.webp')} 1600w, ${url('2400.webp')} 2400w`,
    );
    expect(img.getAttribute('src')).toBe(url('2400.webp'));
    expect(img.getAttribute('width')).toBe('2400');
    expect(img.getAttribute('height')).toBe('1600');
    expect(img.getAttribute('alt')).toBe(photo.alt);
    expect(img.getAttribute('decoding')).toBe('async');
  });

  it('is lazy with the content layout and no fetchpriority by default', async () => {
    const { img } = await render({});
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('sizes')).toBe(SIZES_LAYOUTS.content);
    expect(img.hasAttribute('fetchpriority')).toBe(false);
  });

  it('priority makes it eager and high priority, with a named layout', async () => {
    const { img } = await render({ priority: true, layout: 'grid-3' });
    expect(img.getAttribute('loading')).toBe('eager');
    expect(img.getAttribute('fetchpriority')).toBe('high');
    expect(img.getAttribute('sizes')).toBe(SIZES_LAYOUTS['grid-3']);
  });

  it('shows the flat colour block and a lazy, hidden, blurred placeholder img under the photo', async () => {
    const { box, img } = await render({ placeholder: true });
    expect(box.className).toContain('bg-block');
    const placeholder = box.querySelector<HTMLImageElement>('img[data-placeholder]')!;
    expect(placeholder.getAttribute('src')).toBe(url('placeholder.webp'));
    expect(placeholder.getAttribute('alt')).toBe('');
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    expect(placeholder.getAttribute('loading')).toBe('lazy');
    expect(placeholder.getAttribute('fetchpriority')).toBe('low');
    expect(placeholder.getAttribute('width')).toBe('24');
    expect(placeholder.getAttribute('height')).toBe('16');
    expect(placeholder.className).toContain('blur-xl');
    expect(placeholder.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(box.querySelector('[style*="background-image"]')).toBeNull();
  });

  it('leaves the placeholder out when it is off, keeping the colour block', async () => {
    const { box } = await render({ placeholder: false });
    expect(box.querySelector('[data-placeholder]')).toBeNull();
    expect(box.className).toContain('bg-block');
  });

  it('keeps the aspect ratio by default, or fills and crops with fill', async () => {
    const intrinsic = await render({});
    expect(intrinsic.img.className).toContain('h-auto');
    expect(intrinsic.img.hasAttribute('style')).toBe(false);
    const filled = await render({ fill: true, position: '60% 40%', class: 'h-svh', imgClass: 'grayscale' });
    expect(filled.img.className).toContain('object-cover');
    expect(filled.img.className).toContain('grayscale');
    expect(filled.img.getAttribute('style')).toContain('object-position:60% 40%');
    expect(filled.box.className).toContain('h-svh');
    // The caller positions a filled box; the component doesn't add `relative` on top of it.
    expect(filled.box.classList.contains('relative')).toBe(false);
    expect(intrinsic.box.classList.contains('relative')).toBe(true);
    await expect(render({ fill: true })).rejects.toThrow(/needs a class that sizes its box/);
  });

  it('passes extra img attributes through', async () => {
    const { img } = await render({ imgAttrs: { 'data-photo': 'DSC04120-Edit' } });
    expect(img.dataset.photo).toBe('DSC04120-Edit');
  });

  it('renders alt="" when decorative, and refuses a missing alt otherwise', async () => {
    const { img } = await render({ alt: undefined, decorative: true });
    expect(img.getAttribute('alt')).toBe('');
    await expect(render({ alt: '  ' })).rejects.toThrow(/needs alt text/);
    await expect(render({ sizes: [] })).rejects.toThrow(/at least one size/);
  });

  it('has no axe violations', async () => {
    const { root } = await render({ placeholder: true });
    expect(await axe(root)).toHaveNoViolations();
    const decorative = await render({ alt: undefined, decorative: true });
    expect(await axe(decorative.root)).toHaveNoViolations();
  });
});
