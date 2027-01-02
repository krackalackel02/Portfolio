// Cookie-free visit IDs. The IP address is an input to a salted hash and is never written anywhere.

const encoder = new TextEncoder();
/** 16 hex characters (64 bits): plenty to keep a small site's daily visitors apart. */
export const VISIT_ID_LENGTH = 16;
export const VISIT_ID_RE = /^[0-9a-f]{16}$/;

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(keyText: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** YYYY-MM-DD in UTC: which day's salt to use, so every visitor gets a new ID at 00:00 UTC. */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * HMAC-SHA256(today's random salt, network | user agent | site host), truncated. The same browser
 * on the same network gets the same ID all day, which links its events into one visit without a
 * cookie. The salt is random, changes every UTC day and is deleted after 48 hours (store.ts), so
 * once it's gone nobody, including the site owner, can recompute an ID or link two days.
 */
export async function visitId(input: {
  salt: string;
  network: string;
  userAgent: string;
  host: string;
}): Promise<string> {
  const message = ['visit', input.network, input.userAgent, input.host].join('|');
  return (await hmacHex(input.salt, message)).slice(0, VISIT_ID_LENGTH);
}

/**
 * Rate-limit key for a network (an IPv4 address or an IPv6 /64): a salted hash, so the
 * rate-limiting binding never sees the address. `purpose` keeps the collector's and the
 * dashboard's keys apart.
 */
export async function networkHash(salt: string, purpose: 'net' | 'dash', network: string): Promise<string> {
  return `${purpose}:${(await hmacHex(salt, `${purpose}|${network}`)).slice(0, VISIT_ID_LENGTH)}`;
}

/** Constant-time string comparison: hashes both sides so length and content leak nothing. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
