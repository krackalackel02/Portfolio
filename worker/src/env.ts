/** Bindings, variables and secrets. See wrangler.jsonc and docs/CONTACT.md. */
export interface Env {
  /** Email Service binding, restricted to the no-reply sender in wrangler.jsonc. */
  EMAIL: SendEmail;
  /** Workers rate-limiting binding, keyed per visitor network (IPv4 address or IPv6 /64). 3 per 60 s. */
  CONTACT_RATE_LIMIT: RateLimit;
  /** KV namespace for the daily limits: a daily salt and counters under salted hashes only. */
  CONTACT_STORE: KVNamespace;
  /** Secret: the owner's verified inbox. Never committed. */
  CONTACT_TO_EMAIL: string;
  /** Secret: Turnstile widget secret key. */
  TURNSTILE_SECRET: string;
  /** Variable: comma-separated origins allowed to post. */
  ALLOWED_ORIGINS: string;
  /** Variable: sender address; must be in the binding's allowed_sender_addresses. */
  CONTACT_FROM_EMAIL: string;
  /**
   * Optional variable: comma-separated hostnames a Turnstile token may come from. Defaults to
   * the hostnames of ALLOWED_ORIGINS. Only needed locally, where Turnstile's test keys report
   * their own hostname.
   */
  TURNSTILE_HOSTNAMES?: string;
}
