import {
  DARK_QUERY,
  TOGGLE_SELECTOR,
  applyTheme,
  otherTheme,
  parseTheme,
  readStoredTheme,
  resolveTheme,
  writeStoredTheme,
} from './theme';

/**
 * Wires the theme toggle. Safe under Astro's ClientRouter: clicks are delegated from the document, so a
 * toggle swapped in by a view transition works without re-binding, and the theme is re-applied after each
 * swap (the swap replaces <html>'s attributes with the new page's, which has no data-theme). Does nothing
 * on a page without a toggle (the `themeToggle` flag is off), where CSS follows the system setting.
 * Returns a function that removes the listeners (used by tests).
 */
export function initThemeToggle(win: Window = window): () => void {
  const doc = win.document;
  const storage = (() => {
    try {
      return win.localStorage;
    } catch {
      return null;
    }
  })();
  const media = win.matchMedia(DARK_QUERY);
  const hasToggle = () => doc.querySelector(TOGGLE_SELECTOR) !== null;
  const resolved = () => resolveTheme(readStoredTheme(storage), media.matches);

  const onClick = (event: Event) => {
    const target = event.target as Element | null;
    if (!target?.closest?.(TOGGLE_SELECTOR)) return;
    const current = parseTheme(doc.documentElement.getAttribute('data-theme')) ?? resolved();
    const next = otherTheme(current);
    writeStoredTheme(storage, next);
    applyTheme(doc, next);
  };
  const onSwap = () => {
    if (hasToggle()) applyTheme(doc, resolved());
  };
  // With no stored choice, keep following the system when it changes.
  const onSystemChange = () => {
    if (hasToggle() && !readStoredTheme(storage)) applyTheme(doc, resolved());
  };

  if (hasToggle()) applyTheme(doc, resolved());
  doc.addEventListener('click', onClick);
  doc.addEventListener('astro:after-swap', onSwap);
  media.addEventListener('change', onSystemChange);

  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('astro:after-swap', onSwap);
    media.removeEventListener('change', onSystemChange);
  };
}
