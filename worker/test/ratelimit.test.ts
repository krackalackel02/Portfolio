import { describe, expect, it } from 'vitest';
import { rateLimitKey } from '../src/ratelimit';

describe('rateLimitKey', () => {
  it('keys IPv4 addresses as they are', () => {
    expect(rateLimitKey('203.0.113.7')).toBe('ip:203.0.113.7');
  });

  it('uses one key when the IP is unknown', () => {
    expect(rateLimitKey(null)).toBe('ip:unknown');
    expect(rateLimitKey('')).toBe('ip:unknown');
  });

  it('keys IPv6 addresses by their /64', () => {
    const key = 'ip6:2001:db8:1:2::/64';
    expect(rateLimitKey('2001:db8:1:2::1')).toBe(key);
    expect(rateLimitKey('2001:0DB8:0001:0002:ffff:eeee:dddd:cccc')).toBe(key);
    expect(rateLimitKey('2001:db8:1:2:3:4:5:6')).toBe(key);
    expect(rateLimitKey('2001:db8::1')).toBe('ip6:2001:db8:0:0::/64');
    expect(rateLimitKey('::1')).toBe('ip6:0:0:0:0::/64');
    expect(rateLimitKey('::ffff:192.0.2.1')).toBe('ip6:0:0:0:0::/64');
  });

  it('falls back to the raw value for malformed addresses', () => {
    expect(rateLimitKey('1::2::3')).toBe('ip:1::2::3');
    expect(rateLimitKey('1:2:3')).toBe('ip:1:2:3');
    expect(rateLimitKey('1:2:3:4:5:6:7:8:9')).toBe('ip:1:2:3:4:5:6:7:8:9');
    expect(rateLimitKey('zzzz::1')).toBe('ip:zzzz::1');
  });
});
