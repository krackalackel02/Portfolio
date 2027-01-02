/**
 * The maximised photo view (build spec §7, §11): a native `<dialog>` opened with `showModal()`, so the
 * browser traps focus and makes the page behind it inert. Loaded on first interaction by
 * photo-view-boot.ts, so pages ship only the small boot script.
 *
 * - The photos are the visible `a[data-photo]` links in the root, in page order, read when the view
 *   opens. On /gallery a filter therefore limits previous/next to the filtered photos.
 * - The photo shows at once from what the grid already loaded (or else the blurred placeholder), then
 *   the size that fits the screen (`srcset` + a `sizes` of the drawn width) replaces it once decoded.
 *   The previous and next photos are preloaded the same way.
 * - A landscape photo on a portrait screen turns sideways to fill it (CSS rotation, `is-rotated`).
 *   Where the Screen Orientation API can lock landscape (Android Chrome, in fullscreen), that's used
 *   instead. A "rotate" toggle switches back to the fitted view; the choice lasts the visit.
 * - The info card (title, date · venue, caption, settings, the gig link, download, share) opens and
 *   closes with its button or `i`. It starts closed on phones and open on larger screens, then
 *   follows the visitor's choice for the visit.
 * - URL state: `?photo=<key>` (photoKey). Opening from a click pushes an entry and moving between
 *   photos replaces it, both with the current `history.state` passed along, so Astro's ClientRouter
 *   keeps its index on them. Closing goes back (or, for a deep link, replaces the entry). The boot
 *   script hands this module its own popstates (`handlePop`).
 * - Keys: ←/→ move, Escape closes (the dialog does that), and with `shortcuts` on, i/d/s/? toggle the
 *   info, download, share and show the key list. Touch: swipe left/right to move, down to close, in
 *   the photo's own frame when it's turned sideways.
 * - Opening dispatches the photo-open music event with the page's artist music (readPageMusic).
 * Side effects (share, clipboard, storage, orientation lock, music) are injectable for the DOM tests.
 */
import { dispatchMusicEvent, readPageMusic } from '../music/player';
import { galleryHref } from './gallery';
import { photoParam, withoutPhoto, withPhoto } from './photo-url';
import {
  announceText,
  cameraLine,
  classifySwipe,
  containedWidth,
  counterText,
  dragOffset,
  lockAxis,
  parsePrefs,
  photoKey,
  PREFS_KEY,
  readPhotoLink,
  shortcutFor,
  shouldRotate,
  stepIndex,
  toPhotoFrame,
  type PhotoData,
  type ViewPrefs,
} from './photo-view';
import { specsLine } from './specs';

export const VIEWER_STRINGS = {
  linkCopied: 'Link copied',
  copyFailed: "Couldn't copy the link",
} as const;

/** Locks the screen to landscape; resolves true when it did. `unlock` undoes it. */
export interface OrientationLock {
  lock(target: HTMLElement): Promise<boolean>;
  unlock(): void;
}

export interface ViewerDeps {
  win?: Window;
  /** Web Share API; defaults to `navigator.share` when present. */
  share?: ((data: ShareData) => Promise<void>) | null;
  /** Clipboard write; defaults to `navigator.clipboard.writeText`. */
  copy?: ((text: string) => Promise<void>) | null;
  /** Called on open with the page's artist music; defaults to dispatching the music event. */
  onOpen?: (doc: Document) => void;
  /** Where the view's choices live for the visit; defaults to sessionStorage. */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** Orientation lock; defaults to the Screen Orientation API in fullscreen, on touch screens. */
  orientation?: OrientationLock | null;
  /** Whether the screen is phone-sized (the info card starts closed); defaults to a media query. */
  isSmall?: () => boolean;
  /** Whether a link is visible (in the current filter); defaults to `checkVisibility()` or `[hidden]`. */
  isVisible?: (link: HTMLAnchorElement) => boolean;
  /** How long the share status stays, in ms. */
  statusMs?: number;
  /** Whether to skip the slide between photos; defaults to `prefers-reduced-motion` (true without matchMedia). */
  reducedMotion?: () => boolean;
}

export interface PhotoViewer {
  /** Opens (or moves to) this photo. `push` adds a history entry; `replace` rewrites it. */
  open(link: HTMLAnchorElement, history?: 'push' | 'replace'): void;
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

interface Entry {
  link: HTMLAnchorElement;
  photo: PhotoData;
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

function defaultVisible(link: HTMLAnchorElement): boolean {
  const check = (link as HTMLAnchorElement & { checkVisibility?: () => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(link);
  return !link.closest('[hidden]');
}

/** The Screen Orientation API, only where it can work: a touch screen, with fullscreen available. */
function defaultOrientation(win: Window): OrientationLock | null {
  const orientation = win.screen?.orientation as
    (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  const doc = win.document;
  if (!orientation || typeof orientation.lock !== 'function' || !doc.fullscreenEnabled) return null;
  if (!win.matchMedia?.('(pointer: coarse)').matches) return null;
  let failed = false;
  let entered = false;
  const leave = () => {
    if (entered && doc.fullscreenElement) void doc.exitFullscreen().catch(() => {});
    entered = false;
  };
  return {
    async lock(target) {
      if (failed) return false;
      try {
        if (!doc.fullscreenElement) {
          await target.requestFullscreen({ navigationUI: 'hide' });
          entered = true;
        }
        // Some browsers never settle the lock promise; give up after a second.
        await Promise.race([
          orientation.lock!('landscape'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000)),
        ]);
        return true;
      } catch {
        // Not allowed here (most browsers outside Android): the CSS rotation takes over from now on.
        failed = true;
        leave();
        return false;
      }
    },
    unlock() {
      try {
        orientation.unlock();
      } catch {
        // Nothing was locked.
      }
      leave();
    },
  };
}

function defaultStorage(win: Window): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return win.sessionStorage;
  } catch {
    return null;
  }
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
  const storage = deps.storage === undefined ? defaultStorage(win) : deps.storage;
  const orientation = deps.orientation === undefined ? defaultOrientation(win) : deps.orientation;
  const isSmall = deps.isSmall ?? (() => !!win.matchMedia?.('(max-width: 47.99rem)').matches);
  const isVisible = deps.isVisible ?? defaultVisible;
  const statusMs = deps.statusMs ?? 4000;
  const reducedMotion =
    deps.reducedMotion ?? (() => !win.matchMedia || win.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const shortcuts = dialog.dataset.shortcuts === 'true';
  // A gig page names its one R2 folder on the root; a mixed page (/gallery) doesn't, so keys name the gig.
  const qualified = !root.dataset.slug;

  const q = <T extends Element>(name: string) => dialog.querySelector<T>(`[data-pv-${name}]`);
  const el = {
    counter: q<HTMLElement>('counter'),
    frame: q<HTMLElement>('frame'),
    stage: q<HTMLElement>('stage'),
    image: doc.createElement('img'),
    placeholder: doc.createElement('img'),
    peek: doc.createElement('img'),
    prev: q<HTMLButtonElement>('prev'),
    next: q<HTMLButtonElement>('next'),
    close: q<HTMLButtonElement>('close'),
    rotate: q<HTMLButtonElement>('rotate'),
    toggle: q<HTMLButtonElement>('toggle'),
    info: q<HTMLElement>('info'),
    title: q<HTMLElement>('title'),
    meta: q<HTMLElement>('meta'),
    caption: q<HTMLElement>('caption'),
    specs: q<HTMLElement>('specs'),
    camera: q<HTMLElement>('camera'),
    gig: q<HTMLAnchorElement>('gig'),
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
  // The neighbouring photo, beside the current one while a sideways drag or slide is under way.
  el.peek.className = 'pv-image pv-peek';
  el.peek.alt = '';
  el.peek.setAttribute('aria-hidden', 'true');
  el.peek.decoding = 'async';
  el.peek.dataset.pvPeek = '';
  el.placeholder.hidden = el.image.hidden = el.peek.hidden = true;
  el.frame?.replaceChildren(el.placeholder, el.image, el.peek);

  let prefs: ViewPrefs = parsePrefs(safeGet());
  let entries: Entry[] = [];
  let current = -1;
  /** The open entry was pushed by the view, so closing goes back to the page's own entry. */
  let pushed = false;
  /** The dialog is closing because of a history move, so the URL is already right. */
  let closingFromHistory = false;
  /** Closing sent `history.back()`; the popstate it causes is the view's. */
  let awaitingBack = false;
  let locked = false;
  let locking = false;
  let loadToken = 0;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const preloads = new Map<string, HTMLImageElement>();

  function safeGet(): string | null {
    try {
      return storage?.getItem(PREFS_KEY) ?? null;
    } catch {
      return null;
    }
  }
  const savePrefs = (next: Partial<ViewPrefs>) => {
    prefs = { ...prefs, ...next };
    try {
      storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Storage is blocked: the choice lasts until the page changes.
    }
  };

  /** The photos in the view: the visible links, in page order. */
  const collect = (): Entry[] =>
    [...root.querySelectorAll<HTMLAnchorElement>('a[data-photo]')].flatMap((link) => {
      if (!isVisible(link)) return [];
      const photo = readPhotoLink(link);
      return photo ? [{ link, photo }] : [];
    });

  const keyOf = (photo: PhotoData) => photoKey(photo, qualified);

  const setText = (node: HTMLElement | null, text: string | undefined) => {
    if (!node) return;
    node.textContent = text ?? '';
    node.hidden = !text;
  };

  const viewport = () => ({ width: win.innerWidth, height: win.innerHeight });
  const rotated = () => dialog.classList.contains('is-rotated');

  /** The box the photo is drawn in: the stage, or the screen turned sideways. */
  const drawnSizes = (photo: PhotoData) => {
    const vp = viewport();
    if (shouldRotate(vp, photo, prefs.rotate) && !locked) {
      return `${containedWidth({ width: vp.height, height: vp.width }, photo)}px`;
    }
    const rect = el.stage?.getBoundingClientRect();
    const box = rect && rect.width > 0 ? rect : vp;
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
    const entry = index === null ? undefined : entries[index];
    if (!entry || preloads.has(keyOf(entry.photo))) return;
    preloads.set(keyOf(entry.photo), fetchFit(entry.photo));
  };

  const setHistory = (mode: 'push' | 'replace', href: string) => {
    // Pass the router's state along: Astro's ClientRouter ignores null-state entries.
    if (mode === 'push') win.history.pushState(win.history.state, '', href);
    else win.history.replaceState(win.history.state, '', href);
  };

  /** Turns the photo sideways (or locks the screen to landscape) when it's landscape on a portrait screen. */
  const layout = () => {
    const photo = entries[current]?.photo;
    if (!photo) return;
    const vp = viewport();
    const sideways = photo.width > photo.height && (vp.height > vp.width || locked);
    if (el.rotate) {
      el.rotate.hidden = !sideways;
      el.rotate.setAttribute('aria-pressed', String(prefs.rotate));
    }
    const wanted = shouldRotate(vp, photo, prefs.rotate);
    if (wanted && orientation && !locked && !locking) {
      // One try at a time; a refusal is remembered by the lock, so the CSS rotation stays.
      locking = true;
      void orientation.lock(dialog).then((ok) => {
        locking = false;
        if (!ok || !dialog.open) return;
        locked = true;
        layout();
      });
    } else if (locked && !(prefs.rotate && photo.width > photo.height)) {
      orientation?.unlock();
      locked = false;
    }
    dialog.classList.toggle('is-rotated', wanted && !locked);
  };

  const setInfo = (open: boolean) => {
    if (el.info) el.info.hidden = !open;
    el.toggle?.setAttribute('aria-expanded', String(open));
  };

  const show = (index: number) => {
    const entry = entries[index];
    if (!entry) return;
    const { link, photo } = entry;
    current = index;
    const count = entries.length;
    const token = ++loadToken;
    layout();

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
    if (photo.placeholder && !ready) el.placeholder.src = photo.placeholder;
    el.placeholder.hidden = !photo.placeholder || !!ready;
    void loadFull(photo).then((src) => {
      if (token !== loadToken || !src) return;
      el.image.src = src;
      el.image.hidden = false;
      el.placeholder.hidden = true;
    });

    setText(el.title, photo.title ?? root.dataset.title);
    setText(el.meta, photo.meta ?? root.dataset.meta);
    setText(el.caption, photo.caption);
    setText(el.specs, specsLine(photo.specs) ?? photo.specsLine);
    setText(el.camera, cameraLine(photo.specs));
    if (el.gig) el.gig.href = galleryHref(photo.gig ?? photo.slug);
    if (el.counter) el.counter.textContent = counterText(index, count);
    if (el.live) el.live.textContent = announceText(index, count);
    dialog.setAttribute('aria-label', photo.caption || photo.alt || announceText(index, count));

    el.prev?.setAttribute('aria-disabled', String(stepIndex(index, -1, count) === null));
    el.next?.setAttribute('aria-disabled', String(stepIndex(index, 1, count) === null));
    if (el.download) {
      el.download.hidden = !photo.download;
      if (photo.download) el.download.href = photo.download;
      else el.download.removeAttribute('href');
    }
    preload(stepIndex(index, 1, count));
    preload(stepIndex(index, -1, count));
  };

  const openAt = (index: number, history?: 'push' | 'replace') => {
    const entry = entries[index];
    if (!entry) return;
    const wasOpen = dialog.open;
    if (!wasOpen) {
      setInfo(prefs.info ?? !isSmall());
      dialog.showModal();
      onOpen(doc);
    }
    show(index);
    if (history) {
      const href = withPhoto(win.location.href, keyOf(entry.photo));
      // Moving inside an open view never adds entries; only opening does.
      const mode = wasOpen ? 'replace' : history;
      setHistory(mode, href);
      if (!wasOpen) pushed = mode === 'push';
    }
  };

  const open = (link: HTMLAnchorElement, history?: 'push' | 'replace') => {
    if (!dialog.open) entries = collect();
    let index = entries.findIndex((entry) => entry.link === link);
    if (index === -1) {
      // A photo outside the current set (e.g. hidden by a filter since): read the set again.
      entries = collect();
      index = entries.findIndex((entry) => entry.link === link);
    }
    if (index !== -1) openAt(index, history);
  };

  const go = (delta: number) => {
    const next = stepIndex(current, delta, entries.length);
    if (next !== null) openAt(next, 'replace');
  };
  /** A button or key press: finishes any slide first, then moves at once. */
  const move = (delta: number) => {
    if (slideTimer !== undefined) finishSlide();
    go(delta);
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
    const photo = entries[current]?.photo;
    if (!photo) return;
    const url = new URL(withPhoto(win.location.href, keyOf(photo)), win.location.href).href;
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

  const toggleInfo = () => {
    const open = !!el.info?.hidden;
    setInfo(open);
    savePrefs({ info: open });
  };

  const toggleRotate = () => {
    savePrefs({ rotate: !prefs.rotate });
    layout();
  };

  const onKey = (event: KeyboardEvent) => {
    const action = shortcutFor(event, shortcuts);
    if (!action) return;
    event.preventDefault();
    if (action === 'prev') move(-1);
    else if (action === 'next') move(1);
    else if (action === 'info') toggleInfo();
    else if (action === 'help') {
      if (el.help) el.help.hidden = !el.help.hidden;
    } else if (action === 'download') {
      if (el.download && !el.download.hidden) el.download.click();
    } else if (action === 'share' && el.share) void shareCurrent();
  };

  const onClosed = () => {
    if (slideTimer !== undefined) stopSlide();
    clearTimeout(statusTimer);
    if (el.status) el.status.textContent = '';
    if (el.help) el.help.hidden = true;
    if (locked) {
      orientation?.unlock();
      locked = false;
    }
    dialog.classList.remove('is-rotated');
    const link = entries[current]?.link;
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

  const onResize = () => {
    if (dialog.open) layout();
  };

  // Swipes on touch and pen (pointer events), in the photo's own frame, so a sideways photo swipes
  // the way it's held. After AXIS_LOCK px the drag locks to one axis: sideways the photo follows the
  // finger (with a rubber band at the first and last photo), down it follows toward a close. On
  // release it slides to the next or previous photo, closes, or springs back.
  let drag: { id: number; x: number; y: number; t: number; axis: 'x' | 'y' | null } | null = null;
  let slideTimer: ReturnType<typeof setTimeout> | undefined;
  /** The move a slide is about to make, while it's under way. */
  let pendingMove: number | null = null;
  const SLIDE_MS = 220;
  /** The gap between the photo and its neighbour while they move together, in px. */
  const PEEK_GAP = 24;
  /** Places the frame; `animate` lets the CSS transition run (a spring back or a slide). */
  const setFrame = (x: number, y: number, animate: boolean) => {
    if (!el.frame) return;
    el.frame.classList.toggle('is-dragging', !animate);
    el.frame.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
  };
  const hasStep = (delta: number) => stepIndex(current, delta, entries.length) !== null;
  /** Best image already loaded for the photo `delta` away: the preloaded fit, else the grid's. */
  const neighbourSrc = (delta: number): string => {
    const index = stepIndex(current, delta, entries.length);
    const entry = index === null ? undefined : entries[index];
    if (!entry) return '';
    const pre = preloads.get(keyOf(entry.photo));
    if (pre?.complete && pre.naturalWidth > 0) return pre.currentSrc || pre.src;
    const grid = entry.link.querySelector<HTMLImageElement>('img[srcset]');
    if (grid?.complete && grid.naturalWidth > 0) return grid.currentSrc || grid.src;
    return entry.photo.placeholder ?? '';
  };
  let peekTimer: ReturnType<typeof setTimeout> | undefined;
  const hidePeek = () => {
    clearTimeout(peekTimer);
    el.peek.hidden = true;
    el.peek.dataset.pvPeek = '';
  };
  /** Hides the neighbour once the frame has sprung back (the frame's transition, --duration-base). */
  const hidePeekSoon = () => {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(hidePeek, reducedMotion() ? 0 : 300);
  };
  /** Shows the neighbour on the side it would come in from (`delta` 1 = next, on the right). */
  const showPeek = (delta: number) => {
    clearTimeout(peekTimer);
    const src = hasStep(delta) ? neighbourSrc(delta) : '';
    if (!src || !el.frame) {
      hidePeek();
      return;
    }
    if (el.peek.getAttribute('src') !== src) el.peek.src = src;
    el.peek.dataset.pvPeek = String(delta);
    el.peek.style.translate = `${delta * (el.frame.clientWidth + PEEK_GAP)}px 0`;
    el.peek.hidden = false;
  };
  const stopSlide = () => {
    clearTimeout(slideTimer);
    slideTimer = undefined;
    pendingMove = null;
    el.frame?.classList.remove('is-sliding');
    hidePeek();
    setFrame(0, 0, false);
  };
  /** Ends a slide at once and makes its move (at its end, or early for a second swipe, key or button). */
  const finishSlide = () => {
    const delta = pendingMove;
    stopSlide();
    if (delta !== null) go(delta);
  };
  /**
   * Slides the photo and its neighbour across together, then swaps the neighbour in as the photo,
   * so there's never a blank between them.
   */
  const slide = (delta: 1 | -1) => {
    const frame = el.frame;
    const size = frame?.clientWidth ?? 0;
    if (!frame || !size || reducedMotion()) {
      hidePeek();
      setFrame(0, 0, false);
      go(delta);
      return;
    }
    showPeek(delta);
    frame.classList.add('is-sliding');
    setFrame(-delta * (size + PEEK_GAP), 0, true);
    pendingMove = delta;
    slideTimer = setTimeout(finishSlide, SLIDE_MS);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    if (slideTimer !== undefined) finishSlide();
    if (drag) {
      // A second finger (a pinch): not a swipe.
      drag = null;
      hidePeek();
      setFrame(0, 0, true);
      return;
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, axis: null };
    el.stage?.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id || !el.frame) return;
    const { dx, dy } = toPhotoFrame(event.clientX - drag.x, event.clientY - drag.y, rotated());
    drag.axis ??= lockAxis(dx, dy);
    if (!drag.axis) return;
    const offset = dragOffset(drag.axis, dx, dy, {
      hasPrev: hasStep(-1),
      hasNext: hasStep(1),
      size: el.frame.clientWidth,
    });
    setFrame(offset.x, offset.y, false);
    if (drag.axis === 'x' && dx) showPeek(dx < 0 ? 1 : -1);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { dx, dy } = toPhotoFrame(event.clientX - drag.x, event.clientY - drag.y, rotated());
    const axis = drag.axis ?? lockAxis(dx, dy);
    const dt = event.timeStamp - drag.t;
    drag = null;
    const swipe =
      axis === 'x' ? classifySwipe({ dx, dy: 0, dt }) : axis === 'y' ? classifySwipe({ dx: 0, dy, dt }) : null;
    if (swipe === 'next' && hasStep(1)) slide(1);
    else if (swipe === 'prev' && hasStep(-1)) slide(-1);
    else if (swipe === 'close') {
      setFrame(0, 0, false);
      dialog.close();
    } else {
      // Too short or slow, or past the ends: spring back.
      hidePeekSoon();
      setFrame(0, 0, true);
    }
  };
  const onPointerCancel = () => {
    drag = null;
    hidePeekSoon();
    setFrame(0, 0, true);
  };

  const onPrev = () => move(-1);
  const onNext = () => move(1);
  const onClose = () => dialog.close();
  const onShare = () => void shareCurrent();

  const listeners: [EventTarget | null, string, EventListener][] = [
    [dialog, 'keydown', onKey as EventListener],
    [dialog, 'close', onClosed],
    [el.prev, 'click', onPrev],
    [el.next, 'click', onNext],
    [el.close, 'click', onClose],
    [el.share, 'click', onShare],
    [el.toggle, 'click', toggleInfo],
    [el.rotate, 'click', toggleRotate],
    [el.stage, 'pointerdown', onPointerDown as EventListener],
    [el.stage, 'pointermove', onPointerMove as EventListener],
    [el.stage, 'pointerup', onPointerUp as EventListener],
    [el.stage, 'pointercancel', onPointerCancel],
    [win, 'resize', onResize],
  ];
  for (const [target, type, fn] of listeners) target?.addEventListener(type, fn);

  const sync = (href: string) => {
    const key = photoParam(href);
    if (!dialog.open) entries = collect();
    let index = key ? entries.findIndex((entry) => keyOf(entry.photo) === key) : -1;
    if (key && index === -1 && dialog.open) {
      entries = collect();
      index = entries.findIndex((entry) => keyOf(entry.photo) === key);
    }
    if (index !== -1) {
      if (!dialog.open) openAt(index);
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
      for (const [target, type, fn] of listeners) target?.removeEventListener(type, fn);
      clearTimeout(statusTimer);
      if (locked) orientation?.unlock();
      locked = false;
      // Leaving the page (a router swap): close without touching history.
      if (dialog.open) dialog.close();
      dialog.classList.remove('is-rotated');
      loadToken++;
    },
  };
}
