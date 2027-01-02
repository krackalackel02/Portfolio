// The request pipeline. Bindings and fetch arrive as arguments, so tests pass fakes.
// Nothing is stored and no submitted content is logged.
import { buildEmail } from './email';
import type { Env } from './env';
import { corsHeaders, isAllowedOrigin, parseAllowedOrigins } from './origin';
import { rateLimitKey } from './ratelimit';
import { respond, SUCCESS_MESSAGE, type ContactResponse } from './responses';
import { verifyTurnstile } from './turnstile';
import { isHoneypotFilled, parseSubmission } from './validate';

export const SEND_PATH = '/send';
/** Generous for a 500-character message plus a Turnstile token (~2 KB). */
export const MAX_BODY_BYTES = 16 * 1024;
export const RETRY_AFTER_SECONDS = 60;

export interface Deps {
  fetch: typeof fetch;
}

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

async function readFields(request: Request): Promise<Record<string, unknown> | 'too_large' | 'unsupported' | 'bad'> {
  const lengthHeader = request.headers.get('Content-Length');
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (!Number.isFinite(declared)) return 'bad';
    if (declared > MAX_BODY_BYTES) return 'too_large';
  }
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
    if (type.startsWith('multipart/form-data')) {
      const form = await new Response(text, { headers: { 'Content-Type': type } }).formData();
      const out: Record<string, unknown> = {};
      form.forEach((value, key) => {
        if (typeof value === 'string') out[key] = value;
      });
      return out;
    }
  } catch {
    return 'bad';
  }
  return 'unsupported';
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

  if (!env.CONTACT_TO_EMAIL || !env.TURNSTILE_SECRET || !env.CONTACT_FROM_EMAIL) {
    log('misconfigured');
    return reply(500, {
      ok: false,
      error: 'misconfigured',
      message: 'The contact form is not set up yet. Please email instead.',
    });
  }

  const fields = await readFields(request);
  if (fields === 'too_large') {
    return reply(413, { ok: false, error: 'payload_too_large', message: 'The message is too large.' });
  }
  if (fields === 'unsupported') {
    return reply(415, {
      ok: false,
      error: 'unsupported_media_type',
      message: 'Send JSON or form data.',
    });
  }
  if (fields === 'bad') {
    return reply(400, { ok: false, error: 'bad_request', message: 'The request could not be read.' });
  }

  // Bots that fill the hidden field get a normal success and nothing is sent.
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

  const ip = request.headers.get('CF-Connecting-IP');
  const { success: underLimit } = await env.CONTACT_RATE_LIMIT.limit({ key: rateLimitKey(ip) });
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

  return reply(200, { ok: true, message: SUCCESS_MESSAGE });
}
