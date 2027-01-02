import { describe, expect, it } from 'vitest';
import { VIEWPORT } from '../../src/lib/head';

describe('VIEWPORT', () => {
  it('covers the safe areas', () => {
    expect(VIEWPORT).toBe('width=device-width, initial-scale=1, viewport-fit=cover');
  });

  it('never disables zoom', () => {
    expect(VIEWPORT).not.toMatch(/maximum-scale|minimum-scale|user-scalable/);
  });
});
