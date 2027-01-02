import { describe, expect, it } from 'vitest';
import { SITE_NAV, ariaCurrent, enabledNav, normalisePath } from '../../src/lib/nav';

describe('SITE_NAV', () => {
  it('has the spec’s four items in order', () => {
    expect(SITE_NAV.map((i) => i.href)).toEqual(['/about', '/events', '/gallery', '/contact']);
  });

  it('puts About and Gallery in the header and the rest in the footer', () => {
    expect(SITE_NAV.filter((i) => i.header).map((i) => i.label)).toEqual(['About', 'Gallery']);
    expect(SITE_NAV.filter((i) => !i.header).map((i) => i.label)).toEqual(['Events', 'Contact']);
  });
});

describe('enabledNav', () => {
  it('drops Events when its flag is off, and keeps items without a flag', () => {
    expect(enabledNav(SITE_NAV, () => true).map((i) => i.label)).toEqual(['About', 'Events', 'Gallery', 'Contact']);
    expect(enabledNav(SITE_NAV, (flag) => flag !== 'events').map((i) => i.label)).toEqual([
      'About',
      'Gallery',
      'Contact',
    ]);
  });
});

describe('ariaCurrent', () => {
  it('marks the current page', () => {
    expect(ariaCurrent('/about', '/about')).toBe('page');
    expect(ariaCurrent('/about', '/about/')).toBe('page');
  });

  it('marks the section for pages inside it', () => {
    expect(ariaCurrent('/gallery', '/gallery/tidal-light')).toBe('true');
    expect(ariaCurrent('/gallery', '/gallery/artists/lumen-kid/')).toBe('true');
  });

  it('leaves other links unmarked', () => {
    expect(ariaCurrent('/gallery', '/about')).toBeUndefined();
    expect(ariaCurrent('/gallery', '/gallery-old')).toBeUndefined();
    expect(ariaCurrent('/about', '/')).toBeUndefined();
  });

  it('normalises trailing slashes but keeps the root', () => {
    expect(normalisePath('/')).toBe('/');
    expect(normalisePath('/events//')).toBe('/events');
  });
});
