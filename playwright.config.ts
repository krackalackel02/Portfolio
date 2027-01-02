import { defineConfig, devices } from '@playwright/test';
import { ADMIN_TEST_ENV } from './tests/e2e/support/admin-build';

// PW_PORT lets parallel worktrees run the suite side by side.
const PORT = Number(process.env.PW_PORT ?? 4322);
// The music test build's port; tests/e2e/support/music-build.ts reads the same variable.
const MUSIC_PORT = Number(process.env.PW_MUSIC_PORT ?? 4323);
// The admin test build's port; tests/e2e/support/admin-build.ts reads the same variable.
const ADMIN_PORT = Number(process.env.PW_ADMIN_PORT ?? 4324);

// Device matrix from .claude/agents/e2e-tester.md. iOS and iPadOS run in WebKit,
// Android and desktop in Chromium.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    // Three builds: the site as shipped (music, analytics and admin off) on PORT; a test build with music and
    // analytics on (TEST_MUSIC_ON and TEST_ANALYTICS_ON, dist-music/) on MUSIC_PORT for tests/e2e/music.spec.ts and
    // tests/e2e/analytics.spec.ts; and an admin test build (TEST_ADMIN_ON with a stubbed Clerk and made-up keys,
    // dist-admin/) on ADMIN_PORT for tests/e2e/admin.spec.ts. serve.mjs runs all three.
    // --ignore-lock keeps `astro preview` in the foreground: Astro 7 backgrounds it when it detects
    // an AI agent, and Playwright needs the process it started to stay running.
    command: `npm run build && TEST_MUSIC_ON=true TEST_ANALYTICS_ON=true npx astro build --outDir dist-music && ${ADMIN_TEST_ENV} npx astro build --outDir dist-admin && node tests/e2e/support/serve.mjs ${PORT} ${MUSIC_PORT} ${ADMIN_PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },

  projects: [
    // Smallest supported width (320×568, first-gen iPhone SE) and a landscape phone for safe areas.
    { name: '320x568', use: { ...devices['iPhone SE'] } },
    { name: 'iphone-se', use: { ...devices['iPhone SE (3rd gen)'] } },
    { name: 'iphone-15-landscape', use: { ...devices['iPhone 15 landscape'] } },
    { name: 'iphone-15', use: { ...devices['iPhone 15'] } },
    { name: 'iphone-15-pro-max', use: { ...devices['iPhone 15 Pro Max'] } },
    { name: 'pixel-8', use: { ...devices['Pixel 8'] } },
    { name: 'galaxy-s24', use: { ...devices['Galaxy S24'] } },
    { name: 'ipad-mini', use: { ...devices['iPad Mini'] } },
    { name: 'ipad-pro-11-landscape', use: { ...devices['iPad Pro 11 landscape'] } },
    {
      name: 'laptop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
    },
    {
      name: 'desktop-2560',
      use: { ...devices['Desktop Chrome'], viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 },
    },
  ],
});
