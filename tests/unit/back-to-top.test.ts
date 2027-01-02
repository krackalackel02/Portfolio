import { describe, expect, it } from 'vitest';
import { LONG_PAGE, buttonState, isLongPage } from '../../src/lib/back-to-top';

describe('isLongPage', () => {
  it('is true only when the document is more than two viewports tall', () => {
    expect(LONG_PAGE).toBe(2);
    expect(isLongPage(2000, 900)).toBe(true);
    expect(isLongPage(1800, 900)).toBe(false);
    expect(isLongPage(900, 900)).toBe(false);
  });

  it('is false for a zero-height viewport', () => {
    expect(isLongPage(5000, 0)).toBe(false);
  });
});

describe('buttonState', () => {
  it('is absent on a short page, whatever the scroll', () => {
    expect(buttonState({ long: false, scrolledDown: true, footerInView: false })).toBe('absent');
  });

  it('is hidden near the top of a long page', () => {
    expect(buttonState({ long: true, scrolledDown: false, footerInView: false })).toBe('hidden');
  });

  it('is visible once scrolled down, and hides again while the footer is on screen', () => {
    expect(buttonState({ long: true, scrolledDown: true, footerInView: false })).toBe('visible');
    expect(buttonState({ long: true, scrolledDown: true, footerInView: true })).toBe('hidden');
  });
});
