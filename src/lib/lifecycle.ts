/**
 * Page lifecycle under Astro's ClientRouter. Module scripts run once per full load, but the router
 * swaps pages without one, so page-scoped code (gallery, maximised view, GSAP) must set itself up
 * on every `astro:page-load` (which also fires for the first page) and tear down on
 * `astro:before-swap`, before the old page's DOM goes away. Returns a disposer that stops it all.
 */
export type PageInit = () => (() => void) | void;

export function onPage(init: PageInit, doc: Document = document): () => void {
  let cleanup: (() => void) | void;
  const teardown = () => {
    const fn = cleanup;
    cleanup = undefined;
    fn?.();
  };
  const onLoad = () => {
    teardown(); // a page-load without a swap first (shouldn't happen) never runs init twice over
    cleanup = init();
  };
  doc.addEventListener('astro:page-load', onLoad);
  doc.addEventListener('astro:before-swap', teardown);
  return () => {
    doc.removeEventListener('astro:page-load', onLoad);
    doc.removeEventListener('astro:before-swap', teardown);
    teardown();
  };
}
