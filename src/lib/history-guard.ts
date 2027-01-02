/**
 * Lets page code claim a `popstate` before Astro's ClientRouter sees it.
 *
 * The maximised photo view adds `?photo=<file>` history entries on its own page. Moving between them
 * (Back closes the view, Forward reopens it) must not reach the router, which would otherwise fetch
 * and swap the same page. A capture listener doesn't help: Chromium runs a window's popstate
 * listeners in the order they were added, capture or not. So this listener has to be added before
 * the router's: BaseLayout loads this module in <head>, ahead of <ClientRouter />, and module
 * scripts run in document order.
 *
 * On each popstate it dispatches a cancelable `history:claim` event on the document. A listener that
 * owns the move calls `preventDefault()`, and the popstate then stops there. Idempotent, so the
 * photo view can call it too (it then also works on a page without the layout's script).
 */
export const CLAIM_EVENT = 'history:claim';

const INSTALLED = Symbol.for('portfolio.historyGuard');

export interface ClaimDetail {
  state: unknown;
}

export function installPopStateGuard(win: Window = window): void {
  const host = win as Window & { [INSTALLED]?: true };
  if (host[INSTALLED]) return;
  host[INSTALLED] = true;
  win.addEventListener('popstate', (event) => {
    const claim = new CustomEvent<ClaimDetail>(CLAIM_EVENT, { cancelable: true, detail: { state: event.state } });
    if (!win.document.dispatchEvent(claim)) event.stopImmediatePropagation();
  });
}
