import { describe, expect, it } from 'vitest';
import { networkHash, safeEqual, utcDate, visitId, VISIT_ID_RE } from '../src/visit';

const base = {
  salt: 'a1'.repeat(32),
  network: 'ip:203.0.113.7',
  userAgent: 'UA',
  host: 'portfolio.paulkallarackel.com',
};

describe('visitId', () => {
  it('is 16 hex characters and stable for the same salt', async () => {
    const a = await visitId(base);
    expect(a).toMatch(VISIT_ID_RE);
    expect(await visitId({ ...base })).toBe(a);
  });

  it('changes with the salt (a new day), network, user agent or host', async () => {
    const a = await visitId(base);
    for (const change of [
      { salt: 'b2'.repeat(32) },
      { network: 'ip:203.0.113.8' },
      { userAgent: 'UA2' },
      { host: 'dev.portfolio.paulkallarackel.com' },
    ]) {
      expect(await visitId({ ...base, ...change })).not.toBe(a);
    }
  });

  it('never contains the IP', async () => {
    expect(await visitId(base)).not.toContain('203');
  });
});

describe('networkHash', () => {
  it('is salted, purpose-scoped and hides the network', async () => {
    const k = await networkHash(base.salt, 'net', 'ip:198.51.100.9');
    expect(k).toMatch(/^net:[0-9a-f]{16}$/);
    expect(k).not.toContain('198');
    expect(await networkHash(base.salt, 'net', 'ip:198.51.100.9')).toBe(k);
    expect(await networkHash('c3'.repeat(32), 'net', 'ip:198.51.100.9')).not.toBe(k);
    expect((await networkHash(base.salt, 'dash', 'ip:198.51.100.9')).slice(5)).not.toBe(k.slice(4));
  });
});

describe('helpers', () => {
  it('utcDate uses UTC', () => {
    expect(utcDate(new Date('2027-01-02T23:30:00-05:00'))).toBe('2027-01-03');
  });

  it('safeEqual compares exactly', async () => {
    expect(await safeEqual('correct horse', 'correct horse')).toBe(true);
    expect(await safeEqual('correct horse', 'correct horsE')).toBe(false);
    expect(await safeEqual('', 'x')).toBe(false);
  });
});
