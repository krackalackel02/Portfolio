/**
 * Page lifecycle under Astro's ClientRouter. Module scripts run once per full load, but the router
 * swaps pages without one, so page-scoped code (gallery, maximised view, GSAP, filters) must set
 * itself up for each page and tear down on `astro:before-swap`, before the old page's DOM goes.
 *
 * `init` runs at once for the current document: Astro fires the first `astro:page-load` only on the
 * window `load` event, after every image, which is far too late for a photo site. That first
 * page-load is then skipped; after each swap, the next `astro:page-load` runs `init` again.
 *
 * Every init must be a no-op off its own page (check for its root element and return early), because
 * the script is bundled once and runs on every page. The root-scoped form does that check for you.
 * Returns a disposer that tears down and stops listening.
 */
export type Cleanup = () => void;
export type PageInit = () => Cleanup | void;
export type RootInit<T extends Element> = (root: T) => Cleanup | void;

export function onPage(init: PageInit, doc?: Document): () => void;
export function onPage<T extends Element = HTMLElement>(
  selector: string,
  init: RootInit<T>,
  doc?: Document,
): () => void;
export function onPage<T extends Element>(a: PageInit | string, b?: RootInit<T> | Document, c?: Document): () => void {
  const doc = (typeof a === 'string' ? c : (b as Document | undefined)) ?? document;
  const run: PageInit =
    typeof a === 'string'
      ? () => {
          const root = doc.querySelector<T>(a);
          return root ? (b as RootInit<T>)(root) : undefined;
        }
      : a;

  let live = false;
  let cleanup: Cleanup | void;
  const onLoad = () => {
    if (live) return;
    live = true;
    cleanup = run();
  };
  const onBeforeSwap = () => {
    const fn = cleanup;
    cleanup = undefined;
    live = false;
    fn?.();
  };
  doc.addEventListener('astro:page-load', onLoad);
  doc.addEventListener('astro:before-swap', onBeforeSwap);
  onLoad();
  return () => {
    doc.removeEventListener('astro:page-load', onLoad);
    doc.removeEventListener('astro:before-swap', onBeforeSwap);
    onBeforeSwap();
  };
}
