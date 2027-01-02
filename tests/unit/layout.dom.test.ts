import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { getAllByRole, getByRole, queryByRole, within } from '@testing-library/dom';
import BaseLayout from '../../src/layouts/BaseLayout.astro';
import Header from '../../src/components/Header.astro';
import Footer from '../../src/components/Footer.astro';
import ThemeToggle from '../../src/components/ThemeToggle.astro';
import Wordmark from '../../src/components/Wordmark.astro';
import { INSTAGRAM_URL } from '../../src/lib/nav';
import { TEST_ADMIN_ENV } from '../../src/admin/config';
import { THEME_INIT_SCRIPT } from '../../src/lib/theme';
import { VIEWPORT } from '../../src/lib/head';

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
    props: { title: 'Example', description: 'Example description' },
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

  it('runs the theme script first in <head>, after the theme-color metas and before any style', async () => {
    const doc = await renderLayout();
    const children = [...doc.head.children];
    const script = children.findIndex((el) => el.tagName === 'SCRIPT' && el.textContent === THEME_INIT_SCRIPT);
    expect(script).toBeGreaterThan(-1);
    // A classic inline script in <head> blocks parsing, so <body> (and first paint) can't come before it.
    expect(children.findIndex((el) => el.tagName === 'SCRIPT')).toBe(script);
    // The metas it updates must already exist when it runs.
    const metas = children.filter((el) => el.matches('meta[name="theme-color"]'));
    expect(metas).toHaveLength(2);
    for (const meta of metas) expect(children.indexOf(meta)).toBeLessThan(script);
    // No style or stylesheet comes before it (the e2e suite checks the built page's stylesheet link too).
    const firstStyle = children.findIndex((el) => el.matches('style, link[rel="stylesheet"]'));
    if (firstStyle !== -1) expect(script).toBeLessThan(firstStyle);
  });

  it('uses a zoomable, safe-area viewport', async () => {
    const doc = await renderLayout();
    expect(doc.querySelector('meta[name="viewport"]')?.getAttribute('content')).toBe(VIEWPORT);
  });

  it('renders the copyright line in the footer', async () => {
    const doc = await renderLayout();
    expect(getByRole(doc.body, 'contentinfo').textContent).toContain('© 2027 Paul Kallarackel. All rights reserved.');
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
    const el = fragment(await container.renderToString(Wordmark, { props: { pathname: '/about' } }));
    const link = getByRole(el, 'link', { name: 'paul kallarackel' });
    expect(link.getAttribute('href')).toBe('/');
    expect(link.hasAttribute('aria-current')).toBe(false);
  });

  it('is marked current on the home page', async () => {
    const el = fragment(await container.renderToString(Wordmark, { props: { pathname: '/' } }));
    expect(getByRole(el, 'link', { name: 'paul kallarackel' }).getAttribute('aria-current')).toBe('page');
  });

  it('takes the pathname from Header', async () => {
    const el = fragment(await container.renderToString(Header, { props: { pathname: '/' } }));
    expect(getByRole(el, 'link', { name: 'paul kallarackel' }).getAttribute('aria-current')).toBe('page');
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
      'Visits are counted anonymously. No cookies, and your IP address is never stored.',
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

  it('has a plain "back to top" link, outside the footer nav, for when the floating button is hidden or JS is off', async () => {
    const el = await footer();
    const link = getByRole(el, 'link', { name: 'back to top' });
    expect(link.getAttribute('href')).toBe('#top');
    expect(link.closest('nav')).toBeNull();
  });

  it('marks the current page', async () => {
    const el = await footer({ pathname: '/contact' });
    expect(getByRole(el, 'link', { name: 'Contact' }).getAttribute('aria-current')).toBe('page');
  });

  it('drops the privacy line, Events, Licensing and version when their flags are off', async () => {
    const el = await footer({ analytics: false, licensing: false, events: false, versionLabel: false });
    expect(queryByRole(el, 'link', { name: 'Events' })).toBeNull();
    expect(getByRole(el, 'link', { name: 'Contact' })).toBeTruthy();
    expect(el.textContent).not.toContain('Visits are counted anonymously');
    expect(queryByRole(el, 'link', { name: 'Licensing' })).toBeNull();
    expect(el.querySelector('[data-testid="app-version"]')).toBeNull();
  });

  describe('admin link', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('is absent when the admin panel is off, the shipped default', async () => {
      for (const el of [await footer(), await footer({ admin: false })]) {
        expect(queryByRole(el, 'link', { name: 'admin' })).toBeNull();
        expect(el.querySelector('a[href^="/admin"]')).toBeNull();
      }
    });

    it('comes last in the footer nav, nofollow, when the admin panel is on', async () => {
      const el = await footer({ admin: true });
      const links = within(getByRole(el, 'navigation', { name: 'Footer' })).getAllByRole('link');
      const last = links.at(-1);
      expect(last?.textContent?.trim()).toBe('admin');
      expect(last?.getAttribute('href')).toBe('/admin/');
      expect(last?.getAttribute('rel')).toBe('nofollow');
      expect(last?.className).toBe(links[0]?.className);
    });

    it('follows adminEnabled() by default, so the admin test build shows it', async () => {
      vi.stubEnv(TEST_ADMIN_ENV, 'true');
      expect(getByRole(await footer(), 'link', { name: 'admin' }).getAttribute('href')).toBe('/admin/');
    });

    it('is marked current on the admin page', async () => {
      const el = await footer({ admin: true, pathname: '/admin/' });
      expect(getByRole(el, 'link', { name: 'admin' }).getAttribute('aria-current')).toBe('page');
    });
  });

  it('has no axe violations', async () => {
    expect(await axe(await footer(), axeOptions)).toHaveNoViolations();
  });
});

describe('BaseLayout with music off (the default for now)', () => {
  it('renders no player, no music script and no bottom padding for it', async () => {
    const doc = await renderLayout();
    expect(doc.querySelector('[data-music-player]')).toBeNull();
    expect(doc.body.classList.contains('pb-player')).toBe(false);
    expect(doc.documentElement.outerHTML).not.toMatch(/spotify/i);
  });
});
