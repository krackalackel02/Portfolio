// Cookie-free visit IDs. The IP address is an input to a keyed hash and is never written anywhere.

const encoder = new TextEncoder();
/** 16 hex characters (64 bits): plenty to keep a small site's daily visitors apart. */
export const VISIT_ID_LENGTH = 16;
export const VISIT_ID_RE = /^[0-9a-f]{16}$/;

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** YYYY-MM-DD in UTC. Part of the key, so every visitor gets a new ID at 00:00 UTC. */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * HMAC-SHA256(secret, date | ip | user agent | site host), truncated. The same browser on the same
 * network gets the same ID all day, which links its events into one visit without a cookie. Without
 * the secret nobody can recompute or reverse it, and the date makes IDs unlinkable across days.
 */
export async function visitId(input: {
  secret: string;
  now: Date;
  ip: string;
  userAgent: string;
  host: string;
}): Promise<string> {
  const message = [utcDate(input.now), input.ip, input.userAgent, input.host].join('|');
  return (await hmacHex(input.secret, message)).slice(0, VISIT_ID_LENGTH);
}

/** Rate-limit key for the dashboard: a keyed hash of the IP, so the binding never sees the raw address. */
export async function hashedIpKey(secret: string, ip: string | null): Promise<string> {
  return `dash:${(await hmacHex(secret, `dashboard|${ip ?? 'unknown'}`)).slice(0, VISIT_ID_LENGTH)}`;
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
