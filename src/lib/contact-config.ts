/**
 * Where the contact form posts, and a build guard for production. `features.contact` holds the real
 * endpoint and the Turnstile site key. For local testing against `wrangler dev`, `PUBLIC_CONTACT_ENDPOINT`
 * can point the form at a local Worker instead. Pure, so it's unit-tested (like gallery-base.ts).
 */

/** Cloudflare's Turnstile test site keys start 1x (always passes), 2x (always fails) or 3x (interactive). */
export const TURNSTILE_TEST_KEY_RE = /^[123]x/;

/**
 * The endpoint the form posts to: the override when set, else the default. Throws when the override isn't
 * a plain http(s) URL.
 */
export function resolveContactEndpoint(override: string | undefined, fallback: string): string {
  const value = override?.trim();
  if (!value) return fallback;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`PUBLIC_CONTACT_ENDPOINT is not a valid URL: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`PUBLIC_CONTACT_ENDPOINT must be an http or https URL: ${value}`);
  }
  if (url.username || url.password) throw new Error(`PUBLIC_CONTACT_ENDPOINT must not have credentials: ${value}`);
  return url.href;
}

/**
 * Fails a Vercel production build that would ship a test Turnstile key (every spam check would pass, or
 * fail) or a local endpoint override. Runs in astro.config.ts.
 */
export function checkContactConfig(config: {
  siteKey: string;
  endpointOverride: string | undefined;
  vercelEnv: string | undefined;
}): void {
  if (config.vercelEnv !== 'production') return;
  if (TURNSTILE_TEST_KEY_RE.test(config.siteKey)) {
    throw new Error(
      'features.contact.turnstileSiteKey is a Cloudflare test key. Set the real site key before a production build (docs/CONTACT.md).',
    );
  }
  if (config.endpointOverride?.trim()) {
    throw new Error('PUBLIC_CONTACT_ENDPOINT is for local testing only and must not be set on a production build');
  }
}
