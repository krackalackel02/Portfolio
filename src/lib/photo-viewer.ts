/**
 * The maximised photo view (build spec §7, §11): a native `<dialog>` opened with `showModal()`, so the
 * browser traps focus and makes the page behind it inert. Loaded on first interaction by
 * photo-view-boot.ts, so gig pages ship only the small boot script.
 *
 * - The photo shows at once from what the grid already loaded (or else the blurred placeholder), then the
 *   size that fits the screen (`srcset` + a `sizes` of the drawn width) replaces it once decoded.
 *   The previous and next photos are preloaded the same way.
 * - URL state: `?photo=<file>`. Opening from a click pushes an entry and moving between photos
 *   replaces it, both with the current `history.state` passed along, so Astro's ClientRouter keeps
 *   its index on them (it ignores null-state entries). Closing goes back (or, for a deep link,
 *   replaces the entry). The boot script hands this module its own popstates (`sync`).
 * - Keys: ←/→ move, Escape closes (the dialog does that), and with `shortcuts` on, i/d/s/? toggle
 *   the info, download, share and show the key list. Touch: swipe left/right to move, down to close.
 * - Opening dispatches the photo-open music event with the page's artist music (readPageMusic).
 * Side effects (share, clipboard, music) are injectable for the DOM tests.
 */
import { dispatchMusicEvent, readPageMusic } from '../music/player';
import {
  announceText,
  cameraLine,
  classifySwipe,
  containedWidth,
  counterText,
  indexOfFile,
  readPhotoLink,
  shortcutFor,
  stepIndex,
  type PhotoData,
} from './photo-view';
import { photoParam, withoutPhoto, withPhoto } from './photo-url';
import { specsLine } from './specs';

export const VIEWER_STRINGS = {
  linkCopied: 'Link copied',
  copyFailed: "Couldn't copy the link",
  shared: 'Shared',
} as const;

export interface ViewerDeps {
  win?: Window;
  /** Web Share API; defaults to `navigator.share` when present. */
  share?: ((data: ShareData) => Promise<void>) | null;
  /** Clipboard write; defaults to `navigator.clipboard.writeText`. */
  copy?: ((text: string) => Promise<void>) | null;
  /** Called on open with the page's artist music; defaults to dispatching the music event. */
  onOpen?: (doc: Document) => void;
  /** How long the share status stays, in ms. */
  statusMs?: number;
}

export interface PhotoViewer {
  /** Opens (or moves to) the photo at `index`. `push` adds a history entry; `replace` rewrites it. */
  open(index: number, history?: 'push' | 'replace'): void;
  /** Brings the view in line with a URL after a history move: opens, moves or closes. */
  sync(href: string): void;
  /**
   * A popstate on this page: syncs and returns true when the move is the view's own (into, out of
   * or between photo entries, or the Back that closing sent), so the caller stops it reaching the router.
   */
  handlePop(href: string): boolean;
  close(): void;
  readonly isOpen: boolean;
  readonly index: number;
  destroy(): void;
}

function defaultOnOpen(doc: Document): void {
  const page = readPageMusic(doc);
  if (!page) return;
  dispatchMusicEvent(doc, {
    type: 'photo-open',
    artist: page.artist,
    ...(page.title ? { title: page.title } : {}),
    ...(page.music ? { music: page.music } : {}),
  });
}

export function createPhotoViewer(root: HTMLElement, dialog: HTMLDialogElement, deps: ViewerDeps = {}): PhotoViewer {
  const doc = dialog.ownerDocument;
  const win = deps.win ?? doc.defaultView!;
  const nav = win.navigator;
  const share = deps.share === undefined ? (nav.share ? (data: ShareData) => nav.share(data) : null) : deps.share;
  const copy =
    deps.copy === undefined
      ? nav.clipboard?.writeText
        ? (text: string) => nav.clipboard.writeText(text)
        : null
      : deps.copy;
  const onOpen = deps.onOpen ?? defaultOnOpen;
  const statusMs = deps.statusMs ?? 4000;
  const shortcuts = dialog.dataset.shortcuts === 'true';

  const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-photo]')];
  const photos = links.map(readPhotoLink);
  const files = photos.map((p) => p?.file ?? '');
  const count = links.length;

  const q = <T extends Element>(name: string) => dialog.querySelector<T>(`[data-pv-${name}]`);
  const el = {
    counter: q<HTMLElement>('counter'),
    frame: q<HTMLElement>('frame'),
    stage: q<HTMLElement>('stage'),
    image: doc.createElement('img'),
    placeholder: doc.createElement('img'),
    prev: q<HTMLButtonElement>('prev'),
    next: q<HTMLButtonElement>('next'),
    close: q<HTMLButtonElement>('close'),
    info: q<HTMLElement>('info'),
    caption: q<HTMLElement>('caption'),
    specs: q<HTMLElement>('specs'),
    camera: q<HTMLElement>('camera'),
    download: q<HTMLAnchorElement>('download'),
    share: q<HTMLButtonElement>('share'),
    status: q<HTMLElement>('status'),
    live: q<HTMLElement>('live'),
    help: q<HTMLElement>('help'),
  };

  // The photo, and under it the blurred placeholder while the photo loads.
  el.placeholder.className = 'pv-placeholder';
  el.placeholder.alt = '';
  el.placeholder.setAttribute('aria-hidden', 'true');
  el.placeholder.dataset.pvPlaceholder = '';
  el.image.className = 'pv-image';
  el.image.alt = '';
  el.image.decoding = 'async';
  el.image.dataset.pvImage = '';
  el.placeholder.hidden = el.image.hidden = true;
  el.frame?.replaceChildren(el.placeholder, el.image);

  let current = -1;
  /** The open entry was pushed by the view, so closing goes back to the page's own entry. */
  let pushed = false;
  /** The dialog is closing because of a history move, so the URL is already right. */
  let closingFromHistory = false;
  /** Closing sent `history.back()`; the popstate it causes is the view's. */
  let awaitingBack = false;
  let loadToken = 0;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const preloads = new Map<number, HTMLImageElement>();

  const setText = (node: HTMLElement | null, text: string | undefined) => {
    if (!node) return;
    node.textContent = text ?? '';
    node.hidden = !text;
  };

  const drawnSizes = (photo: PhotoData) => {
    const rect = el.stage?.getBoundingClientRect();
    const box = rect && rect.width > 0 ? rect : { width: win.innerWidth, height: win.innerHeight };
    return `${containedWidth(box, photo)}px`;
  };

  /** An off-screen image fetching the size that fits the screen (the browser picks from srcset). */
  const fetchFit = (photo: PhotoData) => {
    const img = doc.createElement('img');
    img.decoding = 'async';
    if (photo.srcset) {
      img.sizes = drawnSizes(photo);
      img.srcset = photo.srcset;
    }
    img.src = photo.full;
    return img;
  };

  /** Loads and decodes the size that fits the screen; resolves with its URL, or null if it failed. */
  const loadFull = (photo: PhotoData): Promise<string | null> => {
    const img = fetchFit(photo);
    const done = () => img.currentSrc || img.src;
    if (typeof img.decode === 'function') return img.decode().then(done, () => null);
    return new Promise((resolve) => {
      img.onload = () => resolve(done());
      img.onerror = () => resolve(null);
    });
  };

  const preload = (index: number | null) => {
    if (index === null || preloads.has(index) || !photos[index]) return;
    preloads.set(index, fetchFit(photos[index]));
  };

  const setHistory = (mode: 'push' | 'replace', href: string) => {
    // Pass the router's state along: Astro's ClientRouter ignores null-state entries.
    if (mode === 'push') win.history.pushState(win.history.state, '', href);
    else win.history.replaceState(win.history.state, '', href);
  };

  const show = (index: number) => {
    const photo = photos[index];
    const link = links[index];
    if (!photo || !link) return;
    current = index;
    const token = ++loadToken;

    // Show what the grid already has straight away, then swap in the size for this screen.
    const grid = link.querySelector<HTMLImageElement>('img[srcset]');
    const ready = grid && grid.complete && grid.naturalWidth > 0 ? grid.currentSrc || grid.src : '';
    el.image.removeAttribute('srcset');
    el.image.width = photo.width;
    el.image.height = photo.height;
    el.image.alt = photo.alt;
    if (ready) el.image.src = ready;
    else el.image.removeAttribute('src');
    el.image.hidden = !ready;
    // The blurred placeholder only fills in while there's no real image yet.
    if (el.placeholder) {
      if (photo.placeholder && !ready) el.placeholder.src = photo.placeholder;
      el.placeholder.hidden = !photo.placeholder || !!ready;
    }
    void loadFull(photo).then((src) => {
      if (token !== loadToken || !src) return;
      el.image.src = src;
      el.image.hidden = false;
      if (el.placeholder) el.placeholder.hidden = true;
    });

    setText(el.caption, photo.caption);
    setText(el.specs, specsLine(photo.specs) ?? photo.specsLine);
    setText(el.camera, cameraLine(photo.specs));
    if (el.counter) el.counter.textContent = counterText(index, count);
    if (el.live) el.live.textContent = announceText(index, count);
    dialog.setAttribute('aria-label', photo.caption || photo.alt || announceText(index, count));

    const atStart = stepIndex(index, -1, count) === null;
    const atEnd = stepIndex(index, 1, count) === null;
    el.prev?.setAttribute('aria-disabled', String(atStart));
    el.next?.setAttribute('aria-disabled', String(atEnd));
    if (el.download) {
      el.download.hidden = !photo.download;
      if (photo.download) el.download.href = photo.download;
      else el.download.removeAttribute('href');
    }
    preload(stepIndex(index, 1, count));
    preload(stepIndex(index, -1, count));
  };

  const open = (index: number, history?: 'push' | 'replace') => {
    if (!photos[index]) return;
    const wasOpen = dialog.open;
    if (!wasOpen) {
      dialog.showModal();
      onOpen(doc);
    }
    show(index);
    if (history) {
      const href = withPhoto(win.location.href, photos[index]!.file);
      // Moving inside an open view never adds entries; only opening does.
      const mode = wasOpen ? 'replace' : history;
      setHistory(mode, href);
      if (!wasOpen) pushed = mode === 'push';
    }
  };

  const move = (delta: number) => {
    const next = stepIndex(current, delta, count);
    if (next !== null) open(next, 'replace');
  };

  const setStatus = (text: string) => {
    if (!el.status) return;
    el.status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (el.status) el.status.textContent = '';
    }, statusMs);
  };

  const shareCurrent = async () => {
    const photo = photos[current];
    if (!photo) return;
    const url = new URL(withPhoto(win.location.href, photo.file), win.location.href).href;
    if (share) {
      try {
        await share({ title: doc.title, url });
        return;
      } catch (error) {
        // The visitor closed the share sheet: nothing to report.
        if ((error as DOMException)?.name === 'AbortError') return;
      }
    }
    try {
      if (!copy) throw new Error('no clipboard');
      await copy(url);
      setStatus(VIEWER_STRINGS.linkCopied);
    } catch {
      setStatus(VIEWER_STRINGS.copyFailed);
    }
  };

  const toggle = (node: HTMLElement | null) => {
    if (node) node.hidden = !node.hidden;
  };

  const onKey = (event: KeyboardEvent) => {
    const action = shortcutFor(event, shortcuts);
    if (!action) return;
    event.preventDefault();
    if (action === 'prev') move(-1);
    else if (action === 'next') move(1);
    else if (action === 'info') toggle(el.info);
    else if (action === 'help') toggle(el.help);
    else if (action === 'download') {
      if (el.download && !el.download.hidden) el.download.click();
    } else if (action === 'share' && el.share) void shareCurrent();
  };

  const onClosed = () => {
    clearTimeout(statusTimer);
    if (el.status) el.status.textContent = '';
    if (el.help) el.help.hidden = true;
    const link = links[current];
    if (!closingFromHistory && photoParam(win.location.href)) {
      if (pushed) {
        awaitingBack = true;
        win.history.back();
      } else setHistory('replace', withoutPhoto(win.location.href));
    }
    closingFromHistory = false;
    pushed = false;
    loadToken++;
    // Back to the photo on the page: the one that opened the view, or the one the visitor moved to.
    link?.focus();
  };

  // Swipes on touch and pen (pointer events). The frame follows the finger along the swipe's axis.
  let drag: { id: number; x: number; y: number; t: number } | null = null;
  const resetFrame = () => {
    if (!el.frame) return;
    el.frame.classList.remove('is-dragging');
    el.frame.style.transform = '';
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    if (drag) {
      // A second finger (a pinch): not a swipe.
      drag = null;
      resetFrame();
      return;
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp };
    el.stage?.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id || !el.frame) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    el.frame.classList.add('is-dragging');
    el.frame.style.transform =
      Math.abs(dx) >= Math.abs(dy) ? `translateX(${dx}px)` : `translateY(${Math.max(0, dy)}px)`;
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    const swipe = classifySwipe({
      dx: event.clientX - drag.x,
      dy: event.clientY - drag.y,
      dt: event.timeStamp - drag.t,
    });
    drag = null;
    resetFrame();
    if (swipe === 'next') move(1);
    else if (swipe === 'prev') move(-1);
    else if (swipe === 'close') dialog.close();
  };
  const onPointerCancel = () => {
    drag = null;
    resetFrame();
  };

  const onPrev = () => move(-1);
  const onNext = () => move(1);
  const onClose = () => dialog.close();
  const onShare = () => void shareCurrent();

  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('close', onClosed);
  el.prev?.addEventListener('click', onPrev);
  el.next?.addEventListener('click', onNext);
  el.close?.addEventListener('click', onClose);
  el.share?.addEventListener('click', onShare);
  el.stage?.addEventListener('pointerdown', onPointerDown);
  el.stage?.addEventListener('pointermove', onPointerMove);
  el.stage?.addEventListener('pointerup', onPointerUp);
  el.stage?.addEventListener('pointercancel', onPointerCancel);

  const sync = (href: string) => {
    const index = indexOfFile(files, photoParam(href));
    if (index !== null) {
      if (!dialog.open) open(index);
      else show(index);
    } else if (dialog.open) {
      closingFromHistory = true;
      dialog.close();
    }
  };

  return {
    open,
    sync,
    handlePop(href: string) {
      if (awaitingBack) {
        awaitingBack = false;
        sync(href);
        return true;
      }
      if (!photoParam(href) && !dialog.open) return false;
      const opening = !dialog.open;
      sync(href);
      // Forward into a photo entry: the page's own entry is behind it, so closing can go back.
      if (opening && dialog.open) pushed = true;
      return true;
    },
    close: () => dialog.close(),
    get isOpen() {
      return dialog.open;
    },
    get index() {
      return current;
    },
    destroy() {
      dialog.removeEventListener('keydown', onKey);
      dialog.removeEventListener('close', onClosed);
      el.prev?.removeEventListener('click', onPrev);
      el.next?.removeEventListener('click', onNext);
      el.close?.removeEventListener('click', onClose);
      el.share?.removeEventListener('click', onShare);
      el.stage?.removeEventListener('pointerdown', onPointerDown);
      el.stage?.removeEventListener('pointermove', onPointerMove);
      el.stage?.removeEventListener('pointerup', onPointerUp);
      el.stage?.removeEventListener('pointercancel', onPointerCancel);
      clearTimeout(statusTimer);
      // Leaving the page (a router swap): close without touching history.
      if (dialog.open) dialog.close();
      loadToken++;
    },
  };
}
