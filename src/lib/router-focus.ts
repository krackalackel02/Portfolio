/**
 * Focus after a client-side navigation (build spec §11). The ClientRouter swaps the page without a
 * load, so focus would stay on the link that was clicked, which is now gone. After each swap:
 * - focus inside a persisted element (the music player) stays where it is;
 * - a URL hash that names an element focuses that element, as a full load would scroll to it;
 * - otherwise focus moves to <main id="main"> (tabindex="-1"), without scrolling.
 * `astro:after-swap` only fires on navigations, so the first load never has focus taken.
 */
export const MAIN_SELECTOR = 'main#main';
export const PERSIST_SELECTOR = '[data-astro-transition-persist]';

function focusable(el: HTMLElement, doc: Document): boolean {
  el.focus({ preventScroll: true });
  return doc.activeElement === el;
}

function hashTarget(doc: Document): HTMLElement | null {
  const hash = doc.defaultView?.location.hash.slice(1);
  if (!hash) return null;
  try {
    return doc.getElementById(decodeURIComponent(hash));
  } catch {
    return null;
  }
}

/** Where focus went: 'kept', 'hash', 'main', or 'none' (no main on the page). */
export function focusAfterSwap(doc: Document): 'kept' | 'hash' | 'main' | 'none' {
  if (doc.activeElement?.closest(PERSIST_SELECTOR)) return 'kept';
  const target = hashTarget(doc);
  if (target && focusable(target, doc)) return 'hash';
  const main = doc.querySelector<HTMLElement>(MAIN_SELECTOR);
  return main && focusable(main, doc) ? 'main' : 'none';
}

export function initRouterFocus(doc: Document = document): () => void {
  const onSwap = () => void focusAfterSwap(doc);
  doc.addEventListener('astro:after-swap', onSwap);
  return () => doc.removeEventListener('astro:after-swap', onSwap);
}
