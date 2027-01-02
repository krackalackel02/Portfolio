/**
 * Theme logic (spec §10): follow the system by default; a stored choice overrides it. Pure functions with
 * storage and the system preference passed in, so they're unit-tested without a browser.
 */

export type Theme = 'light' | 'dark';

/** localStorage key for the visitor's explicit choice. */
export const THEME_STORAGE_KEY = 'theme';

/** Media query for the system dark preference. */
export const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Browser UI colour (`<meta name="theme-color">`) per theme. Must match --color-paper (tokens.test.ts checks). */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { light: '#ffffff', dark: '#111111' };

/** Selector for the theme-color metas. BaseLayout renders a light/dark media pair as the no-JavaScript fallback. */
export const THEME_COLOR_SELECTOR = 'meta[name="theme-color"]';

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

/** A stored value as a theme, or null when it's missing or invalid. */
export function parseTheme(value: unknown): Theme | null {
  return value === 'light' || value === 'dark' ? value : null;
}

/** The stored choice, or null. Storage can throw (Safari private mode, blocked cookies), so it's guarded. */
export function readStoredTheme(storage: ReadableStorage | undefined | null): Theme | null {
  try {
    return parseTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Stores the choice. Returns false when storage is unavailable; the theme still applies for this page. */
export function writeStoredTheme(storage: WritableStorage | undefined | null, theme: Theme): boolean {
  try {
    if (!storage) return false;
    storage.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

/** The theme to show: the stored choice wins, otherwise the system preference. */
export function resolveTheme(stored: Theme | null, systemPrefersDark: boolean): Theme {
  return stored ?? (systemPrefersDark ? 'dark' : 'light');
}

export function otherTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark';
}

/** The toggle's accessible state. The name stays fixed and aria-pressed carries the state; the title names the next mode. */
export interface ToggleState {
  label: string;
  pressed: boolean;
  title: string;
}

export const TOGGLE_LABEL = 'Dark theme';

export function toggleState(theme: Theme): ToggleState {
  return {
    label: TOGGLE_LABEL,
    pressed: theme === 'dark',
    title: `Switch to ${otherTheme(theme)} theme`,
  };
}

/**
 * Inline `<head>` script that sets `data-theme` on `<html>` before first paint, so there's no flash. It also
 * points both theme-color metas at the resolved theme's colour, so a stored choice that differs from the
 * system setting still colours the browser UI to match. It must come after those metas in `<head>`.
 * It must be self-contained (it runs before any module loads), so it's a string that mirrors
 * readStoredTheme + resolveTheme. theme.test.ts runs it against fake globals to keep the two in step.
 */
export const THEME_INIT_SCRIPT = `(function(){var t=null;try{var s=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(s==='light'||s==='dark')t=s}catch(e){}if(!t){t=window.matchMedia&&window.matchMedia(${JSON.stringify(
  DARK_QUERY,
)}).matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t);var c=${JSON.stringify(
  THEME_COLOR,
)}[t],m=document.querySelectorAll(${JSON.stringify(
  THEME_COLOR_SELECTOR,
)});for(var i=0;i<m.length;i++)m[i].setAttribute('content',c)})();`;

/** Selector for theme toggle buttons. */
export const TOGGLE_SELECTOR = '[data-theme-toggle]';

/**
 * Applies a theme to a document: `data-theme` on `<html>`, the theme-color metas, and every toggle's
 * aria-pressed and title. Used by ThemeToggle's script on load, on click and after a view-transition swap.
 */
export function applyTheme(doc: Document, theme: Theme): void {
  doc.documentElement.setAttribute('data-theme', theme);
  for (const meta of doc.querySelectorAll(THEME_COLOR_SELECTOR)) meta.setAttribute('content', THEME_COLOR[theme]);
  const state = toggleState(theme);
  for (const button of doc.querySelectorAll(TOGGLE_SELECTOR)) {
    button.setAttribute('aria-pressed', String(state.pressed));
    button.setAttribute('title', state.title);
  }
}
