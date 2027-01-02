// POST /e: validate a batch of events, drop what shouldn't be counted, write the rest.
// Nothing here stores or logs the IP address, the user agent string or the request body.
import { geoFrom, toDataPoint } from './datapoint';
import type { Env } from './env';
import { parseBatch } from './events';
import { networkKey } from './ip';
import { corsHeaders, isAllowedOrigin, parseAllowedOrigins } from './origin';
import { isBot, parseUserAgent } from './ua';
import { dailySalt, reserveWrites } from './store';
import { networkHash, utcDate, visitId } from './visit';

/** A full batch of 20 events is about 2.5 KB of JSON. */
export const MAX_BODY_BYTES = 4 * 1024;

export type DropReason = 'bot' | 'gpc' | 'dnt' | 'rate_limited' | 'daily_cap';

/** Reads the body as text, stopping as soon as it passes the cap, so a huge body is never buffered. */
export async function readCapped(request: Request, max = MAX_BODY_BYTES): Promise<string | 'too_large'> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Global Privacy Control or Do Not Track: the visitor asked not to be counted. */
export function optedOut(headers: Headers): 'gpc' | 'dnt' | null {
  if (headers.get('Sec-GPC')?.trim() === '1') return 'gpc';
  if (headers.get('DNT')?.trim() === '1') return 'dnt';
  return null;
}

function status(code: number, cors: Record<string, string>, extra: Record<string, string> = {}): Response {
  return new Response(null, { status: code, headers: { ...cors, 'Cache-Control': 'no-store', ...extra } });
}

export async function handleCollect(
  request: Request,
  env: Env,
  now: () => number,
  onDrop: (reason: DropReason) => void = () => {},
): Promise<Response> {
  const origin = request.headers.get('Origin');
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  if (!isAllowedOrigin(origin, allowed)) return status(403, {});
  const cors = corsHeaders(origin);

  if (request.method === 'OPTIONS') return status(204, cors);
  if (request.method !== 'POST') return status(405, cors, { Allow: 'POST, OPTIONS' });

  // sendBeacon with a string body sends text/plain, which also avoids a CORS preflight.
  const type = (request.headers.get('Content-Type') ?? '').toLowerCase();
  if (!type.startsWith('text/plain') && !type.startsWith('application/json')) return status(415, cors);

  const declared = request.headers.get('Content-Length');
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) return status(413, cors);
  const text = await readCapped(request);
  if (text === 'too_large') return status(413, cors);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return status(400, cors);
  }
  const batch = parseBatch(raw);
  if (!batch.ok) return status(400, cors);

  if (batch.value.events.length === 0) return status(400, cors);

  // From here every answer is 204: a dropped batch looks the same as a recorded one.
  const optOut = optedOut(request.headers);
  if (optOut) {
    onDrop(optOut);
    return status(204, cors);
  }
  const userAgent = request.headers.get('User-Agent');
  if (isBot(userAgent)) {
    onDrop('bot');
    return status(204, cors);
  }

  const host = new URL(origin).hostname;
  const receivedAt = now();
  const date = utcDate(new Date(receivedAt));
  const salt = await dailySalt(env.STORE, date);
  // The IP is reduced to its network (IPv4 address or IPv6 /64) and only ever hashed.
  const network = networkKey(request.headers.get('CF-Connecting-IP'));

  const { success } = await env.EVENT_RATE_LIMIT.limit({ key: await networkHash(salt, 'net', network) });
  if (!success) {
    onDrop('rate_limited');
    return status(204, cors);
  }
  if (!(await reserveWrites(env.STORE, date, batch.value.events.length, receivedAt))) {
    onDrop('daily_cap');
    return status(204, cors);
  }

  const id = await visitId({ salt, network, userAgent: userAgent ?? '', host });
  const ctx = {
    visitId: id,
    host,
    ua: parseUserAgent(userAgent),
    geo: geoFrom((request as { cf?: unknown }).cf),
    now: receivedAt,
  };
  for (const ev of batch.value.events) env.EVENTS.writeDataPoint(toDataPoint(ev, ctx));
  return status(204, cors);
}
