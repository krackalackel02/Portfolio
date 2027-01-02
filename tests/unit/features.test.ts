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
  'versionLabel',
];

describe('config/features', () => {
  it('has exactly the spec keys', () => {
    expect(Object.keys(features).sort()).toEqual([...booleanFlags, 'analytics', 'contact', 'music', 'admin'].sort());
  });

  it('admin group is off by default', () => {
    expect(features.admin).toEqual({ enabled: false });
  });

  it('every top-level flag except the groups is a boolean', () => {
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
    expect(features.music.base.playlist).toMatch(/^spotify:playlist:[A-Za-z0-9]{22}$/);
  });

  it('music.base has 20 to 30 unique lofi tracks with titles and artists', () => {
    const { tracks } = features.music.base;
    expect(tracks.length).toBeGreaterThanOrEqual(20);
    expect(tracks.length).toBeLessThanOrEqual(30);
    expect(new Set(tracks.map((t) => t.uri)).size).toBe(tracks.length);
    for (const t of tracks) {
      expect(t.uri, t.title).toMatch(/^spotify:track:[A-Za-z0-9]{22}$/);
      expect(t.title.length, t.uri).toBeGreaterThan(0);
      expect(t.artist.length, t.uri).toBeGreaterThan(0);
    }
  });

  it('contact group has an https endpoint and a Turnstile site key', () => {
    expect(Object.keys(features.contact).sort()).toEqual(['endpoint', 'turnstileSiteKey']);
    expect(new URL(features.contact.endpoint).protocol).toBe('https:');
    expect(features.contact.endpoint).toMatch(/\/send$/);
    // Turnstile site keys are public: 0x… for real widgets, 1x/2x/3x… for Cloudflare's test keys.
    expect(features.contact.turnstileSiteKey).toMatch(/^[0-3]x[0-9A-Za-z_-]{20,}$/);
  });

  it('analytics group has an enabled flag and an https endpoint', () => {
    expect(Object.keys(features.analytics).sort()).toEqual(['enabled', 'endpoint']);
    expect(typeof features.analytics.enabled).toBe('boolean');
    expect(features.analytics.endpoint).toMatch(/^https:\/\/[a-z0-9.-]+\/e$/);
  });

  it('isEnabled reads a flag from the given source', () => {
    const allOff = Object.fromEntries(booleanFlags.map((f) => [f, false])) as Record<FlagName, boolean>;
    expect(isEnabled('hero', allOff)).toBe(false);
    expect(isEnabled('hero', { ...allOff, hero: true })).toBe(true);
    expect(isEnabled('versionLabel')).toBe(features.versionLabel);
  });
});
