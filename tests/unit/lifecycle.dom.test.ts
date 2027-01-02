import { describe, expect, it, vi } from 'vitest';
import { onPage } from '../../src/lib/lifecycle';
import { focusMain, initRouterFocus } from '../../src/lib/router-focus';

const fire = (type: string) => document.dispatchEvent(new Event(type));

describe('onPage', () => {
  it('runs init on every page-load and its cleanup before every swap', () => {
    const cleanup = vi.fn();
    const init = vi.fn(() => cleanup);
    const stop = onPage(init);
    expect(init).not.toHaveBeenCalled();
    fire('astro:page-load');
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

  it('cleans up at most once per init, and works with an init that returns nothing', () => {
    const cleanup = vi.fn();
    const stop = onPage(() => cleanup);
    fire('astro:page-load');
    fire('astro:before-swap');
    fire('astro:before-swap');
    expect(cleanup).toHaveBeenCalledTimes(1);
    stop();
    const stopPlain = onPage(() => {});
    expect(() => (fire('astro:page-load'), fire('astro:before-swap'))).not.toThrow();
    stopPlain();
  });

  it('never runs two inits without a cleanup in between', () => {
    const cleanup = vi.fn();
    const stop = onPage(() => cleanup);
    fire('astro:page-load');
    fire('astro:page-load');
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

  it('does nothing without a main', () => {
    document.body.innerHTML = '';
    expect(focusMain(document)).toBe(false);
  });
});
