/**
 * The home hero's entrance (build spec §12): the hello line and the Enter link fade and rise once, on
 * the first visit of the session. The photo itself never animates, so it paints (and counts as the
 * largest contentful paint) straight away.
 *
 * Content is fully visible without JavaScript: GSAP hides the text only as it starts animating it.
 * Everything runs inside gsap.matchMedia('(prefers-reduced-motion: no-preference)'), so under reduced
 * motion nothing moves, and only transform and opacity are animated.
 */
import type { gsap as Gsap } from 'gsap';

export const ENTRANCE_STORAGE_KEY = 'hero-entrance-played';
export const MOTION_OK = '(prefers-reduced-motion: no-preference)';
/** The elements that rise in, in order. */
export const ENTRANCE_SELECTOR = '[data-hero-entrance]';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'> | null;

/** sessionStorage, or null when the browser blocks it (private modes, sandboxed frames). */
export function sessionStore(win: Window = window): Storage {
  try {
    return win.sessionStorage;
  } catch {
    return null;
  }
}

/** True until the entrance has played once this session. Storage errors count as "not played". */
export function shouldPlay(storage: Storage): boolean {
  try {
    return storage?.getItem(ENTRANCE_STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

export function markPlayed(storage: Storage): void {
  try {
    storage?.setItem(ENTRANCE_STORAGE_KEY, '1');
  } catch {
    // Storage is full or blocked: the entrance may play again next visit, which is harmless.
  }
}

/**
 * Plays the entrance on `root`'s `[data-hero-entrance]` elements, once per session and only when
 * motion is allowed. Returns a cleanup function that reverts GSAP (and its inline styles).
 */
export function initHeroEntrance(root: ParentNode, gsap: typeof Gsap, storage: Storage): () => void {
  const targets = [...root.querySelectorAll<HTMLElement>(ENTRANCE_SELECTOR)];
  if (targets.length === 0 || !shouldPlay(storage)) return () => {};
  const mm = gsap.matchMedia();
  mm.add(MOTION_OK, () => {
    markPlayed(storage);
    gsap.from(targets, { autoAlpha: 0, y: 12, duration: 0.9, ease: 'power2.out', stagger: 0.15, delay: 0.1 });
  });
  return () => mm.revert();
}
