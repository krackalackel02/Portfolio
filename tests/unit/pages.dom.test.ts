import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { getByRole } from '@testing-library/dom';
import BaseLayout from '../../src/layouts/BaseLayout.astro';
import Index from '../../src/pages/index.astro';
import VersionLabel from '../../src/components/VersionLabel.astro';
import { VERSION_LABEL_RE } from '../../src/lib/version';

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

describe('index page', () => {
  it('renders the heading, title and version', async () => {
    const html = await container.renderToString(Index);
    const doc = loadDocument(html);
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toBe('Paul Kallarackel · Concert photography');
    expect(doc.querySelector('h1')?.textContent).toBe('My portfolio is coming soon.');
    expect(doc.querySelector('[data-testid="app-version"]')?.textContent).toMatch(VERSION_LABEL_RE);
  });

  it('exposes one level-1 heading and a skip link by role', async () => {
    const doc = loadDocument(await container.renderToString(Index));
    expect(getByRole(doc.body, 'heading', { level: 1 }).textContent).toContain('My portfolio is coming soon');
    expect(getByRole(doc.body, 'link', { name: 'Skip to content' }).getAttribute('href')).toBe('#main');
  });

  it('has no axe violations', async () => {
    const html = await container.renderToString(Index);
    const doc = loadDocument(html);
    expect(await axe(doc.documentElement, axeOptions)).toHaveNoViolations();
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
