// The only two things the Worker keeps in KV: today's random salt and today's write count.
// Both keys expire after 48 hours, so yesterday's salt is gone for good and visit IDs from
// different days can never be linked, not even by the site owner.
//
// KV on Workers Free: 100,000 reads and 1,000 writes a day, 1 write per second per key, and
// eventual consistency (a write can take up to 60 seconds to show elsewhere). Both values are
// cached in the isolate's memory, so a busy day costs a handful of reads and at most a few
// hundred writes.

export const KEY_TTL_SECONDS = 48 * 60 * 60;
/** Stop writing data points above this many a day (Analytics Engine Free allows 100,000). */
export const DAILY_WRITE_CAP = 50_000;
/** Each isolate adds its count to KV in steps of this size, so the cap costs ≤ 250 KV writes a day. */
export const COUNT_FLUSH_STEP = 200;
/** How long an isolate trusts its cached copy of the shared count before reading KV again. */
export const COUNT_REFRESH_MS = 60_000;

export type RandomBytes = (n: number) => Uint8Array;
export const cryptoRandom: RandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const saltCache = new Map<string, string>();

/** Test hook: forget cached salts and counts (each test uses its own fake KV). */
export function resetStoreCache(): void {
  saltCache.clear();
  counters.clear();
}

/**
 * Today's salt: 32 random bytes, created by whichever request needs it first. Two isolates can
 * race to create it, so after writing, each reads the key back and uses whatever is stored; at
 * worst a few seconds of visits use the losing salt. If KV fails, the request uses a salt that
 * lives only in this isolate's memory, so hashing still never depends on a fixed secret.
 */
export async function dailySalt(kv: KVNamespace, date: string, random: RandomBytes = cryptoRandom): Promise<string> {
  const cached = saltCache.get(date);
  if (cached) return cached;
  const key = `salt:${date}`;
  let salt: string | null = null;
  try {
    salt = await kv.get(key);
    if (!salt) {
      const mine = toHex(random(32));
      await kv.put(key, mine, { expirationTtl: KEY_TTL_SECONDS });
      salt = (await kv.get(key)) ?? mine;
    }
  } catch {
    salt = toHex(random(32));
  }
  for (const d of saltCache.keys()) if (d !== date) saltCache.delete(d);
  saltCache.set(date, salt);
  return salt;
}

interface Counter {
  date: string;
  /** Shared count last read from (or written to) KV. */
  known: number;
  knownAt: number;
  /** Data points this isolate wrote that aren't in KV yet. */
  pending: number;
}

const counters = new Map<KVNamespace, Counter>();

async function readCount(kv: KVNamespace, key: string): Promise<number> {
  const n = Number(await kv.get(key));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Reserves `n` writes against today's cap. Returns false when the day's cap is reached. The count
 * is approximate by design: isolates add to KV in steps of COUNT_FLUSH_STEP and concurrent adds
 * can overwrite each other, so it can undercount by a few steps per busy isolate. That's fine
 * for its purpose, which is to stop one abuser using up the free quotas, not to bill anyone.
 */
export async function reserveWrites(kv: KVNamespace, date: string, n: number, now: number): Promise<boolean> {
  let c = counters.get(kv);
  if (!c || c.date !== date) {
    c = { date, known: 0, knownAt: -Infinity, pending: 0 };
    counters.set(kv, c);
  }
  const key = `count:${date}`;
  let reserved = false;
  try {
    if (now - c.knownAt >= COUNT_REFRESH_MS) {
      c.known = await readCount(kv, key);
      c.knownAt = now;
    }
    if (c.known + c.pending + n > DAILY_WRITE_CAP) return false;
    c.pending += n;
    reserved = true;
    if (c.pending >= COUNT_FLUSH_STEP) {
      const total = (await readCount(kv, key)) + c.pending;
      await kv.put(key, String(total), { expirationTtl: KEY_TTL_SECONDS });
      c.known = total;
      c.knownAt = now;
      c.pending = 0;
    }
  } catch {
    // KV unavailable or over its own limit: keep counting in memory and try again later.
    if (!reserved) {
      if (c.known + c.pending + n > DAILY_WRITE_CAP) return false;
      c.pending += n;
    }
  }
  return true;
}
