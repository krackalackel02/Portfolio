import { onPage } from './lifecycle';
import { MAIN_SELECTOR } from './router-focus';

/**
 * The floating "back to top" button (BackToTop.astro). It's rendered `hidden`, so without JavaScript
 * it never shows (the footer's "back to top" link is the fallback). On a page at least LONG_PAGE
 * viewports tall, the script un-hides it, and it fades in once the visitor is SHOW_AFTER viewports
 * down. It fades out again near the top, and while the footer is on screen: the footer has its own
 * "back to top" link, so hiding there means the button never covers the footer's links.
 *
 * No scroll handler: an IntersectionObserver watches a 1px sentinel at the top of the document with
 * the root grown upwards by SHOW_AFTER viewports, so the sentinel stops intersecting exactly when the
 * page is scrolled past that point. A second observer watches the footer.
 */
export const BUTTON_SELECTOR = '[data-back-to-top]';
export const SENTINEL_SELECTOR = '[data-back-to-top-sentinel]';
export const FOOTER_SELECTOR = 'body > footer';
/** The page must be taller than this many viewports for the button to exist. */
export const LONG_PAGE = 2;
/** Show the button once scrolled this many viewports down. */
export const SHOW_AFTER = 1.5;
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function isLongPage(documentHeight: number, viewportHeight: number): boolean {
  return viewportHeight > 0 && documentHeight > LONG_PAGE * viewportHeight;
}

export interface ScrollState {
  long: boolean;
  /** Scrolled past SHOW_AFTER viewports (the sentinel has left the grown root). */
  scrolledDown: boolean;
  footerInView: boolean;
}

/** 'absent': `hidden`, not rendered at all. 'hidden': rendered, faded out and inert. 'visible'. */
export type ButtonState = 'absent' | 'hidden' | 'visible';

export function buttonState({ long, scrolledDown, footerInView }: ScrollState): ButtonState {
  if (!long) return 'absent';
  return scrolledDown && !footerInView ? 'visible' : 'hidden';
}

export function applyButtonState(button: HTMLElement, state: ButtonState): void {
  button.hidden = state === 'absent';
  button.toggleAttribute('inert', state !== 'visible');
  button.toggleAttribute('data-visible', state === 'visible');
}

/** Scrolls to the top (instantly under reduced motion) and moves focus to <main>, so keyboard and screen-reader users land there too. */
export function backToTop(win: Window): void {
  const doc = win.document;
  const reduced = win.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  // Focus first: the button is about to fade out and go inert, which would drop focus to <body>.
  // main has tabindex="-1" and no focus outline, so there's no ring; preventScroll leaves the scroll to scrollTo.
  doc.querySelector<HTMLElement>(MAIN_SELECTOR)?.focus({ preventScroll: true });
  win.scrollTo({ top: 0, left: 0, behavior: reduced ? 'auto' : 'smooth' });
}

/** Sets the button up for the current page. Returns a cleanup that disconnects the observers. */
export function setUpBackToTop(button: HTMLElement, win: Window = window): () => void {
  const doc = win.document;
  const sentinel = doc.querySelector<HTMLElement>(SENTINEL_SELECTOR);
  const footer = doc.querySelector<HTMLElement>(FOOTER_SELECTOR);
  const state: ScrollState = { long: false, scrolledDown: false, footerInView: false };
  const update = () => {
    state.long = isLongPage(doc.documentElement.scrollHeight, win.innerHeight);
    applyButtonState(button, buttonState(state));
  };

  const observers: IntersectionObserver[] = [];
  // Missing in very old browsers: then the button just stays hidden, and the footer link is there.
  const Observer = (win as Window & { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
  if (sentinel && Observer) {
    const top = new Observer(
      (entries) => {
        const last = entries[entries.length - 1];
        if (!last) return;
        state.scrolledDown = !last.isIntersecting;
        update();
      },
      { rootMargin: `${SHOW_AFTER * 100}% 0px 0px 0px` },
    );
    top.observe(sentinel);
    observers.push(top);
  }
  if (footer && Observer) {
    const foot = new Observer((entries) => {
      const last = entries[entries.length - 1];
      if (!last) return;
      state.footerInView = last.isIntersecting;
      update();
    });
    foot.observe(footer);
    observers.push(foot);
  }

  const onClick = () => backToTop(win);
  // The page can get longer or shorter when the viewport changes (rotation, window resize).
  const onResize = () => update();
  button.addEventListener('click', onClick);
  win.addEventListener('resize', onResize, { passive: true });
  update();

  return () => {
    for (const o of observers) o.disconnect();
    button.removeEventListener('click', onClick);
    win.removeEventListener('resize', onResize);
    applyButtonState(button, 'absent');
  };
}

/** Runs on every page under the ClientRouter: set up on each page, torn down before each swap. */
export function initBackToTop(win: Window = window): () => void {
  return onPage<HTMLElement>(BUTTON_SELECTOR, (button) => setUpBackToTop(button, win), win.document);
}
