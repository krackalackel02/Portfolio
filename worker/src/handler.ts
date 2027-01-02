// The request pipeline. Bindings, fetch and the clock arrive as arguments, so tests pass fakes.
// Checks run cheapest first, so a flood of junk costs no KV operations, Siteverify calls or mail.
// The only things stored are daily counters under a salted hash (store.ts). No submitted content
// is stored or logged.
import { buildEmail } from './email';
import type { Env } from './env';
import { corsHeaders, isAllowedOrigin, parseAllowedOrigins } from './origin';
import { rateLimitKey } from './ratelimit';
import { respond, SUCCESS_MESSAGE, type ContactResponse } from './responses';
import { cryptoRandom, dailyVerdict, readDaily, secondsUntilUtcMidnight, writeCount, type RandomBytes } from './store';
import { verifyTurnstile } from './turnstile';
import { isHoneypotFilled, parseSubmission } from './validate';

export const SEND_PATH = '/send';
/** Generous for a 500-character message plus a Turnstile token (~2 KB). */
export const MAX_BODY_BYTES = 16 * 1024;
export const RETRY_AFTER_SECONDS = 60;

export interface Deps {
  fetch: typeof fetch;
  /** Milliseconds since the epoch. Defaults to Date.now. */
  now?: () => number;
  /** Source of the daily salt. Defaults to crypto.getRandomValues. */
  random?: RandomBytes;
}

const SUPPORTED_TYPES = ['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'];

type Logger = (event: string, detail?: Record<string, string>) => void;

// Logs event names and error codes only, never names, addresses or message text.
const defaultLog: Logger = (event, detail) => console.warn(JSON.stringify({ event, ...detail }));

/** Reads the body as text, stopping as soon as it passes the cap, so a huge body is never buffered. */
async function readCapped(request: Request): Promise<string | 'too_large'> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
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

/** Header-only checks, before a byte of the body is read. */
function precheckBody(request: Request): 'ok' | 'too_large' | 'unsupported' | 'bad' {
  const type = (request.headers.get('Content-Type') ?? '').toLowerCase();
  if (!SUPPORTED_TYPES.some((t) => type.startsWith(t))) return 'unsupported';
  const lengthHeader = request.headers.get('Content-Length');
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (!Number.isFinite(declared)) return 'bad';
    if (declared > MAX_BODY_BYTES) return 'too_large';
  }
  return 'ok';
}

async function readFields(request: Request): Promise<Record<string, unknown> | 'too_large' | 'bad'> {
  const type = (request.headers.get('Content-Type') ?? '').toLowerCase();
  const text = await readCapped(request);
  if (text === 'too_large') return 'too_large';
  try {
    if (type.startsWith('application/json')) {
      const parsed: unknown = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : 'bad';
    }
    if (type.startsWith('application/x-www-form-urlencoded')) {
      return Object.fromEntries(new URLSearchParams(text));
    }
    const form = await new Response(text, { headers: { 'Content-Type': type } }).formData();
    const out: Record<string, unknown> = {};
    form.forEach((value, key) => {
      if (typeof value === 'string') out[key] = value;
    });
    return out;
  } catch {
    return 'bad';
  }
}

/** TURNSTILE_HOSTNAMES overrides, otherwise the hostnames of the allowed origins. */
function turnstileHostnames(env: Env, allowedOrigins: readonly string[]): string[] {
  const override = (env.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter((h) => h !== '');
  return override.length > 0 ? override : allowedOrigins.map((o) => new URL(o).hostname);
}

function emailErrorCode(error: unknown): string {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code
    : 'unknown';
}

export async function handleRequest(
  request: Request,
  env: Env,
  deps: Deps,
  log: Logger = defaultLog,
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const originOk = isAllowedOrigin(origin, allowed);
  const cors = originOk ? corsHeaders(origin) : {};
  const backUrl = originOk ? `${origin}/contact` : null;
  const reply = (status: number, body: ContactResponse, headers: Record<string, string> = {}) =>
    respond(request, status, body, { headers: { ...cors, ...headers }, backUrl });

  if (url.pathname !== SEND_PATH) {
    return reply(404, { ok: false, error: 'not_found', message: 'Not found.' });
  }

  if (request.method === 'OPTIONS') {
    if (!originOk) return reply(403, { ok: false, error: 'origin', message: 'This origin may not send messages.' });
    return new Response(null, { status: 204, headers: cors });
  }

  if (request.method !== 'POST') {
    return reply(405, { ok: false, error: 'method_not_allowed', message: 'Use POST.' }, { Allow: 'POST, OPTIONS' });
  }

  if (!originOk) {
    return reply(403, { ok: false, error: 'origin', message: 'This origin may not send messages.' });
  }

  if (!env.CONTACT_TO_EMAIL || !env.TURNSTILE_SECRET || !env.CONTACT_FROM_EMAIL || !env.CONTACT_STORE) {
    log('misconfigured');
    return reply(500, {
      ok: false,
      error: 'misconfigured',
      message: 'The contact form is not set up yet. Please email instead.',
    });
  }

  const tooLarge = () => reply(413, { ok: false, error: 'payload_too_large', message: 'The message is too large.' });
  const badRequest = () => reply(400, { ok: false, error: 'bad_request', message: 'The request could not be read.' });

  const pre = precheckBody(request);
  if (pre === 'unsupported') {
    return reply(415, {
      ok: false,
      error: 'unsupported_media_type',
      message: 'Send JSON or form data.',
    });
  }
  if (pre === 'too_large') return tooLarge();
  if (pre === 'bad') return badRequest();

  const fields = await readFields(request);
  if (fields === 'too_large') return tooLarge();
  if (fields === 'bad') return badRequest();

  // Bots that fill the hidden field get a normal success. Nothing is sent or counted.
  if (isHoneypotFilled(fields)) {
    log('honeypot');
    return reply(200, { ok: true, message: SUCCESS_MESSAGE });
  }

  const parsed = parseSubmission(fields);
  if (!parsed.ok) {
    return reply(400, {
      ok: false,
      error: 'validation',
      message: 'Please fix the highlighted fields.',
      fields: parsed.errors,
    });
  }

  // Per-minute limit first: the binding is in-memory at the edge and costs no KV operations.
  const ip = request.headers.get('CF-Connecting-IP');
  const networkKey = rateLimitKey(ip);
  const { success: underLimit } = await env.CONTACT_RATE_LIMIT.limit({ key: networkKey });
  if (!underLimit) {
    return reply(
      429,
      {
        ok: false,
        error: 'rate_limited',
        message: 'Too many messages in a short time. Please wait a minute and try again.',
      },
      { 'Retry-After': String(RETRY_AFTER_SECONDS) },
    );
  }

  // Daily limits. Any KV failure (including the free daily write quota running out) fails
  // closed: nothing is sent and the visitor is pointed to the email link.
  const kv = env.CONTACT_STORE;
  const now = (deps.now ?? Date.now)();
  const unavailable = (op: string) => {
    log('store_failed', { op });
    return reply(503, {
      ok: false,
      error: 'unavailable',
      message: "The contact form isn't available right now. Please email instead.",
    });
  };

  let daily: Awaited<ReturnType<typeof readDaily>>;
  try {
    daily = await readDaily(kv, networkKey, now, deps.random ?? cryptoRandom);
  } catch {
    return unavailable('read');
  }
  const { keys, counts } = daily;
  const verdict = dailyVerdict(counts);
  if (verdict === 'global_cap') {
    log('global_cap');
    return reply(503, {
      ok: false,
      error: 'unavailable',
      message: 'The contact form has had a lot of messages today and is paused until tomorrow. Please email instead.',
    });
  }
  if (verdict !== 'ok') {
    return reply(
      429,
      {
        ok: false,
        error: 'daily_limit',
        message:
          verdict === 'sent_limit'
            ? "You've reached today's limit of messages. Please try again tomorrow, or email instead."
            : 'Too many attempts today. Please try again tomorrow, or email instead.',
      },
      { 'Retry-After': String(secondsUntilUtcMidnight(now)) },
    );
  }

  // Count the attempt before calling Siteverify, so hammering with bad tokens is capped too.
  try {
    await writeCount(kv, keys.attempts, counts.attempts + 1);
  } catch {
    return unavailable('attempt');
  }

  const turnstile = await verifyTurnstile({
    token: parsed.value.turnstileToken,
    secret: env.TURNSTILE_SECRET,
    remoteIp: ip ?? undefined,
    allowedHostnames: turnstileHostnames(env, allowed),
    fetch: deps.fetch,
  });
  if (turnstile.status === 'unavailable') {
    log('turnstile_unavailable');
    return reply(502, {
      ok: false,
      error: 'turnstile_unavailable',
      message: 'The verification service did not respond. Please try again, or email instead.',
    });
  }
  if (turnstile.status === 'rejected') {
    log('turnstile_rejected', { codes: turnstile.errorCodes.join(',') });
    return reply(403, {
      ok: false,
      error: 'turnstile',
      message: 'The verification check failed. Please try again.',
      fields: { turnstile: 'The verification check failed. Please try again.' },
    });
  }

  // Take a place in the global cap before sending, so a KV failure here can't let mail through.
  try {
    await writeCount(kv, keys.global, counts.global + 1);
  } catch {
    return unavailable('global');
  }

  try {
    await env.EMAIL.send(buildEmail(parsed.value, { from: env.CONTACT_FROM_EMAIL, to: env.CONTACT_TO_EMAIL }));
  } catch (error) {
    log('send_failed', { code: emailErrorCode(error) });
    return reply(502, {
      ok: false,
      error: 'send_failed',
      message: 'The message could not be sent. Please try again later, or email instead.',
    });
  }

  // The mail has gone, so a failure here can't be undone: log it and still report success. The
  // attempt cap (written above) still bounds this visitor for the day.
  try {
    await writeCount(kv, keys.sent, counts.sent + 1);
  } catch {
    log('store_failed', { op: 'sent' });
  }

  return reply(200, { ok: true, message: SUCCESS_MESSAGE });
}
