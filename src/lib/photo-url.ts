/**
 * The maximised view's URL state, `?photo=<file>` (build spec §7), and the click test. Kept apart from
 * photo-view.ts because the page's small boot script needs only these, and the rest loads on demand.
 */

/** The query parameter holding the open photo's file name. */
export const PHOTO_PARAM = 'photo';

/** The `?photo=` file in a URL, or null when it's missing or empty. */
export function photoParam(url: URL | string): string | null {
  const value = new URL(url).searchParams.get(PHOTO_PARAM);
  return value ? value : null;
}

/** The URL with `?photo=<file>` set (other parameters and the hash kept), as a path + query + hash. */
export function withPhoto(url: URL | string, file: string): string {
  const next = new URL(url);
  next.searchParams.set(PHOTO_PARAM, file);
  return relative(next);
}

/** The URL with `?photo=` removed, as a path + query + hash. */
export function withoutPhoto(url: URL | string): string {
  const next = new URL(url);
  next.searchParams.delete(PHOTO_PARAM);
  return relative(next);
}

function relative(url: URL): string {
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Whether two URLs are the same page apart from `?photo=`: the history entries the view creates and
 * leaves. A `popstate` between such entries belongs to the view, not to the router.
 */
export function samePhotoPage(a: URL | string, b: URL | string): boolean {
  const x = new URL(a);
  const y = new URL(b);
  return x.origin === y.origin && withoutPhoto(x).split('#')[0] === withoutPhoto(y).split('#')[0];
}

/** A plain primary click: no modifier keys, so Cmd/Ctrl/Shift/middle-click still open the raw file. */
export function isPlainClick(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
