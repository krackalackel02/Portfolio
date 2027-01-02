/**
 * Focus after a client-side navigation (build spec §11): the ClientRouter swaps the page without a
 * load, so focus would stay on the link that was clicked, now gone. Move it to <main> (tabindex="-1")
 * after each swap, as a full page load would start there, without scrolling. Returns a disposer.
 */
export const MAIN_SELECTOR = 'main#main';

export function focusMain(doc: Document): boolean {
  const main = doc.querySelector<HTMLElement>(MAIN_SELECTOR);
  if (!main) return false;
  main.focus({ preventScroll: true });
  return doc.activeElement === main;
}

export function initRouterFocus(doc: Document = document): () => void {
  const onSwap = () => void focusMain(doc);
  doc.addEventListener('astro:after-swap', onSwap);
  return () => doc.removeEventListener('astro:after-swap', onSwap);
}
