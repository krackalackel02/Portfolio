import { describe, expect, it } from 'vitest';
import { features, isEnabled, type FlagName } from '../../config/features';

const booleanFlags: FlagName[] = [
  'hero',
  'heroEntrance',
  'events',
  'gigs',
  'galleryFilters',
  'hoverSpecs',
  'download',
  'sharePhoto',
  'shortcuts',
  'placeholders',
  'themeToggle',
  'licensing',
  'contactForm',
  'contactTypes',
  'analytics',
  'versionLabel',
];

describe('config/features', () => {
  it('has exactly the spec keys', () => {
    expect(Object.keys(features).sort()).toEqual([...booleanFlags, 'music'].sort());
  });

  it('every top-level flag except music is a boolean', () => {
    for (const flag of booleanFlags) {
      expect(typeof features[flag], flag).toBe('boolean');
    }
  });

  it('music group has the expected shape', () => {
    expect(Object.keys(features.music).sort()).toEqual(
      ['alwaysVisible', 'autostartOnFirstClick', 'base', 'defaultState', 'enabled', 'trigger'].sort(),
    );
    expect(typeof features.music.enabled).toBe('boolean');
    expect(typeof features.music.alwaysVisible).toBe('boolean');
    expect(typeof features.music.autostartOnFirstClick).toBe('boolean');
    expect(['collapsed', 'expanded']).toContain(features.music.defaultState);
    expect(['site', 'event', 'photo']).toContain(features.music.trigger);
    expect(features.music.base).toMatch(/^spotify:playlist:/);
  });

  it('isEnabled reads a flag from the given source', () => {
    const allOff = Object.fromEntries(booleanFlags.map((f) => [f, false])) as Record<FlagName, boolean>;
    expect(isEnabled('hero', allOff)).toBe(false);
    expect(isEnabled('hero', { ...allOff, hero: true })).toBe(true);
    expect(isEnabled('versionLabel')).toBe(features.versionLabel);
  });
});
