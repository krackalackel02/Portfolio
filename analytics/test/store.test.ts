import { describe, expect, it } from 'vitest';
import {
  COUNT_FLUSH_STEP,
  COUNT_REFRESH_MS,
  DAILY_WRITE_CAP,
  dailySalt,
  KEY_TTL_SECONDS,
  reserveWrites,
  resetStoreCache,
} from '../src/store';
import { fakeKV } from './helpers';

const bytes = (fill: number) => () => new Uint8Array(32).fill(fill);
const asKV = (kv: ReturnType<typeof fakeKV>) => kv as unknown as KVNamespace;

describe('dailySalt', () => {
  it('creates 32 random bytes on first use, stores them for 48 hours and reuses them', async () => {
    const kv = fakeKV();
    const salt = await dailySalt(asKV(kv), '2027-01-02', bytes(0xab));
    expect(salt).toBe('ab'.repeat(32));
    expect(kv.puts).toEqual([{ key: 'salt:2027-01-02', value: salt, ttl: KEY_TTL_SECONDS }]);
    expect(await dailySalt(asKV(kv), '2027-01-02', bytes(0xcd))).toBe(salt);
    resetStoreCache();
    expect(await dailySalt(asKV(kv), '2027-01-02', bytes(0xcd))).toBe(salt);
    expect(kv.puts).toHaveLength(1);
  });

  it('uses a new salt each day', async () => {
    const kv = fakeKV();
    const a = await dailySalt(asKV(kv), '2027-01-02', bytes(1));
    const b = await dailySalt(asKV(kv), '2027-01-03', bytes(2));
    expect(a).not.toBe(b);
  });

  it('reads back after writing, so a concurrent first write wins for everyone', async () => {
    const kv = fakeKV();
    // Another isolate's write lands between our put and our read-back.
    kv.put.mockImplementationOnce(async (key: string) => {
      kv.data.set(key, 'ee'.repeat(32));
    });
    expect(await dailySalt(asKV(kv), '2027-01-02', bytes(0x11))).toBe('ee'.repeat(32));
  });

  it('keeps our own salt if the read-back is not visible yet', async () => {
    const kv = fakeKV();
    kv.put.mockImplementationOnce(async () => {});
    expect(await dailySalt(asKV(kv), '2027-01-02', bytes(0x22))).toBe('22'.repeat(32));
  });

  it('falls back to a memory-only random salt when KV fails', async () => {
    expect(await dailySalt(asKV(fakeKV({ failing: true })), '2027-01-02', bytes(0x33))).toBe('33'.repeat(32));
  });

  it('uses real randomness by default', async () => {
    const a = await dailySalt(asKV(fakeKV()), '2027-01-02');
    resetStoreCache();
    const b = await dailySalt(asKV(fakeKV()), '2027-01-02');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});

describe('reserveWrites', () => {
  const day = '2027-01-02';

  it('adds to the shared count in steps, with a 48-hour TTL', async () => {
    const kv = fakeKV();
    for (let i = 0; i < COUNT_FLUSH_STEP / 20; i++) expect(await reserveWrites(asKV(kv), day, 20, 0)).toBe(true);
    expect(kv.puts).toEqual([{ key: `count:${day}`, value: String(COUNT_FLUSH_STEP), ttl: KEY_TTL_SECONDS }]);
  });

  it('refuses once the day has reached the cap', async () => {
    const kv = fakeKV();
    kv.data.set(`count:${day}`, String(DAILY_WRITE_CAP - 5));
    expect(await reserveWrites(asKV(kv), day, 5, 0)).toBe(true);
    expect(await reserveWrites(asKV(kv), day, 1, 1)).toBe(false);
  });

  it('picks up other isolates’ counts after the refresh interval', async () => {
    const kv = fakeKV();
    expect(await reserveWrites(asKV(kv), day, 1, 0)).toBe(true);
    kv.data.set(`count:${day}`, String(DAILY_WRITE_CAP));
    expect(await reserveWrites(asKV(kv), day, 1, 1000)).toBe(true);
    expect(await reserveWrites(asKV(kv), day, 1, COUNT_REFRESH_MS)).toBe(false);
  });

  it('starts from zero on a new day', async () => {
    const kv = fakeKV();
    kv.data.set(`count:${day}`, String(DAILY_WRITE_CAP));
    expect(await reserveWrites(asKV(kv), day, 1, 0)).toBe(false);
    expect(await reserveWrites(asKV(kv), '2027-01-03', 1, 0)).toBe(true);
  });

  it('ignores a corrupt stored count', async () => {
    const kv = fakeKV();
    kv.data.set(`count:${day}`, 'nonsense');
    expect(await reserveWrites(asKV(kv), day, 1, 0)).toBe(true);
  });

  it('keeps counting in memory when KV fails, and still enforces the cap', async () => {
    const kv = fakeKV({ failing: true });
    expect(await reserveWrites(asKV(kv), day, 20, 0)).toBe(true);
    expect(await reserveWrites(asKV(kv), day, DAILY_WRITE_CAP, 0)).toBe(false);
  });

  it('does not double count when only the flush write fails', async () => {
    const kv = fakeKV();
    kv.put.mockRejectedValueOnce(new Error('429'));
    expect(await reserveWrites(asKV(kv), day, COUNT_FLUSH_STEP, 0)).toBe(true);
    expect(await reserveWrites(asKV(kv), day, DAILY_WRITE_CAP - COUNT_FLUSH_STEP, 0)).toBe(true);
    expect(await reserveWrites(asKV(kv), day, 1, 0)).toBe(false);
  });
});
