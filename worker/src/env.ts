/** Bindings, variables and secrets. See wrangler.jsonc and docs/CONTACT.md. */
export interface Env {
  /** Email Service binding, restricted to the no-reply sender in wrangler.jsonc. */
  EMAIL: SendEmail;
  /** Workers rate-limiting binding, keyed per visitor IP. */
  CONTACT_RATE_LIMIT: RateLimit;
  /** Secret: the owner's verified inbox. Never committed. */
  CONTACT_TO_EMAIL: string;
  /** Secret: Turnstile widget secret key. */
  TURNSTILE_SECRET: string;
  /** Variable: comma-separated origins allowed to post. */
  ALLOWED_ORIGINS: string;
  /** Variable: sender address; must be in the binding's allowed_sender_addresses. */
  CONTACT_FROM_EMAIL: string;
}
