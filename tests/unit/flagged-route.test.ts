import { describe, expect, it } from 'vitest';
import { type FlagName } from '../../config/features';
import { flaggedPaths } from '../../src/lib/flagged-route';

const flags = (off: FlagName[] = []) =>
  new Proxy({} as Record<FlagName, boolean>, { get: (_, key) => !off.includes(key as FlagName) });

describe('flaggedPaths', () => {
  it('builds the page when its flag is on', () => {
    expect(flaggedPaths('events', 'events', flags())).toEqual([{ params: { events: 'events' } }]);
    expect(flaggedPaths('licensing', 'licensing', flags())).toEqual([{ params: { licensing: 'licensing' } }]);
  });

  it('builds nothing when the flag is off, so the URL is a 404', () => {
    expect(flaggedPaths('events', 'events', flags(['events']))).toEqual([]);
    expect(flaggedPaths('licensing', 'licensing', flags(['licensing']))).toEqual([]);
  });

  it('uses the real flags by default', () => {
    expect(flaggedPaths('events', 'events')).toHaveLength(1);
  });
});
