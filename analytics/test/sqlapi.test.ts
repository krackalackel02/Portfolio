import { describe, expect, it } from 'vitest';
import { createSqlClient, SqlApiError, sqlApiUrl } from '../src/sqlapi';
import { ACCOUNT_ID, sqlFetch } from './helpers';

describe('SQL API client', () => {
  it('posts the SQL with the bearer token and returns data', async () => {
    const f = sqlFetch(() => ({ meta: [], data: [{ visits: 3 }], rows: 1 }));
    const client = createSqlClient({ accountId: ACCOUNT_ID, token: 'tok', fetch: f });
    expect(await client.query('SELECT 1 FORMAT JSON')).toEqual([{ visits: 3 }]);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/analytics_engine/sql`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(init.body).toBe('SELECT 1 FORMAT JSON');
  });

  it('throws on HTTP errors and malformed bodies', async () => {
    const failing = createSqlClient({ accountId: ACCOUNT_ID, token: 't', fetch: sqlFetch(() => ({}), 403) });
    await expect(failing.query('x')).rejects.toMatchObject({ status: 403 });
    const empty = createSqlClient({ accountId: ACCOUNT_ID, token: 't', fetch: sqlFetch(() => ({ rows: 0 })) });
    await expect(empty.query('x')).rejects.toBeInstanceOf(SqlApiError);
  });

  it('refuses an account ID that is not 32 hex characters', () => {
    expect(() => sqlApiUrl('../../zones')).toThrow('CF_ACCOUNT_ID');
  });
});
