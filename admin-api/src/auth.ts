// Clerk session verification. Preferred: networkless, against the instance's public key (CLERK_JWT_KEY), so no
// request goes to Clerk. Fallback: the instance's JWKS (CLERK_JWKS_URL), fetched and cached by jose.
// Then the user id must be on the ADMIN_USER_IDS list.
// Every failure is a bare 401 or 403; the reason is for logs and tests only, never the response.
import { createRemoteJWKSet, errors, importSPKI, jwtVerify, type CryptoKey, type JWTVerifyGetKey } from 'jose';

/** Clerk signs session tokens with RS256. Nothing else is accepted (no `none`, no HMAC). */
export const ALGORITHMS = ['RS256'];
/** Seconds of clock skew allowed on `exp`/`nbf`/`iat`. Clerk's SDKs allow 5. */
export const CLOCK_TOLERANCE_SECONDS = 5;

export type AuthFailure =
  | 'missing_token' // no `Authorization: Bearer …` header
  | 'invalid_token' // bad signature, malformed, wrong algorithm
  | 'expired'
  | 'wrong_issuer'
  | 'wrong_azp' // minted for another origin, or no azp
  | 'inactive_session' // Clerk's `sts` claim says pending
  | 'not_admin'; // a valid user who isn't on ADMIN_USER_IDS

export type AuthResult =
  { ok: true; userId: string; email: string | null } | { ok: false; status: 401 | 403; reason: AuthFailure };

/** A public key (from the PEM) or a key set (from the JWKS URL). */
export type VerifyKey = CryptoKey | JWTVerifyGetKey;

export interface AuthConfig {
  key: VerifyKey;
  issuer: string;
  authorizedParties: readonly string[];
  adminUserIds: readonly string[];
  /** Test hook: the current time. */
  now?: Date;
}

/** The token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

/**
 * Accepts the PEM as Clerk shows it, or pasted on one line, or with literal `\n`s (a common way to
 * store a multi-line secret). jose ignores whitespace inside the PEM body.
 */
export function normalizePem(pem: string): string {
  return pem.replace(/\\n/g, '\n').trim();
}

const keyCache = new Map<string, Promise<CryptoKey>>();

/** Imports the public key once per isolate. Rejects (so the caller fails closed) if the PEM is bad. */
export function importClerkKey(pem: string): Promise<CryptoKey> {
  const normalized = normalizePem(pem);
  let key = keyCache.get(normalized);
  if (!key) {
    key = importSPKI(normalized, 'RS256');
    key.catch(() => keyCache.delete(normalized));
    keyCache.set(normalized, key);
  }
  return key;
}

/** How long jose keeps a fetched JWKS, and the minimum gap between refetches for an unknown `kid`. */
export const JWKS_CACHE_MAX_AGE_MS = 10 * 60 * 1000;
export const JWKS_COOLDOWN_MS = 30 * 1000;

const jwksCache = new Map<string, JWTVerifyGetKey>();

/** The key set for a JWKS URL, once per isolate. Only https URLs; throws otherwise (fail closed). */
export function remoteKeySet(url: string): JWTVerifyGetKey {
  let set = jwksCache.get(url);
  if (!set) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new Error('CLERK_JWKS_URL must be https');
    set = createRemoteJWKSet(parsed, { cacheMaxAge: JWKS_CACHE_MAX_AGE_MS, cooldownDuration: JWKS_COOLDOWN_MS });
    jwksCache.set(url, set);
  }
  return set;
}

/** The verification key: the PEM when set (networkless), else the JWKS URL. Null when neither is set. */
export async function resolveVerifyKey(
  pem: string | undefined,
  jwksUrl: string | undefined,
): Promise<VerifyKey | null> {
  if (pem?.trim()) return importClerkKey(pem);
  if (jwksUrl?.trim()) return remoteKeySet(jwksUrl.trim());
  return null;
}

const fail = (status: 401 | 403, reason: AuthFailure): AuthResult => ({ ok: false, status, reason });

export async function authenticate(authorization: string | null, config: AuthConfig): Promise<AuthResult> {
  const token = bearerToken(authorization);
  if (!token) return fail(401, 'missing_token');

  let payload;
  try {
    const options = {
      algorithms: ALGORITHMS,
      issuer: config.issuer,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      currentDate: config.now,
      requiredClaims: ['sub', 'exp', 'iat'],
    };
    ({ payload } =
      typeof config.key === 'function'
        ? await jwtVerify(token, config.key, options)
        : await jwtVerify(token, config.key, options));
  } catch (error) {
    if (error instanceof errors.JWTExpired) return fail(401, 'expired');
    if (error instanceof errors.JWTClaimValidationFailed && error.claim === 'iss') return fail(401, 'wrong_issuer');
    return fail(401, 'invalid_token');
  }

  // Clerk sets azp to the origin the token was minted on. Missing counts as wrong: fail closed.
  if (typeof payload.azp !== 'string' || !config.authorizedParties.includes(payload.azp)) {
    return fail(401, 'wrong_azp');
  }
  // Session tokens v2 carry `sts`; "pending" means the sign-in isn't finished (for example a task).
  if (payload.sts !== undefined && payload.sts !== 'active') return fail(401, 'inactive_session');

  const userId = payload.sub;
  if (typeof userId !== 'string' || userId === '' || !config.adminUserIds.includes(userId)) {
    return fail(403, 'not_admin');
  }
  // `email` is a custom session-token claim the owner adds in Clerk (docs/ADMIN.md). Optional.
  const email = typeof payload.email === 'string' && payload.email !== '' ? payload.email : null;
  return { ok: true, userId, email };
}
