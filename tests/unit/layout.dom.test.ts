import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { getAllByRole, getByRole, queryByRole, within } from '@testing-library/dom';
import BaseLayout from '../../src/layouts/BaseLayout.astro';
import Header from '../../src/components/Header.astro';
import Footer from '../../src/components/Footer.astro';
import ThemeToggle from '../../src/components/ThemeToggle.astro';
import Wordmark from '../../src/components/Wordmark.astro';
import { INSTAGRAM_URL } from '../../src/lib/nav';
import { THEME_INIT_SCRIPT } from '../../src/lib/theme';

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

function loadDocument(html: string): Document {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement);
  return document;
}

function fragment(html: string): HTMLElement {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
}

/** Renders the layout as if served at `path`. */
async function renderLayout(path = '/') {
  const html = await container.renderToString(BaseLayout, {
    props: { title: 'Example title', description: 'Example description' },
    slots: { default: '<h1>Example heading</h1>' },
    request: new Request(`https://portfolio.paulkallarackel.com${path}`),
  });
  return loadDocument(html);
}

const axeOptions = { rules: { 'color-contrast': { enabled: false } } };
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

describe('BaseLayout landmarks', () => {
  it('has one banner, main, contentinfo and the two navs', async () => {
    const doc = await renderLayout();
    expect(getAllByRole(doc.body, 'banner')).toHaveLength(1);
    expect(getAllByRole(doc.body, 'main')).toHaveLength(1);
    expect(getAllByRole(doc.body, 'contentinfo')).toHaveLength(1);
    expect(getByRole(doc.body, 'navigation', { name: 'Main' })).toBeTruthy();
    expect(getByRole(doc.body, 'navigation', { name: 'Footer' })).toBeTruthy();
    expect(getByRole(doc.body, 'main').id).toBe('main');
  });

  it('makes the skip link the first focusable element, pointing at main', async () => {
    const doc = await renderLayout();
    const first = doc.body.querySelector(FOCUSABLE);
    expect(first?.textContent?.trim()).toBe('Skip to content');
    expect(first?.getAttribute('href')).toBe('#main');
  });

  it('links the wordmark home', async () => {
    const doc = await renderLayout('/about');
    const banner = getByRole(doc.body, 'banner');
    expect(within(banner).getByRole('link', { name: 'paul kallarackel' }).getAttribute('href')).toBe('/');
  });

  it('reaches all four spec nav items from every page', async () => {
    const doc = await renderLayout('/events');
    for (const name of ['About', 'Events', 'Gallery', 'Contact']) {
      expect(getByRole(doc.body, 'link', { name }), name).toBeTruthy();
    }
  });

  it('sets data-theme before paint with an inline head script', async () => {
    const doc = await renderLayout();
    const scripts = [...doc.head.querySelectorAll('script')];
    expect(scripts.some((s) => s.textContent === THEME_INIT_SCRIPT)).toBe(true);
    // It comes before the stylesheet and the body, so it runs before first paint.
    expect(doc.head.querySelector('script')?.textContent).toBe(THEME_INIT_SCRIPT);
  });

  it('preloads the wordmark font', async () => {
    const doc = await renderLayout();
    const preload = doc.head.querySelector('link[rel="preload"][as="font"]');
    expect(preload?.getAttribute('href')).toMatch(/geist-mono-latin-wght-normal.*\.woff2$/);
    expect(preload?.hasAttribute('crossorigin')).toBe(true);
  });

  it('has no axe violations', async () => {
    const doc = await renderLayout('/gallery');
    expect(await axe(doc.documentElement, axeOptions)).toHaveNoViolations();
  });
});

describe('Header', () => {
  async function header(pathname: string, themeToggle?: boolean) {
    return fragment(await container.renderToString(Header, { props: { pathname, themeToggle } }));
  }

  it('shows About and Gallery in that order', async () => {
    const nav = getByRole(await header('/'), 'navigation', { name: 'Main' });
    const labels = within(nav)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.trim());
    expect(labels).toEqual(['About', 'Gallery']);
  });

  it('marks the current page with aria-current="page"', async () => {
    const el = await header('/about');
    expect(getByRole(el, 'link', { name: 'About' }).getAttribute('aria-current')).toBe('page');
    expect(getByRole(el, 'link', { name: 'Gallery' }).hasAttribute('aria-current')).toBe(false);
  });

  it('marks the section on a page inside it', async () => {
    const el = await header('/gallery/tidal-light');
    expect(getByRole(el, 'link', { name: 'Gallery' }).getAttribute('aria-current')).toBe('true');
  });

  it('has a named Instagram link and the theme toggle', async () => {
    const el = await header('/', true);
    expect(getByRole(el, 'link', { name: /Instagram/ }).getAttribute('href')).toBe(INSTAGRAM_URL);
    expect(getByRole(el, 'button', { name: 'Dark theme' })).toBeTruthy();
  });

  it('leaves the toggle out when the flag is off', async () => {
    expect(queryByRole(await header('/', false), 'button')).toBeNull();
  });

  it('has no axe violations', async () => {
    expect(await axe(await header('/about', true), axeOptions)).toHaveNoViolations();
  });
});

describe('Wordmark', () => {
  it('renders the lowercase name as a home link', async () => {
    const el = fragment(await container.renderToString(Wordmark));
    expect(getByRole(el, 'link', { name: 'paul kallarackel' }).getAttribute('href')).toBe('/');
  });
});

describe('ThemeToggle', () => {
  it('renders a button with a fixed name, aria-pressed and a title naming the next mode (flag on)', async () => {
    const el = fragment(await container.renderToString(ThemeToggle, { props: { enabled: true } }));
    const button = getByRole(el, 'button', { name: 'Dark theme' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('title')).toBe('Switch to dark theme');
    expect(button.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
    expect(await axe(el, axeOptions)).toHaveNoViolations();
  });

  it('renders no button when the flag is off', async () => {
    const el = fragment(await container.renderToString(ThemeToggle, { props: { enabled: false } }));
    expect(el.querySelector('button')).toBeNull();
  });
});

describe('Footer', () => {
  async function footer(props: Record<string, unknown> = {}) {
    return fragment(await container.renderToString(Footer, { props: { pathname: '/', ...props } }));
  }

  it('has the copyright line, privacy line, links and version', async () => {
    const el = await footer({ analytics: true, licensing: true, versionLabel: true });
    expect(el.textContent).toContain('© 2027 Paul Kallarackel. All rights reserved.');
    expect(el.textContent).toContain(
      "This site uses Cloudflare Web Analytics, which sets no cookies and doesn't track you across sites.",
    );
    const nav = getByRole(el, 'navigation', { name: 'Footer' });
    const links = within(nav)
      .getAllByRole('link')
      .map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Events', '/events'],
      ['Contact', '/contact'],
      ['Licensing', '/licensing'],
      ['Instagram', INSTAGRAM_URL],
    ]);
    expect(el.querySelector('[data-testid="app-version"]')).not.toBeNull();
  });

  it('marks the current page', async () => {
    const el = await footer({ pathname: '/contact' });
    expect(getByRole(el, 'link', { name: 'Contact' }).getAttribute('aria-current')).toBe('page');
  });

  it('drops the privacy line, Licensing and version when their flags are off', async () => {
    const el = await footer({ analytics: false, licensing: false, versionLabel: false });
    expect(el.textContent).not.toContain('Cloudflare Web Analytics');
    expect(queryByRole(el, 'link', { name: 'Licensing' })).toBeNull();
    expect(el.querySelector('[data-testid="app-version"]')).toBeNull();
  });

  it('has no axe violations', async () => {
    expect(await axe(await footer(), axeOptions)).toHaveNoViolations();
  });
});
