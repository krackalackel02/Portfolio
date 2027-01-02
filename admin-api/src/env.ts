/** Bindings, variables and secrets. See wrangler.jsonc and docs/ADMIN.md. */
export interface Env {
  /** Secret: the Clerk instance's JWT public key (PEM), for networkless verification. Preferred. */
  CLERK_JWT_KEY?: string;
  /** Variable: the instance's JWKS URL (`<issuer>/.well-known/jwks.json`). Used only when CLERK_JWT_KEY isn't set. */
  CLERK_JWKS_URL?: string;
  /** Secret: comma-separated Clerk user ids allowed in (`user_…`). Anyone else gets 403. */
  ADMIN_USER_IDS: string;
  /** Variable: the Clerk Frontend API URL, the session token's `iss`. */
  CLERK_ISSUER: string;
  /** Variable: comma-separated site origins. CORS and the token's `azp` must match one. */
  ALLOWED_ORIGINS: string;
  /** Workers rate-limiting binding, counted per IP on failed auth only. */
  AUTH_RATE_LIMIT: RateLimit;
  /** R2 bucket `portfolio-images`. Unused until the upload PR. */
  IMAGES: R2Bucket;
  /** KV namespace. Unused until a later admin PR. */
  ADMIN_KV: KVNamespace;
  /** Workers AI. Unused until the AI drafts PR. */
  AI: Ai;
  // Reserved for the save-to-repo PR (admin saves open a PR through the GitHub API): the secrets
  // GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY and GITHUB_APP_INSTALLATION_ID. Not read yet.
}
