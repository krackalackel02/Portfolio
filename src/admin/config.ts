/**
 * The admin panel's build-time config and guard. Pure, so it's unit-tested (like gallery-base.ts).
 * `features.admin.enabled` turns the page on. It then needs the Clerk publishable key and the admin-api URL.
 */
import { features } from '../../config/features';

/**
 * Build-time switch for the Playwright admin suite only: `TEST_ADMIN_ON=true astro build` builds /admin/
 * (with a stubbed Clerk, see astro.config.ts) while `features.admin.enabled` is off. Never set in production.
 */
export const TEST_ADMIN_ENV = 'TEST_ADMIN_ON';

type Env = Record<string, string | undefined> | undefined;
const buildEnv = (): Env => (globalThis as { process?: { env?: Env } }).process?.env;

/** True when the admin page is built: the flag, or the admin test build. */
export function adminEnabled(source: { admin: { enabled: boolean } } = features, env: Env = buildEnv()): boolean {
  return source.admin.enabled === true || env?.[TEST_ADMIN_ENV] === 'true';
}

/** The Playwright build's switch that swaps @clerk/clerk-js for tests/e2e/support/clerk-stub.ts. */
export const TEST_CLERK_STUB_ENV = 'TEST_CLERK_STUB';

/** Fails a Vercel production build that has either test switch set. Runs in astro.config.ts. */
export function checkAdminTestEnv(env: Env, vercelEnv: string | undefined): void {
  if (vercelEnv !== 'production') return;
  for (const name of [TEST_ADMIN_ENV, TEST_CLERK_STUB_ENV]) {
    if (env?.[name]) throw new Error(`${name} is for test builds only and must not be set on a production build.`);
  }
}

/**
 * The Clerk Frontend API host a publishable key points at. A key is `pk_test_` or `pk_live_` plus the
 * base64 of `<host>$`. Returns null for anything else.
 */
export function frontendApiFromKey(key: string): string | null {
  const match = /^pk_(test|live)_([A-Za-z0-9+/]+={0,2})$/.exec(key.trim());
  if (!match?.[2]) return null;
  let decoded: string;
  try {
    decoded = atob(match[2]);
  } catch {
    return null;
  }
  if (!decoded.endsWith('$')) return null;
  const host = decoded.slice(0, -1);
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) ? host.toLowerCase() : null;
}

export interface AdminConfig {
  publishableKey: string;
  /** The admin-api base URL, without a trailing slash. */
  apiBase: string;
}

/**
 * Checks the admin env vars. Returns null when the page is off. Throws, failing the build, when it's on and
 * a value is missing or malformed, or a Vercel production build would call a local API.
 */
export function resolveAdminConfig(input: {
  enabled: boolean;
  publishableKey: string | undefined;
  apiBase: string | undefined;
  vercelEnv: string | undefined;
}): AdminConfig | null {
  if (!input.enabled) return null;
  const publishableKey = input.publishableKey?.trim() ?? '';
  const apiRaw = input.apiBase?.trim() ?? '';
  const missing = [!publishableKey && 'PUBLIC_CLERK_PUBLISHABLE_KEY', !apiRaw && 'PUBLIC_ADMIN_API'].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`features.admin is on, so ${missing.join(' and ')} must be set (docs/ADMIN.md).`);
  }
  if (!frontendApiFromKey(publishableKey)) {
    throw new Error('PUBLIC_CLERK_PUBLISHABLE_KEY is not a Clerk publishable key (pk_test_… or pk_live_…).');
  }
  let url: URL;
  try {
    url = new URL(apiRaw);
  } catch {
    throw new Error(`PUBLIC_ADMIN_API is not a valid URL: ${apiRaw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`PUBLIC_ADMIN_API must be an http or https URL: ${apiRaw}`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`PUBLIC_ADMIN_API must be a plain base URL: ${apiRaw}`);
  }
  if (input.vercelEnv === 'production' && url.protocol !== 'https:') {
    throw new Error('PUBLIC_ADMIN_API must be https on a production build.');
  }
  return { publishableKey, apiBase: url.href.replace(/\/+$/, '') };
}
