import { beforeEach, describe, expect, it } from 'vitest';
import {
  ATTEMPTS_PER_DAY,
  COUNT_TTL_SECONDS,
  dailyKeys,
  dailySalt,
  dailyVerdict,
  GLOBAL_SENT_PER_DAY,
  readCount,
  readDaily,
  resetStoreCache,
  SALT_TTL_SECONDS,
  secondsUntilUtcMidnight,
  SENT_PER_DAY,
  utcDate,
  visitorHash,
  writeCount,
} from '../src/store';
import { fakeKv } from './helpers';

const asKv = (kv: ReturnType<typeof fakeKv>) => kv as unknown as KVNamespace;
const fixed = (byte: number) => (n: number) => new Uint8Array(n).fill(byte);

beforeEach(() => resetStoreCache());

describe('dates', () => {
  it('uses the UTC date', () => {
    expect(utcDate(Date.UTC(2027, 0, 2, 23, 59, 59))).toBe('2027-01-02');
    expect(utcDate(Date.UTC(2027, 0, 3, 0, 0, 0))).toBe('2027-01-03');
  });

  it('counts whole seconds to the next UTC midnight, at least 1', () => {
    expect(secondsUntilUtcMidnight(Date.UTC(2027, 0, 2, 0, 0, 0))).toBe(86_400);
    expect(secondsUntilUtcMidnight(Date.UTC(2027, 0, 2, 23, 0, 0))).toBe(3600);
    expect(secondsUntilUtcMidnight(Date.UTC(2027, 0, 2, 23, 59, 59, 999))).toBe(1);
  });
});

describe('dailySalt', () => {
  it('creates a random 32-byte salt with a 48 h TTL, then reuses it', async () => {
    const kv = fakeKv();
    const salt = await dailySalt(asKv(kv), '2027-01-02', fixed(0xab));
    expect(salt).toBe('ab'.repeat(32));
    expect(kv.ttls.get('salt:2027-01-02')).toBe(SALT_TTL_SECONDS);
    expect(await dailySalt(asKv(kv), '2027-01-02', fixed(0xcd))).toBe(salt);
    expect(kv.put).toHaveBeenCalledOnce();
  });

  it('uses the stored salt when another isolate made it first', async () => {
    const kv = fakeKv();
    kv.data.set('salt:2027-01-02', 'theirs');
    expect(await dailySalt(asKv(kv), '2027-01-02', fixed(1))).toBe('theirs');
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('rotates every UTC day, so the same network gets an unrelated hash tomorrow', async () => {
    const kv = fakeKv();
    const today = await dailySalt(asKv(kv), '2027-01-02', fixed(1));
    const tomorrow = await dailySalt(asKv(kv), '2027-01-03', fixed(2));
    expect(today).not.toBe(tomorrow);
    expect(await visitorHash(today, 'ip:203.0.113.7')).not.toBe(await visitorHash(tomorrow, 'ip:203.0.113.7'));
  });

  it('throws when KV fails, so the caller can fail closed', async () => {
    await expect(dailySalt(asKv(fakeKv({ failGets: true })), '2027-01-02')).rejects.toThrow();
    await expect(dailySalt(asKv(fakeKv({ failPuts: true })), '2027-01-02')).rejects.toThrow();
  });
});

describe('visitorHash', () => {
  it('is a 64-character hex HMAC-SHA256 that depends on both salt and key', async () => {
    const h = await visitorHash('salt-a', 'ip:203.0.113.7');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await visitorHash('salt-a', 'ip:203.0.113.7')).toBe(h);
    expect(await visitorHash('salt-b', 'ip:203.0.113.7')).not.toBe(h);
    expect(await visitorHash('salt-a', 'ip:203.0.113.8')).not.toBe(h);
    expect(h).not.toContain('203');
  });
});

describe('counters', () => {
  it('names the keys by date and hash', () => {
    expect(dailyKeys('2027-01-02', 'abc')).toEqual({
      sent: 'day:2027-01-02:abc',
      attempts: 'try:2027-01-02:abc',
      global: 'sent:2027-01-02',
    });
  });

  it('reads missing or junk values as 0 and writes with a 26 h TTL', async () => {
    const kv = fakeKv();
    expect(await readCount(asKv(kv), 'k')).toBe(0);
    kv.data.set('k', 'nonsense');
    expect(await readCount(asKv(kv), 'k')).toBe(0);
    await writeCount(asKv(kv), 'k', 3);
    expect(await readCount(asKv(kv), 'k')).toBe(3);
    expect(kv.ttls.get('k')).toBe(COUNT_TTL_SECONDS);
  });

  it('reads all three counters for a network', async () => {
    const kv = fakeKv();
    const now = Date.UTC(2027, 0, 2, 12);
    const first = await readDaily(asKv(kv), 'ip:203.0.113.7', now, fixed(9));
    expect(first.counts).toEqual({ sent: 0, attempts: 0, global: 0 });
    kv.data.set(first.keys.sent, '2');
    kv.data.set(first.keys.attempts, '4');
    kv.data.set(first.keys.global, '7');
    expect((await readDaily(asKv(kv), 'ip:203.0.113.7', now)).counts).toEqual({ sent: 2, attempts: 4, global: 7 });
  });
});

describe('dailyVerdict', () => {
  it('applies the caps, global first', () => {
    expect(dailyVerdict({ sent: 0, attempts: 0, global: 0 })).toBe('ok');
    expect(dailyVerdict({ sent: SENT_PER_DAY - 1, attempts: ATTEMPTS_PER_DAY - 1, global: 0 })).toBe('ok');
    expect(dailyVerdict({ sent: SENT_PER_DAY, attempts: 0, global: 0 })).toBe('sent_limit');
    expect(dailyVerdict({ sent: 0, attempts: ATTEMPTS_PER_DAY, global: 0 })).toBe('attempt_limit');
    expect(dailyVerdict({ sent: SENT_PER_DAY, attempts: 0, global: GLOBAL_SENT_PER_DAY })).toBe('global_cap');
  });

  it('keeps the limits Paul asked for', () => {
    expect(SENT_PER_DAY).toBe(5);
    expect(ATTEMPTS_PER_DAY).toBeGreaterThan(SENT_PER_DAY);
    expect(GLOBAL_SENT_PER_DAY).toBe(50);
  });
});
