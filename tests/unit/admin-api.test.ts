import { describe, expect, it, vi } from 'vitest';
import { createAdminApi, describeMe, getMe, SignedOutError } from '../../src/admin/api';

const BASE = 'https://admin-api.example.test';

function fakeFetch(res: Response | Error = Response.json({ userId: 'user_x', email: 'admin@example.com' })) {
  return vi.fn(async (...args: [string, RequestInit?]) => {
    void args;
    if (res instanceof Error) throw res;
    return res.clone();
  });
}

describe('createAdminApi', () => {
  it('adds the bearer token and omits cookies', async () => {
    const f = fakeFetch();
    const api = createAdminApi(`${BASE}/`, async () => 'tok-123', f as unknown as typeof fetch);
    await api('/me', { headers: { Accept: 'application/json' } });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${BASE}/me`);
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer tok-123');
    expect(headers.get('Accept')).toBe('application/json');
    expect(init?.credentials).toBe('omit');
  });

  it('refuses when signed out, and paths without a leading slash', async () => {
    const f = fakeFetch();
    const api = createAdminApi(BASE, async () => null, f as unknown as typeof fetch);
    await expect(api('/me')).rejects.toBeInstanceOf(SignedOutError);
    await expect(createAdminApi(BASE, async () => 't', f as unknown as typeof fetch)('me')).rejects.toThrow(/start/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('getMe and describeMe', () => {
  const api = (res: Response | Error, token: string | null = 't') =>
    createAdminApi(BASE, async () => token, fakeFetch(res) as unknown as typeof fetch);

  it('reads the user', async () => {
    const result = await getMe(api(Response.json({ userId: 'user_x', email: 'admin@example.com' })));
    expect(result).toEqual({ ok: true, me: { userId: 'user_x', email: 'admin@example.com' } });
    expect(describeMe(result)).toBe('api: ok, admin@example.com');
    const noEmail = await getMe(api(Response.json({ userId: 'user_x', email: null })));
    expect(describeMe(noEmail)).toBe('api: ok, user_x');
  });

  it('maps failures to a status', async () => {
    expect(await getMe(api(Response.json({ error: 'forbidden' }, { status: 403 })))).toEqual({
      ok: false,
      status: 403,
    });
    expect(await getMe(api(new TypeError('network')))).toEqual({ ok: false, status: 0 });
    expect(await getMe(api(new Response('not json')))).toEqual({ ok: false, status: 0 });
    expect(await getMe(api(Response.json({ nope: 1 })))).toEqual({ ok: false, status: 0 });
    expect(await getMe(api(Response.json({}), null))).toEqual({ ok: false, status: 401 });
  });

  it('describes each failure in lowercase', () => {
    for (const status of [401, 403, 429, 0, 500]) {
      const text = describeMe({ ok: false, status });
      expect(text).toMatch(/^api: /);
      expect(text).toBe(text.toLowerCase());
    }
    expect(describeMe({ ok: false, status: 403 })).toBe('api: this account is not an admin.');
  });
});
