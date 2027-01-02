/**
 * The small script gig and series pages ship for the maximised view. It loads the view itself
 * (photo-viewer.ts) with a dynamic `import()` on the first interaction with a photo, or straight
 * away when the URL has `?photo=<file>`, so pages stay light until someone opens a photo.
 *
 * Without JavaScript nothing here runs and a photo link opens the raw WebP (build spec §7).
 *
 * History: the view claims its own popstates (into, out of and between `?photo=` entries on this
 * page) through history-guard.ts, which runs before Astro's ClientRouter, so Back closes the dialog
 * without a router navigation. Every other popstate goes on to the router (or the browser) untouched.
 */
import { CLAIM_EVENT, installPopStateGuard } from './history-guard';
import { isPlainClick, photoParam, samePhotoPage } from './photo-url';
import type { PhotoViewer, ViewerDeps } from './photo-viewer';

type ViewerModule = { createPhotoViewer: typeof import('./photo-viewer').createPhotoViewer };

export interface BootOptions {
  win?: Window;
  /** Loads the view module; a dynamic import by default. Tests pass the module itself. */
  load?: () => Promise<ViewerModule>;
  deps?: ViewerDeps;
}

export function initPhotoView(root: HTMLElement, options: BootOptions = {}): () => void {
  const doc = root.ownerDocument;
  const win = options.win ?? doc.defaultView!;
  const dialog = doc.querySelector<HTMLDialogElement>('dialog[data-photo-viewer]');
  if (!dialog || typeof dialog.showModal !== 'function') return () => {};
  const load = options.load ?? (() => import('./photo-viewer'));
  const pageHref = win.location.href;

  let viewer: PhotoViewer | undefined;
  let loading: Promise<PhotoViewer> | undefined;
  let stopped = false;
  const get = () =>
    (loading ??= load().then((mod) => {
      viewer = mod.createPhotoViewer(root, dialog, options.deps);
      if (stopped) viewer.destroy();
      return viewer;
    }));

  const linkFrom = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLAnchorElement>('a[data-photo]') : null;

  const onClick = (event: MouseEvent) => {
    const link = linkFrom(event.target);
    if (!link || !root.contains(link) || !isPlainClick(event)) return;
    const index = Number(link.dataset.photoIndex);
    if (!Number.isInteger(index)) return;
    event.preventDefault();
    void get().then((v) => {
      if (!stopped) v.open(index, 'push');
    });
  };
  // Start fetching the view as soon as a photo is touched or focused, so the click rarely waits.
  const warm = (event: Event) => {
    if (linkFrom(event.target)) void get();
  };

  // A popstate, via the guard: claim it (preventDefault) when it's a move between this page's entries.
  const onClaim = (event: Event) => {
    const href = win.location.href;
    if (!samePhotoPage(href, pageHref)) return;
    if (viewer) {
      if (viewer.handlePop(href)) event.preventDefault();
    } else if (photoParam(href)) {
      event.preventDefault();
      void get().then((v) => {
        if (!stopped) v.sync(win.location.href);
      });
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', warm, { passive: true });
  root.addEventListener('focusin', warm);
  installPopStateGuard(win);
  doc.addEventListener(CLAIM_EVENT, onClaim);

  // A shared link (?photo=<file>) opens that photo on load.
  if (photoParam(pageHref)) {
    void get().then((v) => {
      if (!stopped) v.sync(win.location.href);
    });
  }

  return () => {
    stopped = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerdown', warm);
    root.removeEventListener('focusin', warm);
    doc.removeEventListener(CLAIM_EVENT, onClaim);
    viewer?.destroy();
  };
}
