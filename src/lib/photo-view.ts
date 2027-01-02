/**
 * Pure helpers for the maximised photo view (build spec §7): index maths, the counter and
 * announcement text, swipe classification, shortcuts and reading a photo link's
 * `data-photo-*` attributes (DECISIONS "Phase 5B: Maximised-view hooks"). No DOM state, so they're
 * unit-tested in Node; photo-viewer.ts wires them to the dialog.
 */
import type { Specs } from './content-schema';

/** The index `delta` steps from `index` in a list of `count`, or null past either end (no wrapping). */
export function stepIndex(index: number, delta: number, count: number): number | null {
  const next = index + delta;
  return next >= 0 && next < count ? next : null;
}

/** "03 / 24": the visible counter, zero-padded to the width of the total (at least two digits). */
export function counterText(index: number, count: number): string {
  const width = Math.max(2, String(count).length);
  return `${String(index + 1).padStart(width, '0')} / ${String(count).padStart(width, '0')}`;
}

/** "Photo 3 of 24": what the live region announces. */
export function announceText(index: number, count: number): string {
  return `Photo ${index + 1} of ${count}`;
}

/** The index of the photo with this file name, or null. */
export function indexOfFile(files: readonly string[], file: string | null): number | null {
  if (!file) return null;
  const index = files.indexOf(file);
  return index === -1 ? null : index;
}

export type Swipe = 'next' | 'prev' | 'close' | null;

export interface SwipeInput {
  /** Horizontal travel in CSS px (positive = finger moved right). */
  dx: number;
  /** Vertical travel in CSS px (positive = finger moved down). */
  dy: number;
  /** Duration in ms. */
  dt: number;
}

/** Distance that always counts, and the shorter distance that counts when the flick is fast. */
export const SWIPE = { distance: 60, flickDistance: 24, flickVelocity: 0.4, closeDistance: 90, dominance: 1.3 };

/**
 * What a one-finger gesture means. Left = next, right = previous, down = close. The move must be
 * mostly along one axis (`dominance`), and either long (`distance`) or a quick flick
 * (`flickDistance` at `flickVelocity` px/ms). Anything else (a tap, a diagonal, an upward swipe) is null.
 */
export function classifySwipe({ dx, dy, dt }: SwipeInput, t = SWIPE): Swipe {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const time = Math.max(dt, 1);
  if (ax > ay * t.dominance) {
    const far = ax >= t.distance || (ax >= t.flickDistance && ax / time >= t.flickVelocity);
    if (far) return dx < 0 ? 'next' : 'prev';
    return null;
  }
  if (dy > 0 && ay > ax * t.dominance) {
    const far = ay >= t.closeDistance || (ay >= t.flickDistance && ay / time >= t.flickVelocity);
    if (far) return 'close';
  }
  return null;
}

/** How far the finger moves before a drag commits to one axis, in CSS px. */
export const AXIS_LOCK = 10;

/**
 * The axis a drag is locked to once it has moved `AXIS_LOCK` px: 'x' (between photos) or 'y' (down to
 * close), whichever it has moved along more. Null while it's still within the lock distance.
 */
export function lockAxis(dx: number, dy: number, threshold = AXIS_LOCK): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < threshold) return null;
  return Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
}

/**
 * A rubber-band pull past the first or last photo: it moves less the further it's pulled and never
 * passes `limit` px. Keeps the sign of `distance`.
 */
export function rubberBand(distance: number, limit: number): number {
  if (limit <= 0) return 0;
  const d = Math.abs(distance);
  return Math.sign(distance) * limit * (1 - 1 / ((d * 0.55) / limit + 1));
}

/**
 * Where the photo sits while a locked drag is under way, in its own frame. Sideways it follows the
 * finger, with a rubber band where there's no photo to move to. Down it follows the finger (toward a
 * close); up it doesn't move.
 */
export function dragOffset(
  axis: 'x' | 'y',
  dx: number,
  dy: number,
  { hasPrev, hasNext, size }: { hasPrev: boolean; hasNext: boolean; size: number },
): { x: number; y: number } {
  if (axis === 'y') return { x: 0, y: Math.max(0, dy) };
  const blocked = (dx > 0 && !hasPrev) || (dx < 0 && !hasNext);
  return { x: blocked ? rubberBand(dx, size * 0.15) : dx, y: 0 };
}

/** One photo as the view needs it, read from its `a[data-photo]` link. */
export interface PhotoData {
  index: number;
  slug: string;
  file: string;
  full: string;
  width: number;
  height: number;
  download?: string;
  specs?: Specs;
  /** The grid image's srcset, so the view can pick a size for the screen. */
  srcset?: string;
  /** The grid image's blurred placeholder. */
  placeholder?: string;
  alt: string;
  caption?: string;
  /** The compact settings line under the grid photo. */
  specsLine?: string;
  /** The gig the photo belongs to (`data-photo-gig`, on /gallery); else its R2 folder is the gig. */
  gig?: string;
  /** The gig's title and "date · venue" line, when the link carries them (`data-photo-title`, `-meta`). */
  title?: string;
  meta?: string;
}

function parseSpecs(value: string | undefined): Specs | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Specs) : undefined;
  } catch {
    return undefined;
  }
}

const positive = (value: string | undefined) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Reads a photo link. Null when a required attribute is missing or malformed. */
export function readPhotoLink(link: HTMLAnchorElement): PhotoData | null {
  const d = link.dataset;
  const index = Number(d.photoIndex);
  const width = positive(d.photoWidth);
  const height = positive(d.photoHeight);
  const full = d.photoFull || link.getAttribute('href') || '';
  if (!Number.isInteger(index) || index < 0 || !d.photoFile || !d.photoSlug || !full || !width || !height) return null;
  const img = link.querySelector<HTMLImageElement>('img[srcset]');
  const figure = link.closest('figure');
  const text = (selector: string) => figure?.querySelector(selector)?.textContent?.trim() || undefined;
  const optional = {
    download: d.photoDownload || undefined,
    specs: parseSpecs(d.photoSpecs),
    srcset: img?.getAttribute('srcset') || undefined,
    placeholder: link.querySelector('img[data-placeholder]')?.getAttribute('src') || undefined,
    caption: text('[data-photo-caption]') ?? (d.photoCaption || undefined),
    specsLine: text('[data-photo-specs-line]'),
    gig: d.photoGig || undefined,
    title: d.photoTitle || undefined,
    meta: d.photoMeta || undefined,
  };
  const present = Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined));
  return {
    index,
    slug: d.photoSlug,
    file: d.photoFile,
    full,
    width,
    height,
    alt: img?.getAttribute('alt') || link.getAttribute('aria-label') || '',
    ...(present as Partial<typeof optional>),
  };
}

/** The camera and lens, e.g. "DSC-RX100M7A · 24-200mm F2.8-4.5"; undefined when neither is set. */
export function cameraLine(specs: Specs | undefined): string | undefined {
  const parts = [specs?.camera, specs?.lens].map((part) => String(part ?? '').trim()).filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * The `sizes` value for a photo drawn with `object-fit: contain` in a box: the width it's actually
 * drawn at, so the browser picks the srcset candidate for that width times the screen's density.
 */
export function containedWidth(box: { width: number; height: number }, photo: { width: number; height: number }) {
  if (box.width <= 0 || box.height <= 0) return Math.max(1, Math.round(box.width));
  return Math.max(1, Math.round(Math.min(box.width, (box.height * photo.width) / photo.height)));
}

export type ShortcutAction = 'prev' | 'next' | 'info' | 'download' | 'share' | 'help';

/**
 * The action for a key in the open view (build spec §7 shortcuts). Escape is left to the dialog,
 * which closes itself. `shortcuts` off leaves only the arrows, which are basic navigation.
 */
export function shortcutFor(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>,
  shortcuts: boolean,
): ShortcutAction | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.key === 'ArrowLeft') return 'prev';
  if (event.key === 'ArrowRight') return 'next';
  if (!shortcuts) return null;
  switch (event.key) {
    case 'i':
      return 'info';
    case 'd':
      return 'download';
    case 's':
      return 'share';
    case '?':
      return 'help';
    default:
      return null;
  }
}

/**
 * The `?photo=` value for a photo. On a gig page (one R2 folder) it's the file name; on a page that
 * mixes gigs (/gallery's all-photos grid) it's `<gig>/<file>`, since file names repeat across gigs.
 */
export function photoKey(photo: Pick<PhotoData, 'slug' | 'file'>, qualified: boolean): string {
  return qualified ? `${photo.slug}/${photo.file}` : photo.file;
}

/**
 * Whether to turn a photo sideways: a landscape photo on a portrait screen, with rotation on. The
 * photo then fills the screen as if the phone were held sideways.
 */
export function shouldRotate(
  viewport: { width: number; height: number },
  photo: { width: number; height: number },
  enabled: boolean,
): boolean {
  return enabled && viewport.height > viewport.width && photo.width > photo.height;
}

/**
 * A screen movement in the photo's own frame. The rotated photo is turned 90° clockwise, so its
 * left-to-right runs down the screen and its top-to-bottom runs right to left: a visitor holding the
 * phone sideways swipes "left" by moving toward the top of the screen.
 */
export function toPhotoFrame(dx: number, dy: number, rotated: boolean): { dx: number; dy: number } {
  return rotated ? { dx: dy, dy: -dx } : { dx, dy };
}

/** The view's remembered choices for this visit. */
export interface ViewPrefs {
  /** Turn landscape photos sideways on a portrait screen. */
  rotate: boolean;
  /** The info card is open; undefined until the visitor chooses (then it follows the screen size). */
  info?: boolean;
}

export const PREFS_KEY = 'portfolio:photo-view';

/** Reads the stored choices; anything missing or malformed falls back to the defaults. */
export function parsePrefs(raw: string | null): ViewPrefs {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (typeof value !== 'object' || value === null) return { rotate: true };
    const { rotate, info } = value as Record<string, unknown>;
    return { rotate: rotate !== false, ...(typeof info === 'boolean' ? { info } : {}) };
  } catch {
    return { rotate: true };
  }
}
