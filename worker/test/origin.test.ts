import { describe, expect, it } from 'vitest';
import { corsHeaders, isAllowedOrigin, parseAllowedOrigins } from '../src/origin';

describe('origin allow-list', () => {
  it('parses a comma-separated list, trimming spaces and trailing slashes', () => {
    expect(parseAllowedOrigins(' https://a.example/ , http://localhost:4321,, ')).toEqual([
      'https://a.example',
      'http://localhost:4321',
    ]);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
  });

  it('matches exact origins only', () => {
    const list = ['https://portfolio.paulkallarackel.com'];
    expect(isAllowedOrigin('https://portfolio.paulkallarackel.com', list)).toBe(true);
    expect(isAllowedOrigin('https://evil.portfolio.paulkallarackel.com', list)).toBe(false);
    expect(isAllowedOrigin('http://portfolio.paulkallarackel.com', list)).toBe(false);
    expect(isAllowedOrigin('null', list)).toBe(false);
    expect(isAllowedOrigin(null, list)).toBe(false);
  });

  it('echoes the origin in CORS headers, never *', () => {
    const h = corsHeaders('https://portfolio.paulkallarackel.com');
    expect(h['Access-Control-Allow-Origin']).toBe('https://portfolio.paulkallarackel.com');
    expect(h['Access-Control-Allow-Methods']).toBe('POST, OPTIONS');
    expect(h.Vary).toBe('Origin');
  });
});
