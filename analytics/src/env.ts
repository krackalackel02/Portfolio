/** Bindings, variables and secrets. See wrangler.jsonc and docs/ANALYTICS.md. */
export interface Env {
  /** Workers Analytics Engine dataset. One data point per event; layout in datapoint.ts. */
  EVENTS: AnalyticsEngineDataset;
  /** KV: today's random salt and today's write count only (store.ts). Keys expire after 48 hours. */
  STORE: KVNamespace;
  /** Workers rate-limiting binding for POST /e, keyed by a salted hash of the network (never the IP). */
  EVENT_RATE_LIMIT: RateLimit;
  /** Workers rate-limiting binding for GET /dashboard, keyed by a salted hash of the network. */
  DASHBOARD_RATE_LIMIT: RateLimit;
  /** Variable: comma-separated site origins allowed to send events. */
  ALLOWED_ORIGINS: string;
  /** Variable: the Analytics Engine dataset name, as in wrangler.jsonc. Used by the dashboard's SQL. */
  ANALYTICS_DATASET: string;
  /** Secret: password for the dashboard's HTTP Basic auth. At least 20 random characters. */
  DASHBOARD_PASSWORD: string;
  /** Secret: the Cloudflare account ID the SQL API queries. */
  CF_ACCOUNT_ID: string;
  /** Secret: API token with only Account > Account Analytics > Read. */
  CF_API_TOKEN: string;
}
