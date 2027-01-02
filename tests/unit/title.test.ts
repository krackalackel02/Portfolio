import { describe, expect, it } from 'vitest';
import { HOME_TITLE, pageTitle } from '../../src/lib/title';

describe('pageTitle', () => {
  it('formats a page title as "<Page> · Paul Kallarackel"', () => {
    expect(pageTitle('Gallery')).toBe('Gallery · Paul Kallarackel');
    expect(pageTitle('  About  ')).toBe('About · Paul Kallarackel');
  });

  it('uses the home title when no page name is given', () => {
    expect(HOME_TITLE).toBe('Paul Kallarackel · Concert photography');
    expect(pageTitle()).toBe(HOME_TITLE);
    expect(pageTitle('')).toBe(HOME_TITLE);
  });
});
