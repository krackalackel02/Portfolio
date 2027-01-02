// Client for the Analytics Engine SQL API. Each call is one read query (10,000 a day on Workers Free).

export type Row = Record<string, string | number | null>;

export interface SqlClient {
  query(sql: string): Promise<Row[]>;
}

export class SqlApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function sqlApiUrl(accountId: string): string {
  if (!/^[0-9a-f]{32}$/.test(accountId)) throw new SqlApiError('CF_ACCOUNT_ID must be 32 hex characters', 0);
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`;
}

export function createSqlClient(opts: { accountId: string; token: string; fetch: typeof fetch }): SqlClient {
  const url = sqlApiUrl(opts.accountId);
  return {
    async query(sql) {
      const res = await opts.fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.token}`, 'Content-Type': 'text/plain' },
        body: sql,
      });
      if (!res.ok) throw new SqlApiError(`SQL API returned ${res.status}`, res.status);
      const body = (await res.json()) as { data?: unknown };
      if (!Array.isArray(body.data)) throw new SqlApiError('SQL API returned no data array', res.status);
      return body.data as Row[];
    },
  };
}
