import { afterEach, describe, expect, it, vi } from 'vitest';
import { onPage } from '../../src/lib/lifecycle';
import { focusAfterSwap, initRouterFocus } from '../../src/lib/router-focus';

const fire = (type: string) => document.dispatchEvent(new Event(type));

afterEach(() => {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('onPage', () => {
  it('runs init at once, skips the first page-load, and runs again after each swap', () => {
    const cleanup = vi.fn();
    const init = vi.fn(() => cleanup);
    const stop = onPage(init);
    expect(init).toHaveBeenCalledTimes(1);
    fire('astro:page-load'); // Astro's first page-load, on window load
    expect(init).toHaveBeenCalledTimes(1);
    fire('astro:before-swap');
    expect(cleanup).toHaveBeenCalledTimes(1);
    fire('astro:page-load');
    expect(init).toHaveBeenCalledTimes(2);
    stop();
    expect(cleanup).toHaveBeenCalledTimes(2);
    fire('astro:page-load');
    fire('astro:before-swap');
    expect(init).toHaveBeenCalledTimes(2);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('page-load then page-load with no swap gives exactly one init', () => {
    const init = vi.fn();
    const stop = onPage(init);
    fire('astro:page-load');
    fire('astro:page-load');
    expect(init).toHaveBeenCalledTimes(1);
    stop();
  });

  it('cleans up at most once per init, and accepts an init that returns nothing', () => {
    const cleanup = vi.fn();
    const stop = onPage(() => cleanup);
    fire('astro:before-swap');
    fire('astro:before-swap');
    expect(cleanup).toHaveBeenCalledTimes(1);
    stop();
    const stopPlain = onPage(() => {});
    expect(() => (fire('astro:before-swap'), fire('astro:page-load'))).not.toThrow();
    stopPlain();
  });

  it('the root-scoped form runs only on pages that have the root, and passes it in', () => {
    const cleanup = vi.fn();
    const init = vi.fn<(root: HTMLElement) => () => void>(() => cleanup);
    document.body.innerHTML = '<p>no gallery here</p>';
    const stop = onPage('[data-gallery]', init);
    expect(init).not.toHaveBeenCalled();
    fire('astro:before-swap');
    document.body.innerHTML = '<div data-gallery></div>';
    fire('astro:page-load');
    expect(init).toHaveBeenCalledTimes(1);
    expect(init.mock.calls[0][0]).toBe(document.querySelector('[data-gallery]'));
    fire('astro:before-swap');
    expect(cleanup).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('router focus', () => {
  it('moves focus to main after a swap, not on load', () => {
    document.body.innerHTML = '<a href="/x">x</a><main id="main" tabindex="-1"></main>';
    const link = document.querySelector('a')!;
    link.focus();
    const stop = initRouterFocus();
    fire('astro:page-load');
    expect(document.activeElement).toBe(link);
    fire('astro:after-swap');
    expect(document.activeElement).toBe(document.querySelector('main'));
    stop();
  });

  it('keeps focus inside a persisted element, such as the music player', () => {
    document.body.innerHTML =
      '<main id="main" tabindex="-1"></main><aside data-astro-transition-persist="music-player"><button>music</button></aside>';
    const button = document.querySelector('button')!;
    button.focus();
    expect(focusAfterSwap(document)).toBe('kept');
    expect(document.activeElement).toBe(button);
  });

  it('focuses the element named by the URL hash, or main when it is missing', () => {
    document.body.innerHTML = '<main id="main" tabindex="-1"><h2 id="prints" tabindex="-1">Prints</h2></main>';
    history.replaceState(null, '', '/#prints');
    expect(focusAfterSwap(document)).toBe('hash');
    expect(document.activeElement?.id).toBe('prints');
    history.replaceState(null, '', '/#nothing-here');
    expect(focusAfterSwap(document)).toBe('main');
  });

  it('does nothing without a main', () => {
    document.body.innerHTML = '';
    expect(focusAfterSwap(document)).toBe('none');
  });
});
