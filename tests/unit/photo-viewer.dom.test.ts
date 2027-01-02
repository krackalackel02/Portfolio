import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { fireEvent } from '@testing-library/dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import GalleryPhoto from '../../src/components/GalleryPhoto.astro';
import PhotoViewer from '../../src/components/PhotoViewer.astro';
import { MUSIC_EVENT } from '../../src/music/player';
import { installPopStateGuard } from '../../src/lib/history-guard';
import { initPhotoView } from '../../src/lib/photo-view-boot';
import * as viewerModule from '../../src/lib/photo-viewer';
import type { ViewerDeps } from '../../src/lib/photo-viewer';
import { readPhotoLink } from '../../src/lib/photo-view';

const SLUG = '2026-11-29-concert-lumen-kid';
const PAGE = `/gallery/${SLUG}/`;
const IMAGES = [
  {
    file: 'DSC0001',
    width: 2400,
    height: 1600,
    sizes: [800, 1600, 2400],
    download: true,
    alt: 'A singer lit from behind',
    caption: 'Encore',
    specs: { camera: 'RX100', lens: '24-200mm', focal: '49mm', aperture: 'f/4.5', shutter: '1/250s', iso: 6400 },
  },
  { file: 'DSC0002', width: 1600, height: 2400, sizes: [800, 1600], download: false, alt: 'A drummer mid-hit' },
  { file: 'DSC0003', width: 2400, height: 1600, sizes: [800, 1600, 2400], download: true, alt: 'The crowd' },
];
const MUSIC = { artist: 'lumen-kid', title: 'Lumen Kid', music: { tracks: [] } };

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
  // jsdom has no showModal/close; a minimal stand-in with the browser's async close event.
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & Record<string, unknown>;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    queueMicrotask(() => this.dispatchEvent(new Event('close')));
  };
});

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
  setViewport(1024, 768);
  vi.restoreAllMocks();
});

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
}

async function setup(options: { url?: string; deps?: ViewerDeps; music?: boolean } = {}) {
  history.replaceState({ index: 3 }, '', options.url ?? PAGE);
  const photos = await Promise.all(
    IMAGES.map((image, index) =>
      container.renderToString(GalleryPhoto, {
        props: { slug: SLUG, image, index, artists: ['Example Artist'], layout: 'content' },
      }),
    ),
  );
  const viewer = await container.renderToString(PhotoViewer);
  document.body.innerHTML = `<main><div data-gallery-photos data-slug="${SLUG}" data-title="Lumen Kid" data-meta="29 November 2026 · Melkweg, Amsterdam">${photos.join('')}</div>${viewer}</main>${
    options.music === false ? '' : `<script type="application/json" data-music>${JSON.stringify(MUSIC)}</script>`
  }`;
  const root = document.querySelector<HTMLElement>('[data-gallery-photos]')!;
  const dialog = document.querySelector<HTMLDialogElement>('dialog[data-photo-viewer]')!;
  const deps: ViewerDeps = {
    share: null,
    copy: vi.fn(async () => {}),
    statusMs: 50,
    storage: memory(),
    orientation: null,
    isSmall: () => false,
    ...options.deps,
  };
  stop = initPhotoView(root, { load: async () => viewerModule, deps });
  const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-photo]')];
  const q = (name: string) => dialog.querySelector<HTMLElement>(`[data-pv-${name}]`)!;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { root, dialog, links, q, settle };
}

describe('readPhotoLink', () => {
  it('reads the data-photo-* contract, the grid image and the caption', async () => {
    const { links } = await setup();
    const photo = readPhotoLink(links[0]!)!;
    expect(photo).toMatchObject({
      index: 0,
      slug: SLUG,
      file: 'DSC0001',
      width: 2400,
      height: 1600,
      alt: 'A singer lit from behind',
      caption: 'Encore',
      specsLine: '49mm · f/4.5 · 1/250 · iso 6400',
    });
    expect(photo.full).toMatch(/DSC0001-2400\.webp$/);
    expect(photo.download).toMatch(/DSC0001\.jpg$/);
    expect(photo.srcset).toContain('DSC0001-800.webp 800w');
    expect(photo.specs?.camera).toBe('RX100');
    expect(readPhotoLink(links[1]!)!.download).toBeUndefined();
  });
  it('reads the card text from data attributes on a grid link with no caption element', async () => {
    const { links } = await setup();
    const link = links[1]!;
    link.closest('figure')?.querySelector('[data-photo-caption]')?.remove();
    link.dataset.photoTitle = 'Support act';
    link.dataset.photoMeta = '1 May 2026 · Hall, Town';
    link.dataset.photoCaption = 'Soundcheck';
    expect(readPhotoLink(link)).toMatchObject({
      title: 'Support act',
      meta: '1 May 2026 · Hall, Town',
      caption: 'Soundcheck',
    });
  });
  it('returns null when a required attribute is missing', async () => {
    const { links } = await setup();
    links[0]!.removeAttribute('data-photo-file');
    expect(readPhotoLink(links[0]!)).toBeNull();
  });
});

describe('photo view', () => {
  it('opens the clicked photo, pushes ?photo= keeping the router state, and fills the view', async () => {
    const { dialog, links, q, settle } = await setup();
    const push = vi.spyOn(history, 'pushState');
    fireEvent.click(links[0]!);
    await settle();
    expect(dialog.open).toBe(true);
    expect(location.search).toBe('?photo=DSC0001');
    expect(push).toHaveBeenCalledWith({ index: 3 }, '', `${PAGE}?photo=DSC0001`);
    expect(history.state).toEqual({ index: 3 });
    expect(q('counter').textContent).toBe('01 / 03');
    expect(q('live').textContent).toBe('Photo 1 of 3');
    expect(dialog.getAttribute('aria-label')).toBe('Encore');
    expect(q('caption').textContent).toBe('Encore');
    expect(q('specs').textContent).toBe('49mm · f/4.5 · 1/250 · iso 6400');
    expect(q('camera').textContent).toBe('RX100 · 24-200mm');
    expect(q('download').getAttribute('href')).toMatch(/DSC0001\.jpg$/);
    expect(q('prev').getAttribute('aria-disabled')).toBe('true');
    expect(q('next').getAttribute('aria-disabled')).toBe('false');
    expect((q('image') as HTMLImageElement).alt).toBe('A singer lit from behind');
  });

  it('does not open on a modified click, so the raw image still opens in a new tab', async () => {
    const { dialog, links, settle } = await setup();
    fireEvent.click(links[0]!, { metaKey: true });
    await settle();
    expect(dialog.open).toBe(false);
  });

  it('moves with the buttons and arrow keys, replacing the entry, and stops at the ends', async () => {
    const { dialog, links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    const push = vi.spyOn(history, 'pushState');
    const replace = vi.spyOn(history, 'replaceState');
    fireEvent.click(q('next'));
    expect(location.search).toBe('?photo=DSC0002');
    expect(replace).toHaveBeenLastCalledWith({ index: 3 }, '', `${PAGE}?photo=DSC0002`);
    expect(q('live').textContent).toBe('Photo 2 of 3');
    expect(dialog.getAttribute('aria-label')).toBe('A drummer mid-hit');
    expect(q('download').hidden).toBe(true);
    expect(q('caption').hidden).toBe(true);
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(q('counter').textContent).toBe('03 / 03');
    expect(q('next').getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(q('counter').textContent).toBe('03 / 03');
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    fireEvent.click(q('prev'));
    expect(q('counter').textContent).toBe('01 / 03');
    expect(push).not.toHaveBeenCalled();
  });

  it('closing goes back in history and returns focus to the photo on the page', async () => {
    const { dialog, links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    fireEvent.click(q('next'));
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    fireEvent.click(q('close'));
    await settle();
    expect(dialog.open).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(links[1]);
  });

  it('claims its own popstates through the guard: Back closes without a router navigation', async () => {
    const router = vi.fn();
    installPopStateGuard(window); // BaseLayout's head script, before the router
    window.addEventListener('popstate', router); // Astro's ClientRouter
    try {
      const { dialog, links, settle } = await setup();
      fireEvent.click(links[2]!);
      await settle();
      const back = vi.spyOn(history, 'back');
      // The browser's Back: the URL is already the page's own entry when popstate fires.
      history.replaceState({ index: 3 }, '', PAGE);
      window.dispatchEvent(new PopStateEvent('popstate', { state: { index: 3 } }));
      await settle();
      expect(dialog.open).toBe(false);
      expect(router).not.toHaveBeenCalled();
      expect(back).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(links[2]);

      // Forward again reopens the photo, still without the router.
      history.replaceState({ index: 3 }, '', `${PAGE}?photo=DSC0003`);
      window.dispatchEvent(new PopStateEvent('popstate', { state: { index: 3 } }));
      await settle();
      expect(dialog.open).toBe(true);
      expect(router).not.toHaveBeenCalled();

      // A popstate to another page is left to the router.
      dialog.close();
      await settle();
      history.replaceState({ index: 2 }, '', '/gallery/');
      window.dispatchEvent(new PopStateEvent('popstate', { state: { index: 2 } }));
      expect(router).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('popstate', router);
    }
  });

  it('the Back sent by closing never reaches the router', async () => {
    const router = vi.fn();
    installPopStateGuard(window);
    window.addEventListener('popstate', router);
    try {
      const { links, q, settle } = await setup();
      fireEvent.click(links[0]!);
      await settle();
      vi.spyOn(history, 'back').mockImplementation(() => {
        history.replaceState({ index: 3 }, '', PAGE);
        window.dispatchEvent(new PopStateEvent('popstate', { state: { index: 3 } }));
      });
      fireEvent.click(q('close'));
      await settle();
      expect(router).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('popstate', router);
    }
  });

  it('opens a deep link on load, and closing it replaces the URL instead of leaving the page', async () => {
    const { dialog, links, q, settle } = await setup({ url: `${PAGE}?photo=DSC0002` });
    await settle();
    expect(dialog.open).toBe(true);
    expect(q('counter').textContent).toBe('02 / 03');
    const back = vi.spyOn(history, 'back');
    fireEvent.click(q('close'));
    await settle();
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname + location.search).toBe(PAGE);
    expect(history.state).toEqual({ index: 3 });
    expect(document.activeElement).toBe(links[1]);
  });

  it('ignores a deep link to a photo that is not on the page', async () => {
    const { dialog, settle } = await setup({ url: `${PAGE}?photo=NOPE` });
    await settle();
    expect(dialog.open).toBe(false);
  });

  it('sends the photo-open music event once per opening, with the page music', async () => {
    const heard = vi.fn();
    document.addEventListener(MUSIC_EVENT, (e) => heard((e as CustomEvent).detail));
    const { links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    fireEvent.click(q('next'));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({
      type: 'photo-open',
      artist: 'lumen-kid',
      title: 'Lumen Kid',
      music: { tracks: [] },
    });
  });

  it('sends no music event on a page without music (a series)', async () => {
    const heard = vi.fn();
    document.addEventListener(MUSIC_EVENT, heard);
    const { links, settle } = await setup({ music: false });
    fireEvent.click(links[0]!);
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });

  it('share copies the link when the Web Share API is missing, and says so', async () => {
    const copy = vi.fn(async () => {});
    const { links, q, settle } = await setup({ deps: { share: null, copy, statusMs: 50 } });
    fireEvent.click(links[0]!);
    await settle();
    fireEvent.click(q('share'));
    await settle();
    expect(copy).toHaveBeenCalledWith(`${location.origin}${PAGE}?photo=DSC0001`);
    expect(q('status').textContent).toBe('Link copied');
    await new Promise((r) => setTimeout(r, 80));
    expect(q('status').textContent).toBe('');
  });

  it('share uses the Web Share API when there is one, and stays quiet when it is dismissed', async () => {
    const share = vi.fn(async () => {
      throw new DOMException('dismissed', 'AbortError');
    });
    const copy = vi.fn(async () => {});
    const { links, q, settle } = await setup({ deps: { share, copy } });
    fireEvent.click(links[0]!);
    await settle();
    fireEvent.keyDown(q('next'), { key: 's' });
    await settle();
    expect(share).toHaveBeenCalledWith({ title: document.title, url: `${location.origin}${PAGE}?photo=DSC0001` });
    expect(copy).not.toHaveBeenCalled();
    expect(q('status').textContent).toBe('');
  });

  it('reports a failed copy', async () => {
    const copy = vi.fn(async () => {
      throw new Error('denied');
    });
    const { links, q, settle } = await setup({ deps: { share: null, copy } });
    fireEvent.click(links[0]!);
    await settle();
    fireEvent.click(q('share'));
    await settle();
    expect(q('status').textContent).toBe("Couldn't copy the link");
  });

  it('shortcuts: d downloads, i toggles the info, ? toggles the key list', async () => {
    const { dialog, links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    const clicked = vi.fn((e: Event) => e.preventDefault());
    q('download').addEventListener('click', clicked);
    fireEvent.keyDown(dialog, { key: 'd' });
    expect(clicked).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: 'i' });
    expect(q('info').hidden).toBe(true);
    fireEvent.keyDown(dialog, { key: 'i' });
    expect(q('info').hidden).toBe(false);
    expect(q('help').hidden).toBe(true);
    fireEvent.keyDown(dialog, { key: '?' });
    expect(q('help').hidden).toBe(false);
  });

  it('swipes: left moves on, right moves back, down closes, mouse drags do nothing', async () => {
    const { dialog, links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    const stage = q('stage');
    const swipe = (dx: number, dy: number, pointerType = 'touch') => {
      // jsdom has no PointerEvent constructor; MouseEvent carries the coordinates.
      const ev = (type: string, x: number, y: number) =>
        Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), { pointerId: 1, pointerType });
      stage.dispatchEvent(ev('pointerdown', 200, 300));
      stage.dispatchEvent(ev('pointermove', 200 + dx / 2, 300 + dy / 2));
      stage.dispatchEvent(ev('pointerup', 200 + dx, 300 + dy));
    };
    swipe(-150, 0);
    expect(q('counter').textContent).toBe('02 / 03');
    swipe(150, 0);
    expect(q('counter').textContent).toBe('01 / 03');
    swipe(-150, 0, 'mouse');
    expect(q('counter').textContent).toBe('01 / 03');
    expect(q('frame').style.transform).toBe('');
    swipe(0, 200);
    await settle();
    expect(dialog.open).toBe(false);
  });

  describe('the drag', () => {
    // jsdom has no layout: give the frame a width so the slide and rubber band have a size.
    const drag = async (reducedMotion: boolean) => {
      const ctx = await setup({ deps: { reducedMotion: () => reducedMotion } });
      fireEvent.click(ctx.links[0]!);
      await ctx.settle();
      Object.defineProperty(ctx.q('frame'), 'clientWidth', { configurable: true, value: 400 });
      const at = (type: string, x: number, y: number) =>
        ctx.q('stage').dispatchEvent(
          Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), {
            pointerId: 1,
            pointerType: 'touch',
          }),
        );
      return { ...ctx, at };
    };

    it('follows the finger after locking an axis, and springs back from a short drag', async () => {
      const { q, at } = await drag(false);
      at('pointerdown', 200, 300);
      at('pointermove', 205, 302);
      expect(q('frame').style.transform).toBe('');
      at('pointermove', 180, 310);
      expect(q('frame').style.transform).toMatch(/^translate\(-20px(, 0px)?\)$/);
      expect(q('frame').classList.contains('is-dragging')).toBe(true);
      at('pointerup', 180, 310);
      expect(q('frame').style.transform).toBe('');
      expect(q('frame').classList.contains('is-dragging')).toBe(false);
      expect(q('counter').textContent).toBe('01 / 03');
    });

    it('rubber-bands at the first photo instead of wrapping', async () => {
      const { q, at } = await drag(false);
      at('pointerdown', 100, 300);
      at('pointermove', 300, 300);
      const x = Number(/translate\((-?[\d.]+)px/.exec(q('frame').style.transform)?.[1]);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(60);
      at('pointerup', 300, 300);
      expect(q('counter').textContent).toBe('01 / 03');
    });

    it('slides the photo and its neighbour across together, then swaps the neighbour in', async () => {
      const { dialog, q, at } = await drag(false);
      vi.useFakeTimers();
      try {
        const peek = dialog.querySelector<HTMLImageElement>('[data-pv-peek]')!;
        at('pointerdown', 300, 300);
        at('pointermove', 200, 300);
        // The next photo waits just off the right edge, moving with the frame.
        expect(peek.hidden).toBe(false);
        expect(peek.style.translate).toMatch(/^424px( 0px)?$/);
        at('pointerup', 150, 300);
        expect(q('frame').classList.contains('is-sliding')).toBe(true);
        expect(q('frame').style.transform).toMatch(/^translate\(-424px(, 0px)?\)$/);
        expect(q('counter').textContent).toBe('01 / 03');
        vi.advanceTimersByTime(220);
        expect(q('counter').textContent).toBe('02 / 03');
        expect(q('frame').style.transform).toBe('');
        expect(q('frame').classList.contains('is-sliding')).toBe(false);
        expect(peek.hidden).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows no neighbour past the last or first photo', async () => {
      const { dialog, at } = await drag(false);
      at('pointerdown', 100, 300);
      at('pointermove', 250, 300);
      expect(dialog.querySelector<HTMLImageElement>('[data-pv-peek]')!.hidden).toBe(true);
    });

    it('a second swipe during a slide finishes the first, then moves again', async () => {
      const { q, at } = await drag(false);
      vi.useFakeTimers();
      try {
        const swipe = () => {
          at('pointerdown', 300, 300);
          at('pointermove', 200, 300);
          at('pointerup', 150, 300);
        };
        swipe();
        swipe();
        expect(q('counter').textContent).toBe('02 / 03');
        vi.advanceTimersByTime(400);
        expect(q('counter').textContent).toBe('03 / 03');
      } finally {
        vi.useRealTimers();
      }
    });

    it('changes at once with reduced motion', async () => {
      const { q, at } = await drag(true);
      at('pointerdown', 300, 300);
      at('pointermove', 200, 300);
      at('pointerup', 150, 300);
      expect(q('counter').textContent).toBe('02 / 03');
      expect(q('frame').classList.contains('is-sliding')).toBe(false);
    });

    it('a locked sideways drag never closes, however far down it ends', async () => {
      const { dialog, q, at } = await drag(true);
      at('pointerdown', 200, 300);
      at('pointermove', 180, 302);
      at('pointerup', 190, 500);
      expect(dialog.open).toBe(true);
      expect(q('counter').textContent).toBe('01 / 03');
    });
  });

  it('has no axe violations while open', async () => {
    const { dialog, links, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    expect(await axe(dialog)).toHaveNoViolations();
  });

  it('cleanup removes the listeners and closes the view without touching history', async () => {
    const { dialog, links, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    const back = vi.spyOn(history, 'back');
    stop!();
    stop = undefined;
    await settle();
    expect(dialog.open).toBe(false);
    expect(back).not.toHaveBeenCalled();
    fireEvent.click(links[1]!);
    await settle();
    expect(dialog.open).toBe(false);
  });
});

describe('photo view: info card', () => {
  it('shows the gig title, date and venue, and links to the gig', async () => {
    const { links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    expect(q('title').textContent).toBe('Lumen Kid');
    expect(q('meta').textContent).toBe('29 November 2026 · Melkweg, Amsterdam');
    expect(q('gig').getAttribute('href')).toBe(`/gallery/${SLUG}/`);
  });

  it('starts open on larger screens and closed on phones, then remembers the choice', async () => {
    const storage = memory();
    const small = await setup({ deps: { isSmall: () => true, storage } });
    fireEvent.click(small.links[0]!);
    await small.settle();
    expect(small.q('toggle').getAttribute('aria-expanded')).toBe('false');
    expect(small.q('info').hidden).toBe(true);
    fireEvent.click(small.q('toggle'));
    expect(small.q('toggle').getAttribute('aria-expanded')).toBe('true');
    expect(small.q('info').hidden).toBe(false);
    expect(JSON.parse(storage.data.get('portfolio:photo-view')!)).toMatchObject({ info: true });
    small.dialog.close();
    await small.settle();
    stop?.();

    // A new page in the same visit: the stored choice wins over the screen size.
    const again = await setup({ deps: { isSmall: () => true, storage } });
    fireEvent.click(again.links[1]!);
    await again.settle();
    expect(again.q('toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('starts open on a large screen', async () => {
    const { links, q, settle } = await setup({ deps: { isSmall: () => false } });
    fireEvent.click(links[0]!);
    await settle();
    expect(q('toggle').getAttribute('aria-expanded')).toBe('true');
  });
});

describe('photo view: landscape photos on a portrait screen', () => {
  const swipe = (stage: HTMLElement, dx: number, dy: number) => {
    const ev = (type: string, x: number, y: number) =>
      Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), {
        pointerId: 1,
        pointerType: 'touch',
      });
    stage.dispatchEvent(ev('pointerdown', 200, 300));
    stage.dispatchEvent(ev('pointerup', 200 + dx, 300 + dy));
  };

  it('turns a landscape photo sideways, offers rotate, and leaves portrait photos upright', async () => {
    setViewport(393, 852);
    const storage = memory();
    const { dialog, links, q, settle } = await setup({ deps: { storage } });
    fireEvent.click(links[0]!); // 2400×1600
    await settle();
    expect(dialog.classList.contains('is-rotated')).toBe(true);
    expect(q('rotate').hidden).toBe(false);
    expect(q('rotate').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(q('next')); // 1600×2400
    expect(dialog.classList.contains('is-rotated')).toBe(false);
    expect(q('rotate').hidden).toBe(true);
    fireEvent.click(q('prev'));
    fireEvent.click(q('rotate'));
    expect(dialog.classList.contains('is-rotated')).toBe(false);
    expect(q('rotate').getAttribute('aria-pressed')).toBe('false');
    expect(JSON.parse(storage.data.get('portfolio:photo-view')!)).toMatchObject({ rotate: false });
    dialog.close();
    await settle();
    expect(dialog.classList.contains('is-rotated')).toBe(false);
  });

  it('never rotates on a landscape screen', async () => {
    setViewport(1440, 900);
    const { dialog, links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    expect(dialog.classList.contains('is-rotated')).toBe(false);
    expect(q('rotate').hidden).toBe(true);
  });

  it("swipes in the photo's frame when it is sideways: toward the top of the screen is next", async () => {
    setViewport(393, 852);
    const { links, q, settle } = await setup();
    fireEvent.click(links[0]!);
    await settle();
    swipe(q('stage'), 0, -150);
    expect(q('counter').textContent).toBe('02 / 03');
  });

  it('uses the orientation lock where it works, instead of the CSS rotation, and unlocks on close', async () => {
    setViewport(393, 852);
    const orientation = { lock: vi.fn(async () => true), unlock: vi.fn() };
    const { dialog, links, q, settle } = await setup({ deps: { orientation } });
    fireEvent.click(links[0]!);
    await settle();
    await settle();
    expect(orientation.lock).toHaveBeenCalledWith(dialog);
    expect(dialog.classList.contains('is-rotated')).toBe(false);
    expect(q('rotate').hidden).toBe(false);
    fireEvent.click(q('close'));
    await settle();
    expect(orientation.unlock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the CSS rotation when the lock is refused, and does not keep retrying', async () => {
    setViewport(393, 852);
    const orientation = { lock: vi.fn(async () => false), unlock: vi.fn() };
    const { dialog, links, q, settle } = await setup({ deps: { orientation } });
    fireEvent.click(links[0]!);
    await settle();
    await settle();
    expect(dialog.classList.contains('is-rotated')).toBe(true);
    expect(orientation.lock).toHaveBeenCalledTimes(1);
    void q;
  });
});

describe('photo view on a page of many gigs (/gallery)', () => {
  async function gallery(url = '/gallery/') {
    history.replaceState({ index: 0 }, '', url);
    const html = await Promise.all(
      [
        { slug: 'gig-a', image: IMAGES[0]! },
        { slug: 'gig-b', image: IMAGES[0]! }, // same file name, another gig
        { slug: 'gig-c', image: IMAGES[2]! },
      ].map(({ slug, image }, index) =>
        container.renderToString(GalleryPhoto, {
          props: { slug, image, index, artists: ['Example Artist'], layout: 'content' },
        }),
      ),
    );
    // #18's grid: each link names its gig; a filter hides entries with [hidden].
    document.body.innerHTML = `<main><ul data-gallery-photos>${html
      .map((photo, i) => `<li${i === 1 ? ' hidden' : ''}>${photo}</li>`)
      .join('')}</ul>${await container.renderToString(PhotoViewer)}</main>`;
    const root = document.querySelector<HTMLElement>('[data-gallery-photos]')!;
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-photo]')];
    links.forEach((link, i) => {
      link.dataset.photoGig = ['gig-a', 'gig-b', 'gig-c'][i];
      link.dataset.photoTitle = ['Gig A', 'Gig B', 'Gig C'][i];
    });
    stop = initPhotoView(root, {
      load: async () => viewerModule,
      deps: { share: null, copy: null, storage: memory(), orientation: null, isSmall: () => false },
    });
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-photo-viewer]')!;
    const q = (name: string) => dialog.querySelector<HTMLElement>(`[data-pv-${name}]`)!;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { dialog, links, q, settle };
  }

  it('moves only through the photos the filter shows, with gig-qualified keys', async () => {
    const { links, q, settle } = await gallery();
    fireEvent.click(links[0]!);
    await settle();
    expect(q('counter').textContent).toBe('01 / 02');
    expect(location.search).toBe(`?photo=${encodeURIComponent('gig-a/DSC0001')}`);
    expect(q('title').textContent).toBe('Gig A');
    expect(q('gig').getAttribute('href')).toBe('/gallery/gig-a/');
    fireEvent.click(q('next'));
    expect(q('counter').textContent).toBe('02 / 02');
    expect(q('title').textContent).toBe('Gig C');
    expect(q('gig').getAttribute('href')).toBe('/gallery/gig-c/');
  });

  it("opens a shared link to one gig's photo when another gig has the same file name", async () => {
    const { dialog, q, settle } = await gallery(`/gallery/?photo=${encodeURIComponent('gig-c/DSC0003')}`);
    await settle();
    expect(dialog.open).toBe(true);
    expect(q('title').textContent).toBe('Gig C');
  });
});

describe('PhotoViewer markup', () => {
  it('renders no <img>, so every image in the page HTML has a width and height', async () => {
    const html = await container.renderToString(PhotoViewer);
    expect(html).not.toMatch(/<img\b/);
    expect(html).toMatch(/<dialog\b[^>]*data-photo-viewer/);
  });
});

describe('initPhotoView without a dialog', () => {
  it('does nothing, so the links open the raw image', () => {
    document.body.innerHTML = '<div data-gallery-photos><a data-photo data-photo-index="0" href="/x.webp">x</a></div>';
    const root = document.querySelector<HTMLElement>('[data-gallery-photos]')!;
    const cleanup = initPhotoView(root, { load: async () => viewerModule });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    root.querySelector('a')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    cleanup();
  });
});
