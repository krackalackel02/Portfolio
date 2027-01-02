import { describe, expect, it } from 'vitest';
import { isPlainClick, photoParam, samePhotoPage, withoutPhoto, withPhoto } from '../../src/lib/photo-url';
import {
  announceText,
  cameraLine,
  classifySwipe,
  dragOffset,
  lockAxis,
  rubberBand,
  containedWidth,
  counterText,
  indexOfFile,
  parsePrefs,
  photoKey,
  shortcutFor,
  shouldRotate,
  stepIndex,
  toPhotoFrame,
} from '../../src/lib/photo-view';

const PAGE = 'https://portfolio.paulkallarackel.com/gallery/2026-11-29-concert-elmiene/';

describe('stepIndex', () => {
  it('moves within the list and stops at both ends (no wrapping)', () => {
    expect(stepIndex(0, 1, 3)).toBe(1);
    expect(stepIndex(2, -1, 3)).toBe(1);
    expect(stepIndex(2, 1, 3)).toBeNull();
    expect(stepIndex(0, -1, 3)).toBeNull();
    expect(stepIndex(0, 1, 1)).toBeNull();
  });
});

describe('counter and announcement', () => {
  it('pads the counter to two digits, or the width of the total', () => {
    expect(counterText(2, 24)).toBe('03 / 24');
    expect(counterText(0, 5)).toBe('01 / 05');
    expect(counterText(8, 120)).toBe('009 / 120');
  });
  it('announces the position in words', () => {
    expect(announceText(2, 24)).toBe('Photo 3 of 24');
  });
});

describe('URL state', () => {
  it('reads ?photo=, ignoring an empty value', () => {
    expect(photoParam(`${PAGE}?photo=DSC01666`)).toBe('DSC01666');
    expect(photoParam(`${PAGE}?photo=`)).toBeNull();
    expect(photoParam(PAGE)).toBeNull();
  });
  it('sets and removes ?photo= and keeps other parameters and the hash', () => {
    expect(withPhoto(PAGE, 'DSC01666')).toBe('/gallery/2026-11-29-concert-elmiene/?photo=DSC01666');
    expect(withPhoto(`${PAGE}?x=1#top`, 'A')).toBe('/gallery/2026-11-29-concert-elmiene/?x=1&photo=A#top');
    expect(withPhoto(`${PAGE}?photo=A`, 'B')).toBe('/gallery/2026-11-29-concert-elmiene/?photo=B');
    expect(withoutPhoto(`${PAGE}?photo=A&x=1`)).toBe('/gallery/2026-11-29-concert-elmiene/?x=1');
    expect(withoutPhoto(`${PAGE}?photo=A`)).toBe('/gallery/2026-11-29-concert-elmiene/');
  });
  it('encodes file names safely', () => {
    expect(photoParam(new URL(withPhoto(PAGE, 'a b&c'), PAGE))).toBe('a b&c');
  });
  it('treats entries that differ only by ?photo= (or the hash) as the same page', () => {
    expect(samePhotoPage(`${PAGE}?photo=A`, PAGE)).toBe(true);
    expect(samePhotoPage(`${PAGE}?photo=A`, `${PAGE}?photo=B`)).toBe(true);
    expect(samePhotoPage(`${PAGE}#main`, PAGE)).toBe(true);
    expect(samePhotoPage(`${PAGE}?x=1`, PAGE)).toBe(false);
    expect(samePhotoPage('https://portfolio.paulkallarackel.com/gallery/', PAGE)).toBe(false);
    expect(samePhotoPage('https://example.com/gallery/2026-11-29-concert-elmiene/', PAGE)).toBe(false);
  });
  it('finds a file in the list', () => {
    expect(indexOfFile(['A', 'B'], 'B')).toBe(1);
    expect(indexOfFile(['A', 'B'], 'C')).toBeNull();
    expect(indexOfFile(['A', 'B'], null)).toBeNull();
  });
});

describe('isPlainClick', () => {
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  it('is true only for a primary click with no modifier', () => {
    expect(isPlainClick(click)).toBe(true);
    expect(isPlainClick({ ...click, button: 1 })).toBe(false);
    expect(isPlainClick({ ...click, metaKey: true })).toBe(false);
    expect(isPlainClick({ ...click, ctrlKey: true })).toBe(false);
    expect(isPlainClick({ ...click, shiftKey: true })).toBe(false);
    expect(isPlainClick({ ...click, altKey: true })).toBe(false);
  });
});

describe('lockAxis', () => {
  it('waits for 10px of movement, then locks to the axis moved along more', () => {
    expect(lockAxis(6, 6)).toBeNull();
    expect(lockAxis(12, 3)).toBe('x');
    expect(lockAxis(-3, 12)).toBe('y');
    expect(lockAxis(-9, -9)).toBe('x');
  });
});

describe('rubberBand', () => {
  it('moves less than the finger, never past the limit, and keeps the direction', () => {
    expect(rubberBand(0, 60)).toBe(0);
    expect(rubberBand(50, 60)).toBeGreaterThan(0);
    expect(rubberBand(50, 60)).toBeLessThan(50);
    expect(rubberBand(10_000, 60)).toBeLessThan(60);
    expect(rubberBand(-50, 60)).toBe(-rubberBand(50, 60));
    expect(rubberBand(50, 0)).toBe(0);
  });
});

describe('dragOffset', () => {
  const both = { hasPrev: true, hasNext: true, size: 400 };
  it('follows the finger sideways when there is a photo that way', () => {
    expect(dragOffset('x', -120, 30, both)).toEqual({ x: -120, y: 0 });
    expect(dragOffset('x', 120, 30, both)).toEqual({ x: 120, y: 0 });
  });
  it('rubber-bands past the first and last photo', () => {
    const first = dragOffset('x', 120, 0, { ...both, hasPrev: false });
    expect(Math.abs(first.x)).toBeLessThan(60);
    expect(first.x).toBeGreaterThan(0);
    expect(dragOffset('x', -120, 0, { ...both, hasNext: false }).x).toBeGreaterThan(-60);
  });
  it('follows down toward a close, but not up', () => {
    expect(dragOffset('y', 20, 150, both)).toEqual({ x: 0, y: 150 });
    expect(dragOffset('y', 0, -80, both)).toEqual({ x: 0, y: 0 });
  });
});

describe('classifySwipe', () => {
  it('long horizontal swipes move: left is next, right is previous', () => {
    expect(classifySwipe({ dx: -120, dy: 10, dt: 400 })).toBe('next');
    expect(classifySwipe({ dx: 120, dy: -10, dt: 400 })).toBe('prev');
  });
  it('a short but fast flick counts; a short slow drag does not', () => {
    expect(classifySwipe({ dx: -30, dy: 0, dt: 50 })).toBe('next');
    expect(classifySwipe({ dx: -30, dy: 0, dt: 400 })).toBeNull();
  });
  it('a long swipe down closes; up does nothing', () => {
    expect(classifySwipe({ dx: 5, dy: 140, dt: 300 })).toBe('close');
    expect(classifySwipe({ dx: 0, dy: 40, dt: 60 })).toBe('close');
    expect(classifySwipe({ dx: 0, dy: -200, dt: 300 })).toBeNull();
  });
  it('taps and diagonals are nothing', () => {
    expect(classifySwipe({ dx: 2, dy: 3, dt: 80 })).toBeNull();
    expect(classifySwipe({ dx: -100, dy: 100, dt: 200 })).toBeNull();
    expect(classifySwipe({ dx: 0, dy: 0, dt: 0 })).toBeNull();
  });
});

describe('shortcutFor', () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...mods,
  });
  it('maps the arrows always and i/d/s/? when shortcuts are on', () => {
    expect(shortcutFor(key('ArrowLeft'), false)).toBe('prev');
    expect(shortcutFor(key('ArrowRight'), false)).toBe('next');
    expect(shortcutFor(key('i'), true)).toBe('info');
    expect(shortcutFor(key('d'), true)).toBe('download');
    expect(shortcutFor(key('s'), true)).toBe('share');
    expect(shortcutFor(key('?'), true)).toBe('help');
    expect(shortcutFor(key('i'), false)).toBeNull();
  });
  it('ignores keys with a modifier (browser shortcuts) and Escape (the dialog closes itself)', () => {
    expect(shortcutFor(key('s', { metaKey: true }), true)).toBeNull();
    expect(shortcutFor(key('ArrowLeft', { altKey: true }), true)).toBeNull();
    expect(shortcutFor(key('Escape'), true)).toBeNull();
  });
});

describe('containedWidth', () => {
  it('is the drawn width of a contained photo', () => {
    expect(containedWidth({ width: 1400, height: 800 }, { width: 2400, height: 1600 })).toBe(1200);
    expect(containedWidth({ width: 393, height: 700 }, { width: 2400, height: 1600 })).toBe(393);
    expect(containedWidth({ width: 1400, height: 800 }, { width: 2400, height: 4266 })).toBe(450);
    expect(containedWidth({ width: 0, height: 0 }, { width: 2400, height: 1600 })).toBe(1);
  });
});

describe('cameraLine', () => {
  it('joins the camera and lens that are present', () => {
    expect(cameraLine({ camera: 'RX100', lens: '24-200mm' })).toBe('RX100 · 24-200mm');
    expect(cameraLine({ lens: '24-200mm' })).toBe('24-200mm');
    expect(cameraLine({ iso: 100 })).toBeUndefined();
    expect(cameraLine(undefined)).toBeUndefined();
  });
});

describe('photoKey', () => {
  it('is the file on a gig page and gig/file on a page of many gigs', () => {
    expect(photoKey({ slug: 'gig-a', file: 'DSC1' }, false)).toBe('DSC1');
    expect(photoKey({ slug: 'gig-a', file: 'DSC1' }, true)).toBe('gig-a/DSC1');
  });
});

describe('shouldRotate', () => {
  const portrait = { width: 393, height: 852 };
  const landscape = { width: 1440, height: 900 };
  it('turns only a landscape photo on a portrait screen, with rotation on', () => {
    expect(shouldRotate(portrait, { width: 2400, height: 1600 }, true)).toBe(true);
    expect(shouldRotate(portrait, { width: 1600, height: 2400 }, true)).toBe(false);
    expect(shouldRotate(portrait, { width: 2000, height: 2000 }, true)).toBe(false);
    expect(shouldRotate(landscape, { width: 2400, height: 1600 }, true)).toBe(false);
    expect(shouldRotate(portrait, { width: 2400, height: 1600 }, false)).toBe(false);
  });
});

describe('toPhotoFrame', () => {
  it('leaves an upright photo alone', () => {
    expect(toPhotoFrame(10, 20, false)).toEqual({ dx: 10, dy: 20 });
  });
  it('maps screen movement into a photo turned a quarter clockwise', () => {
    // Toward the top of the screen is the photo's left, so a swipe there is "next".
    expect(toPhotoFrame(0, -150, true)).toEqual({ dx: -150, dy: -0 });
    // Toward the screen's left edge is the photo's bottom: swipe down to close.
    expect(toPhotoFrame(-150, 0, true)).toEqual({ dx: 0, dy: 150 });
    expect(classifySwipe({ ...toPhotoFrame(0, -150, true), dt: 300 })).toBe('next');
    expect(classifySwipe({ ...toPhotoFrame(-150, 0, true), dt: 300 })).toBe('close');
  });
});

describe('parsePrefs', () => {
  it('defaults to rotating, with the info card following the screen', () => {
    expect(parsePrefs(null)).toEqual({ rotate: true });
    expect(parsePrefs('not json')).toEqual({ rotate: true });
    expect(parsePrefs('[1]')).toEqual({ rotate: true });
  });
  it('reads stored choices and ignores malformed values', () => {
    expect(parsePrefs('{"rotate":false,"info":true}')).toEqual({ rotate: false, info: true });
    expect(parsePrefs('{"rotate":"no","info":"yes"}')).toEqual({ rotate: true });
  });
});
