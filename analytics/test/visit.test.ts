import { describe, expect, it } from 'vitest';
import { hashedIpKey, safeEqual, utcDate, visitId, VISIT_ID_RE } from '../src/visit';

const base = {
  secret: 's3cret',
  now: new Date('2027-01-02T10:00:00Z'),
  ip: 'ip:203.0.113.7',
  userAgent: 'UA',
  host: 'portfolio.paulkallarackel.com',
};

describe('visitId', () => {
  it('is 16 hex characters and stable within a UTC day', async () => {
    const a = await visitId(base);
    expect(a).toMatch(VISIT_ID_RE);
    expect(await visitId({ ...base, now: new Date('2027-01-02T23:59:59Z') })).toBe(a);
  });

  it('rotates at midnight UTC', async () => {
    expect(await visitId({ ...base, now: new Date('2027-01-03T00:00:00Z') })).not.toBe(await visitId(base));
  });

  it('changes with the IP, user agent, host or secret', async () => {
    const a = await visitId(base);
    for (const change of [
      { ip: 'ip:203.0.113.8' },
      { userAgent: 'UA2' },
      { host: 'dev.portfolio.paulkallarackel.com' },
      { secret: 'other' },
    ]) {
      expect(await visitId({ ...base, ...change })).not.toBe(a);
    }
  });

  it('never contains the IP', async () => {
    expect(await visitId(base)).not.toContain('203');
  });
});

describe('helpers', () => {
  it('utcDate uses UTC', () => {
    expect(utcDate(new Date('2027-01-02T23:30:00-05:00'))).toBe('2027-01-03');
  });

  it('hashedIpKey is keyed and does not reveal the IP', async () => {
    const k = await hashedIpKey('s', '198.51.100.9');
    expect(k).toMatch(/^dash:[0-9a-f]{16}$/);
    expect(k).not.toContain('198');
    expect(await hashedIpKey('s', '198.51.100.9')).toBe(k);
    expect(await hashedIpKey('t', '198.51.100.9')).not.toBe(k);
    expect(await hashedIpKey('s', null)).toMatch(/^dash:/);
  });

  it('safeEqual compares exactly', async () => {
    expect(await safeEqual('correct horse', 'correct horse')).toBe(true);
    expect(await safeEqual('correct horse', 'correct horsE')).toBe(false);
    expect(await safeEqual('', 'x')).toBe(false);
  });
});
