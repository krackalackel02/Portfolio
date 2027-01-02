// The request pipeline: CORS, then auth, then the route. Bindings arrive as arguments, so tests pass fakes.
// Fails closed: anything unexpected is a 401/403/500 with a one-word error and no detail.
import { authenticate, resolveVerifyKey, type AuthFailure } from './auth';
import type { Env } from './env';
import { ALLOWED_METHODS, corsHeaders, isAllowedOrigin, parseAllowedOrigins, parseList } from './origin';
import { rateLimitKey } from './ratelimit';

export const RETRY_AFTER_SECONDS = 60;

export type ErrorCode = 'unauthorized' | 'forbidden' | 'origin' | 'rate_limited' | 'not_found' | 'server_error';

type Logger = (event: string, detail?: Record<string, string>) => void;

// Event names and failure reasons only, never tokens, user ids or emails.
const defaultLog: Logger = (event, detail) => console.warn(JSON.stringify({ event, ...detail }));

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const error = (status: number, code: ErrorCode, headers?: Record<string, string>) =>
  json(status, { error: code }, headers);

export async function handleRequest(request: Request, env: Env, log: Logger = defaultLog): Promise<Response> {
  const origin = request.headers.get('Origin');
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  // Browsers always send Origin on a cross-origin fetch, so a request without an allowed one is refused.
  if (!isAllowedOrigin(origin, allowed)) return error(403, 'origin');
  const cors = corsHeaders(origin);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const adminUserIds = parseList(env.ADMIN_USER_IDS);
  if (!env.CLERK_ISSUER || adminUserIds.length === 0) {
    log('misconfigured');
    return error(500, 'server_error', cors);
  }
  let key;
  try {
    key = await resolveVerifyKey(env.CLERK_JWT_KEY, env.CLERK_JWKS_URL);
  } catch {
    log('misconfigured', { reason: 'bad_key_config' });
    return error(500, 'server_error', cors);
  }
  if (!key) {
    log('misconfigured');
    return error(500, 'server_error', cors);
  }

  const auth = await authenticate(request.headers.get('Authorization'), {
    key,
    issuer: env.CLERK_ISSUER,
    authorizedParties: allowed,
    adminUserIds,
  });
  if (!auth.ok) return rejectAuth(request, env, auth.status, auth.reason, cors, log);

  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/me') {
    return json(200, { userId: auth.userId, email: auth.email }, cors);
  }
  return error(404, 'not_found', { ...cors, Allow: ALLOWED_METHODS });
}

/** Counts the failure against the IP. Over the limit, the answer becomes 429 instead of 401/403. */
async function rejectAuth(
  request: Request,
  env: Env,
  status: 401 | 403,
  reason: AuthFailure,
  cors: Record<string, string>,
  log: Logger,
): Promise<Response> {
  log('auth_failed', { reason });
  let underLimit = false;
  try {
    ({ success: underLimit } = await env.AUTH_RATE_LIMIT.limit({
      key: rateLimitKey(request.headers.get('CF-Connecting-IP')),
    }));
  } catch {
    // The binding failing must not turn a rejection into anything softer: keep the 401/403.
    underLimit = true;
  }
  if (!underLimit) return error(429, 'rate_limited', { ...cors, 'Retry-After': String(RETRY_AFTER_SECONDS) });
  return status === 401 ? error(401, 'unauthorized', cors) : error(403, 'forbidden', cors);
}
