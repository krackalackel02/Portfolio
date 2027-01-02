/**
 * Never show a broken photo (progressive enhancement for ResponsiveImage). If the file the browser
 * picked from `srcset` fails to load (missing from R2 or the local cache, or a network error), retry
 * with only the smaller listed widths; if none is left, hide the image so the flat colour block and the
 * blurred placeholder show instead of alt text. The alt text stays in the accessibility tree.
 * Without JavaScript the browser's own behaviour applies, and `text-transparent` on the image hides
 * the alt text visually.
 */
import { onPage } from './lifecycle';

/** The photo `<img>` of every ResponsiveImage. */
export const FALLBACK_SELECTOR = 'img[data-photo-fallback]';

export interface Candidate {
  url: string;
  width: number;
}

/** `url 800w, url 1600w` → candidates, smallest first. Ignores entries without a `w` descriptor. */
export function parseSrcset(srcset: string): Candidate[] {
  return srcset
    .split(',')
    .map((part) => part.trim().split(/\s+/))
    .map(([url, descriptor]) => ({ url, width: Number(/^(\d+)w$/.exec(descriptor ?? '')?.[1]) }))
    .filter((c) => c.url && Number.isFinite(c.width) && c.width > 0)
    .sort((a, b) => a.width - b.width);
}

/**
 * The smaller candidates to retry with after `failedUrl` failed: every candidate narrower than the
 * failed one. An unknown failed URL counts as the widest. Returns null when nothing smaller is left.
 */
export function fallbackSrcset(srcset: string, failedUrl: string | undefined): { srcset: string; src: string } | null {
  const candidates = parseSrcset(srcset);
  const failed = candidates.find((c) => c.url === failedUrl) ?? candidates.at(-1);
  const rest = failed ? candidates.filter((c) => c.width < failed.width) : [];
  if (rest.length === 0) return null;
  return { srcset: rest.map((c) => `${c.url} ${c.width}w`).join(', '), src: rest.at(-1)!.url };
}

/** Handles one failed photo: retries smaller, or hides it (data-failed). Returns true if it retried. */
export function handleImageError(img: HTMLImageElement): boolean {
  const next = fallbackSrcset(img.getAttribute('srcset') ?? '', img.currentSrc || img.getAttribute('src') || undefined);
  if (!next) {
    img.setAttribute('data-failed', '');
    return false;
  }
  img.setAttribute('srcset', next.srcset);
  img.setAttribute('src', next.src);
  return true;
}

/** True for a photo that already failed before the script ran (the hero loads before modules run). */
const alreadyFailed = (img: HTMLImageElement) =>
  img.complete && img.naturalWidth === 0 && !img.hasAttribute('data-failed');

/**
 * Listens for photo load errors on `doc` (capture phase: `error` doesn't bubble) and, on each page,
 * fixes photos that failed before it started. Returns a function that stops it.
 */
export function initImageFallback(doc: Document = document): () => void {
  const onError = (event: Event) => {
    const target = event.target;
    if (target instanceof doc.defaultView!.HTMLImageElement && target.matches(FALLBACK_SELECTOR)) {
      handleImageError(target);
    }
  };
  doc.addEventListener('error', onError, true);
  const stopPages = onPage(() => {
    doc.querySelectorAll<HTMLImageElement>(FALLBACK_SELECTOR).forEach((img) => {
      if (alreadyFailed(img)) handleImageError(img);
    });
  }, doc);
  return () => {
    doc.removeEventListener('error', onError, true);
    stopPages();
  };
}
