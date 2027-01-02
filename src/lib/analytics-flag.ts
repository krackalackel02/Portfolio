import { features } from '../../config/features';

/**
 * Build-time switch for the Playwright analytics test only: `TEST_ANALYTICS_ON=true astro build` turns
 * analytics on in the e2e test build while `features.analytics.enabled` is off. Never set in production.
 */
export const TEST_ANALYTICS_ENV = 'TEST_ANALYTICS_ON';

type Env = Record<string, string | undefined> | undefined;
const buildEnv = (): Env => (globalThis as { process?: { env?: Env } }).process?.env;

/**
 * `analytics` is a settings group, not a boolean, so `isEnabled('analytics')` doesn't type-check.
 * True when `features.analytics.enabled` is on, or in the e2e test build.
 */
export function analyticsEnabled(
  source: { analytics: { enabled: boolean } } = features,
  env: Env = buildEnv(),
): boolean {
  return source.analytics.enabled === true || env?.[TEST_ANALYTICS_ENV] === 'true';
}
