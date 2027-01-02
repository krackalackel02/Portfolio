import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import ThemeToggle from '../../src/components/ThemeToggle.astro';
import { THEME_COLOR, THEME_STORAGE_KEY, applyTheme } from '../../src/lib/theme';
import { initThemeToggle } from '../../src/lib/theme-toggle';

let container: AstroContainer;
let toggleHtml: string;
let cleanup: (() => void) | undefined;
let systemDark = false;
const listeners = new Set<(e: { matches: boolean }) => void>();

beforeAll(async () => {
  container = await AstroContainer.create();
  // Markup only: the component's <script> is bundled by Astro, so tests call initThemeToggle directly.
  toggleHtml = (await container.renderToString(ThemeToggle, { props: { enabled: true } })).replace(
    /<script[\s\S]*?<\/script>/g,
    '',
  );
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      get matches() {
        return systemDark;
      },
      addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.delete(fn),
    }),
  });
});

function setPage(body: string) {
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML =
    '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">' +
    '<meta name="theme-color" content="#111111" media="(prefers-color-scheme: dark)">';
  document.body.innerHTML = body;
}

const button = () => document.querySelector<HTMLButtonElement>('[data-theme-toggle]')!;
const theme = () => document.documentElement.getAttribute('data-theme');
const metaColors = () =>
  [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));

beforeEach(() => {
  localStorage.clear();
  systemDark = false;
  listeners.clear();
  setPage(`<header>${toggleHtml}</header>`);
});

afterEach(() => cleanup?.());

describe('applyTheme', () => {
  it('sets data-theme, both theme-color metas and the toggle state', () => {
    applyTheme(document, 'dark');
    expect(theme()).toBe('dark');
    expect(metaColors()).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(button().title).toBe('Switch to light theme');
  });
});

describe('initThemeToggle', () => {
  it('applies the system theme on load when nothing is stored', () => {
    systemDark = true;
    cleanup = initThemeToggle(window);
    expect(theme()).toBe('dark');
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles on click, stores the choice and updates theme-color', () => {
    cleanup = initThemeToggle(window);
    button().click();
    expect(theme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(metaColors()).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    button().click();
    expect(theme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('handles clicks on the icon inside the button', () => {
    cleanup = initThemeToggle(window);
    button()
      .querySelector('svg')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(theme()).toBe('dark');
  });

  it('survives a view-transition swap: re-applies the theme and the new toggle works without re-binding', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    cleanup = initThemeToggle(window);
    // A ClientRouter swap replaces the body and resets <html>'s attributes to the new page's.
    setPage(`<header>${toggleHtml}</header>`);
    expect(theme()).toBeNull();
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(theme()).toBe('dark');
    expect(button().getAttribute('aria-pressed')).toBe('true');
    button().click();
    expect(theme()).toBe('light');
  });

  it('follows system changes only while nothing is stored', () => {
    cleanup = initThemeToggle(window);
    systemDark = true;
    listeners.forEach((fn) => fn({ matches: true }));
    expect(theme()).toBe('dark');
    button().click(); // stores light
    listeners.forEach((fn) => fn({ matches: true }));
    expect(theme()).toBe('light');
  });

  it('does nothing on a page without a toggle (flag off)', () => {
    setPage('<header></header>');
    systemDark = true;
    cleanup = initThemeToggle(window);
    expect(theme()).toBeNull();
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(theme()).toBeNull();
  });
});
