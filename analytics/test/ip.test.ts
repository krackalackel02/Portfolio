import { describe, expect, it } from 'vitest';
import { networkKey } from '../src/ip';

describe('networkKey', () => {
  it('keys IPv4 addresses as they are', () => {
    expect(networkKey('203.0.113.7')).toBe('ip:203.0.113.7');
  });

  it('uses one key when the IP is unknown', () => {
    expect(networkKey(null)).toBe('ip:unknown');
    expect(networkKey('')).toBe('ip:unknown');
  });

  it('keys IPv6 addresses by their /64', () => {
    const key = 'ip6:2001:db8:1:2::/64';
    expect(networkKey('2001:db8:1:2::1')).toBe(key);
    expect(networkKey('2001:0DB8:0001:0002:ffff:eeee:dddd:cccc')).toBe(key);
    expect(networkKey('2001:db8:1:2:3:4:5:6')).toBe(key);
    expect(networkKey('2001:db8::1')).toBe('ip6:2001:db8:0:0::/64');
    expect(networkKey('::1')).toBe('ip6:0:0:0:0::/64');
    expect(networkKey('::ffff:192.0.2.1')).toBe('ip6:0:0:0:0::/64');
  });

  it('falls back to the raw value for malformed addresses', () => {
    expect(networkKey('1::2::3')).toBe('ip:1::2::3');
    expect(networkKey('1:2:3')).toBe('ip:1:2:3');
    expect(networkKey('1:2:3:4:5:6:7:8:9')).toBe('ip:1:2:3:4:5:6:7:8:9');
    expect(networkKey('zzzz::1')).toBe('ip:zzzz::1');
  });
});
