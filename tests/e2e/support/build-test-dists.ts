/**
 * Builds the two Playwright test sites next to the shipped one (dist/, from `npm run build`):
 * - dist-music/: music and analytics on (TEST_MUSIC_ON, TEST_ANALYTICS_ON), for music.spec.ts and analytics.spec.ts.
 * - dist-admin/: the admin page with a stubbed Clerk and made-up keys (admin-build.ts), for admin.spec.ts.
 *
 * Run with `npm run build:e2e`. playwright.config.ts runs it before serving, and CI's Build job runs it once
 * and hands all three folders to the e2e shards (CI_PREBUILT=1).
 */
import { execFileSync } from 'node:child_process';
import { FAKE_ADMIN_API, FAKE_PUBLISHABLE_KEY } from './admin-build.ts';

export const TEST_BUILDS: { outDir: string; env: Record<string, string> }[] = [
  { outDir: 'dist-music', env: { TEST_MUSIC_ON: 'true', TEST_ANALYTICS_ON: 'true' } },
  {
    outDir: 'dist-admin',
    env: {
      TEST_ADMIN_ON: 'true',
      TEST_CLERK_STUB: 'true',
      PUBLIC_CLERK_PUBLISHABLE_KEY: FAKE_PUBLISHABLE_KEY,
      PUBLIC_ADMIN_API: FAKE_ADMIN_API,
    },
  },
];

for (const { outDir, env } of TEST_BUILDS) {
  execFileSync('npx', ['astro', 'build', '--outDir', outDir], { stdio: 'inherit', env: { ...process.env, ...env } });
}
