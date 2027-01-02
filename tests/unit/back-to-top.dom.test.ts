import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import BackToTop from '../../src/components/BackToTop.astro';
import { BUTTON_SELECTOR, SENTINEL_SELECTOR, initBackToTop } from '../../src/lib/back-to-top';

/** A stand-in IntersectionObserver (jsdom has none) that tests drive by hand. */
class FakeObserver {
  static all: FakeObserver[] = [];
  target: Element | null = null;
  disconnected = false;
  constructor(
    public callback: IntersectionObserverCallback,
    public options?: IntersectionObserverInit,
  ) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.target = el;
  }
  disconnect() {
    this.disconnected = true;
  }
  fire(isIntersecting: boolean) {
    this.callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

let markup: string;
let reduced = false;
let docHeight = 5000;
let stop: (() => void) | undefined;
const scrollTo = vi.fn();

beforeAll(async () => {
  const container = await AstroContainer.create();
  markup = (await container.renderToString(BackToTop)).replace(/<script[\s\S]*?<\/script>/g, '');
  Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: FakeObserver });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }),
  });
  Object.defineProperty(window, 'scrollTo', { configurable: true, value: scrollTo });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => docHeight });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
});

beforeEach(() => {
  FakeObserver.all = [];
  scrollTo.mockClear();
  reduced = false;
  docHeight = 5000;
  document.body.innerHTML = `<header>h</header><main id="main" tabindex="-1">m</main><footer>f</footer>${markup}`;
});

afterEach(() => {
  stop?.();
  stop = undefined;
});

const button = () => document.querySelector<HTMLButtonElement>(BUTTON_SELECTOR)!;
const [sentinelObs, footerObs] = [() => FakeObserver.all[0]!, () => FakeObserver.all[1]!];

describe('BackToTop markup', () => {
  it('renders hidden and inert, so without JS nothing shows or takes focus', () => {
    expect(button().hidden).toBe(true);
    expect(button().hasAttribute('inert')).toBe(true);
    expect(button().getAttribute('aria-label')).toBe('back to top');
    expect(document.querySelector(SENTINEL_SELECTOR)?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no axe violations when shown', async () => {
    stop = initBackToTop();
    sentinelObs().fire(false);
    expect(await axe(document.body)).toHaveNoViolations();
  });
});

describe('initBackToTop', () => {
  it('stays absent on a short page', () => {
    docHeight = 1500;
    stop = initBackToTop();
    sentinelObs().fire(false);
    expect(button().hidden).toBe(true);
  });

  it('watches the top sentinel with the root grown by 1.5 viewports, and the footer', () => {
    stop = initBackToTop();
    expect(sentinelObs().target).toBe(document.querySelector(SENTINEL_SELECTOR));
    expect(sentinelObs().options?.rootMargin).toBe('150% 0px 0px 0px');
    expect(footerObs().target).toBe(document.querySelector('footer'));
  });

  it('is rendered but faded out near the top, shows once scrolled down, and hides at the footer', () => {
    stop = initBackToTop();
    expect(button().hidden).toBe(false);
    expect(button().hasAttribute('data-visible')).toBe(false);
    expect(button().hasAttribute('inert')).toBe(true);

    sentinelObs().fire(false);
    expect(button().hasAttribute('data-visible')).toBe(true);
    expect(button().hasAttribute('inert')).toBe(false);

    footerObs().fire(true);
    expect(button().hasAttribute('data-visible')).toBe(false);
    expect(button().hasAttribute('inert')).toBe(true);

    footerObs().fire(false);
    sentinelObs().fire(true);
    expect(button().hasAttribute('data-visible')).toBe(false);
  });

  it('on click scrolls smoothly to the top and focuses main', () => {
    stop = initBackToTop();
    sentinelObs().fire(false);
    button().focus();
    button().click();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'smooth' });
    expect(document.activeElement).toBe(document.querySelector('main'));
  });

  it('jumps instantly under reduced motion', () => {
    reduced = true;
    stop = initBackToTop();
    button().click();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' });
  });

  it('tears down before a swap and sets up again on the next page', () => {
    stop = initBackToTop();
    document.dispatchEvent(new Event('astro:before-swap'));
    expect(FakeObserver.all.every((o) => o.disconnected)).toBe(true);
    expect(button().hidden).toBe(true);
    button().click();
    expect(scrollTo).not.toHaveBeenCalled();

    document.dispatchEvent(new Event('astro:page-load'));
    expect(FakeObserver.all).toHaveLength(4);
    expect(button().hidden).toBe(false);
  });

  it('does nothing on a page without the button', () => {
    document.body.innerHTML = '<main id="main"></main>';
    stop = initBackToTop();
    expect(FakeObserver.all).toHaveLength(0);
  });
});
