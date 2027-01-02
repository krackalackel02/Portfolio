import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { getByRole } from '@testing-library/dom';
import BaseLayout from '../../src/layouts/BaseLayout.astro';
import Index from '../../src/pages/index.astro';
import VersionLabel from '../../src/components/VersionLabel.astro';
import { VERSION_LABEL_RE } from '../../src/lib/version';
import { galleryOrigin } from '../../src/lib/images';

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

/** Loads a full rendered HTML document into jsdom's document. */
function loadDocument(html: string): Document {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement);
  return document;
}

// jsdom can't compute colours, so contrast is checked by @axe-core/playwright in the e2e suite.
const axeOptions = { rules: { 'color-contrast': { enabled: false } } };

describe('BaseLayout', () => {
  it('renders lang, title, description and slot content', async () => {
    const html = await container.renderToString(BaseLayout, {
      props: { title: 'Example', description: 'Example description' },
      slots: { default: '<p>Example body</p>' },
    });
    const doc = loadDocument(html);
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toBe('Example · Paul Kallarackel');
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('Example description');
    expect(doc.querySelector('main#main')?.textContent).toContain('Example body');
    expect(doc.querySelector('a[href="#main"]')?.textContent).toBe('Skip to content');
  });
});

// The container API has no content store, so getEntry('site') is undefined here: the home page renders
// its no-hero fallback. The e2e suite checks the built page with site.yaml's hero and copy.
describe('index page', () => {
  it('renders the title, a description within 155 characters and the version', async () => {
    const doc = loadDocument(await container.renderToString(Index));
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toBe('Paul Kallarackel · Concert photography');
    const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
    expect(description).toMatch(/^I'm Paul\./);
    expect(description.length).toBeLessThanOrEqual(155);
    expect(doc.querySelector('[data-testid="app-version"]')?.textContent).toMatch(VERSION_LABEL_RE);
  });

  it('has one level-1 heading, an Enter link to the gallery and a skip link', async () => {
    const doc = loadDocument(await container.renderToString(Index));
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(getByRole(doc.body, 'heading', { level: 1 }).textContent?.trim()).not.toBe('');
    expect(getByRole(doc.body, 'link', { name: 'Enter' }).getAttribute('href')).toBe('/gallery');
    expect(getByRole(doc.body, 'link', { name: 'Skip to content' }).getAttribute('href')).toBe('#main');
  });

  it('has a canonical URL and Open Graph tags', async () => {
    const doc = loadDocument(await container.renderToString(Index));
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/^https:\/\/[^/]+\/$/);
    expect(doc.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(doc.title);
    expect(doc.querySelector('meta[property="og:description"]')?.getAttribute('content')).toMatch(/^I'm Paul/);
  });

  it('has no axe violations', async () => {
    const html = await container.renderToString(Index);
    const doc = loadDocument(html);
    expect(await axe(doc.documentElement, axeOptions)).toHaveNoViolations();
  });
});

describe('BaseLayout SEO', () => {
  it('noindex adds robots noindex and leaves out canonical and og:url', async () => {
    const doc = loadDocument(
      await container.renderToString(BaseLayout, { props: { description: 'Short.', noindex: true } }),
    );
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelector('link[rel="canonical"]')).toBeNull();
    expect(doc.querySelector('meta[property="og:url"]')).toBeNull();
    const indexed = loadDocument(await container.renderToString(BaseLayout, { props: { description: 'Short.' } }));
    expect(indexed.querySelector('meta[name="robots"]')).toBeNull();
    expect(indexed.querySelector('link[rel="canonical"]')).not.toBeNull();
  });

  it('preconnects to the gallery, without crossorigin, only on pages with photos', async () => {
    const doc = loadDocument(
      await container.renderToString(BaseLayout, { props: { description: 'Short.', images: true } }),
    );
    const link = doc.querySelector('link[rel="preconnect"]');
    expect(link?.getAttribute('href')).toBe(galleryOrigin());
    expect(link?.hasAttribute('crossorigin')).toBe(false);
  });

  it('renders the Open Graph image it is given, and rejects a description over 155 characters', async () => {
    const image = {
      url: 'https://gallery.paulkallarackel.com/a/b-1600.webp',
      width: 1600,
      height: 900,
      alt: 'A stage',
    };
    const doc = loadDocument(
      await container.renderToString(BaseLayout, { props: { title: 'Example', description: 'Short.', image } }),
    );
    const meta = (property: string) => doc.querySelector(`meta[property="${property}"]`)?.getAttribute('content');
    expect(meta('og:image')).toBe(image.url);
    expect(meta('og:image:width')).toBe('1600');
    expect(meta('og:image:height')).toBe('900');
    expect(meta('og:image:alt')).toBe('A stage');
    expect(doc.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe('summary_large_image');
    await expect(container.renderToString(BaseLayout, { props: { description: 'a'.repeat(156) } })).rejects.toThrow(
      /keep it to 155/,
    );
  });
});

describe('VersionLabel', () => {
  it('renders the build version when the flag is on', async () => {
    const html = await container.renderToString(VersionLabel, { props: { enabled: true } });
    const el = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-testid="app-version"]');
    expect(el?.textContent).toBe(import.meta.env.PUBLIC_APP_VERSION);
    expect(el?.textContent).toMatch(VERSION_LABEL_RE);
  });

  it('renders a given version', async () => {
    const html = await container.renderToString(VersionLabel, {
      props: { enabled: true, version: '9.8.7-dev.abc1234' },
    });
    expect(html).toContain('9.8.7-dev.abc1234');
  });

  it('renders nothing when the flag is off', async () => {
    const html = await container.renderToString(VersionLabel, { props: { enabled: false } });
    expect(html.trim()).toBe('');
  });
});

describe('axe setup', () => {
  it('reports a violation when there is one (control)', async () => {
    const doc = loadDocument(
      '<!doctype html><html lang="en"><head><title>x</title></head><body><main><img src="x.webp"></main></body></html>',
    );
    const results = await axe(doc.documentElement, axeOptions);
    expect(results.violations.map((v) => v.id)).toContain('image-alt');
  });
});
