/**
 * The one way admin code talks to the admin-api Worker: every request carries the Clerk session token as
 * `Authorization: Bearer <token>`. Later sections get an `AdminApi` from `whenSignedIn()` (session.ts).
 */

/** Returns a fresh session token, or null when signed out. Clerk's `session.getToken()` fits. */
export type GetToken = () => Promise<string | null>;

/** `fetch`, relative to the API base, with the session token added. `path` starts with `/`. */
export type AdminApi = (path: string, init?: RequestInit) => Promise<Response>;

export class SignedOutError extends Error {
  constructor() {
    super('Not signed in');
    this.name = 'SignedOutError';
  }
}

export function createAdminApi(base: string, getToken: GetToken, fetchImpl: typeof fetch = fetch): AdminApi {
  const root = base.replace(/\/+$/, '');
  return async (path, init = {}) => {
    if (!path.startsWith('/')) throw new Error(`admin API paths start with "/": ${path}`);
    const token = await getToken();
    if (!token) throw new SignedOutError();
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    // No cookies go to the API: auth is the bearer token only.
    return fetchImpl(`${root}${path}`, { ...init, headers, credentials: 'omit' });
  };
}

export interface Me {
  userId: string;
  email: string | null;
}

export type MeResult = { ok: true; me: Me } | { ok: false; status: number };

/** `GET /me`. A network failure or a malformed body is status 0. */
export async function getMe(api: AdminApi): Promise<MeResult> {
  let res: Response;
  try {
    res = await api('/me');
  } catch (error) {
    if (error instanceof SignedOutError) return { ok: false, status: 401 };
    return { ok: false, status: 0 };
  }
  if (!res.ok) return { ok: false, status: res.status };
  try {
    const body = (await res.json()) as Partial<Me>;
    if (typeof body.userId !== 'string') return { ok: false, status: 0 };
    return { ok: true, me: { userId: body.userId, email: typeof body.email === 'string' ? body.email : null } };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Short lowercase text for the API line in the shell. */
export function describeMe(result: MeResult): string {
  if (result.ok) return `api: ok, ${result.me.email ?? result.me.userId}`;
  switch (result.status) {
    case 401:
      return 'api: not signed in. sign out and in again.';
    case 403:
      return 'api: this account is not an admin.';
    case 429:
      return 'api: too many failed attempts. wait a minute.';
    case 0:
      return 'api: not reachable.';
    default:
      return `api: error ${result.status}.`;
  }
}
