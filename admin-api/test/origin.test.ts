import { describe, expect, it } from 'vitest';
import { corsHeaders, isAllowedOrigin, parseAllowedOrigins, parseList } from '../src/origin';

describe('origin allow-list', () => {
  it('parses lists, trimming spaces (and trailing slashes for origins)', () => {
    expect(parseAllowedOrigins(' https://a.example/ , http://localhost:4321,, ')).toEqual([
      'https://a.example',
      'http://localhost:4321',
    ]);
    expect(parseList(' user_a , ,user_b')).toEqual(['user_a', 'user_b']);
    expect(parseList(undefined)).toEqual([]);
  });

  it('matches exact origins only', () => {
    const list = ['https://portfolio.paulkallarackel.com'];
    expect(isAllowedOrigin('https://portfolio.paulkallarackel.com', list)).toBe(true);
    expect(isAllowedOrigin('https://evil.portfolio.paulkallarackel.com', list)).toBe(false);
    expect(isAllowedOrigin(null, list)).toBe(false);
  });

  it('echoes the origin, never *', () => {
    const h = corsHeaders('https://portfolio.paulkallarackel.com');
    expect(h['Access-Control-Allow-Origin']).toBe('https://portfolio.paulkallarackel.com');
    expect(h['Access-Control-Allow-Methods']).toBe('GET, OPTIONS');
  });
});
