import { describe, expect, it } from 'vitest';
import { rateLimitKey } from '../src/ratelimit';

describe('rateLimitKey', () => {
  it('keys IPv4 as is and IPv6 by /64', () => {
    expect(rateLimitKey('203.0.113.7')).toBe('ip:203.0.113.7');
    expect(rateLimitKey('2001:db8:1:2:3:4:5:6')).toBe('ip6:2001:db8:1:2::/64');
    expect(rateLimitKey('2001:db8::1')).toBe('ip6:2001:db8:0:0::/64');
    expect(rateLimitKey(null)).toBe('ip:unknown');
  });
});
