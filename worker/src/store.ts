// Daily limits kept in Workers KV. The only things stored are a random daily salt and small
// counters keyed by a salted hash, never an IP address, a name, an email address or message text.
//
// Keys (all expire by themselves):
//   salt:<date>         32 random bytes (hex). 48 h TTL, so yesterday's salt is gone for good.
//   day:<date>:<hash>   messages sent today by one visitor network. 26 h TTL.
//   try:<date>:<hash>   attempts today (requests that reached the Turnstile check). 26 h TTL.
//   sent:<date>         messages sent today by everyone. 26 h TTL.
// <date> is the UTC date and <hash> is HMAC-SHA256(salt, network key) in hex. The network key is
// the one the per-minute limit uses (IPv4 address, or IPv6 /64), see ratelimit.ts.
//
// KV on Workers Free (checked 2027-01-02): 100,000 reads and 1,000 writes a day per account,
// reset at 00:00 UTC, and at most 1 write per second to the same key. It's eventually
// consistent: a write is visible at once in the same location, elsewhere within about 60 s.
// Every function here lets KV errors throw, so the handler can fail closed.

/** Messages one visitor network can send per UTC day. */
export const SENT_PER_DAY = 5;
/** Attempts (requests that reach the Turnstile check) one visitor network can make per UTC day. */
export const ATTEMPTS_PER_DAY = 10;
/** Messages the Worker sends per UTC day in total, from everyone, so the inbox can't be flooded. */
export const GLOBAL_SENT_PER_DAY = 50;

export const SALT_TTL_SECONDS = 48 * 60 * 60;
export const COUNT_TTL_SECONDS = 26 * 60 * 60;

export type RandomBytes = (n: number) => Uint8Array;
export const cryptoRandom: RandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The UTC calendar date, `YYYY-MM-DD`. */
export function utcDate(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Whole seconds until the next 00:00 UTC, at least 1. Used for `Retry-After`. */
export function secondsUntilUtcMidnight(now: number): number {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - now) / 1000));
}

const saltCache = new Map<string, string>();

/** Test hook: forget cached salts (each test uses its own fake KV). */
export function resetStoreCache(): void {
  saltCache.clear();
}

/**
 * Today's salt, created by whichever request needs it first and cached in the isolate. Two
 * isolates can race to create it, so after writing, each reads the key back and uses what's
 * stored; at worst one visitor is counted under two hashes for a moment. Unlike the analytics
 * Worker there's no in-memory fallback: if KV fails, this throws and the form fails closed.
 */
export async function dailySalt(kv: KVNamespace, date: string, random: RandomBytes = cryptoRandom): Promise<string> {
  const cached = saltCache.get(date);
  if (cached) return cached;
  const key = `salt:${date}`;
  let salt = await kv.get(key);
  if (!salt) {
    const mine = toHex(random(32));
    await kv.put(key, mine, { expirationTtl: SALT_TTL_SECONDS });
    salt = (await kv.get(key)) ?? mine;
  }
  for (const d of saltCache.keys()) if (d !== date) saltCache.delete(d);
  saltCache.set(date, salt);
  return salt;
}

/** HMAC-SHA256 of the network key, keyed with the daily salt, in hex. One-way without the salt. */
export async function visitorHash(salt: string, networkKey: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(networkKey))));
}

export interface DailyKeys {
  sent: string;
  attempts: string;
  global: string;
}

export function dailyKeys(date: string, hash: string): DailyKeys {
  return { sent: `day:${date}:${hash}`, attempts: `try:${date}:${hash}`, global: `sent:${date}` };
}

export async function readCount(kv: KVNamespace, key: string): Promise<number> {
  const n = Number(await kv.get(key));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export async function writeCount(kv: KVNamespace, key: string, n: number): Promise<void> {
  await kv.put(key, String(n), { expirationTtl: COUNT_TTL_SECONDS });
}

export interface DailyCounts {
  sent: number;
  attempts: number;
  global: number;
}

export type DailyVerdict = 'ok' | 'sent_limit' | 'attempt_limit' | 'global_cap';

/** Which cap, if any, the counts already hit. The global cap wins, so no one is told "tomorrow" wrongly. */
export function dailyVerdict(c: DailyCounts): DailyVerdict {
  if (c.global >= GLOBAL_SENT_PER_DAY) return 'global_cap';
  if (c.sent >= SENT_PER_DAY) return 'sent_limit';
  if (c.attempts >= ATTEMPTS_PER_DAY) return 'attempt_limit';
  return 'ok';
}

/** Reads the three counters for one visitor network. 3 KV reads, plus the salt once a day per isolate. */
export async function readDaily(
  kv: KVNamespace,
  networkKey: string,
  now: number,
  random: RandomBytes = cryptoRandom,
): Promise<{ keys: DailyKeys; counts: DailyCounts }> {
  const date = utcDate(now);
  const keys = dailyKeys(date, await visitorHash(await dailySalt(kv, date, random), networkKey));
  const [sent, attempts, global] = await Promise.all([
    readCount(kv, keys.sent),
    readCount(kv, keys.attempts),
    readCount(kv, keys.global),
  ]);
  return { keys, counts: { sent, attempts, global } };
}
