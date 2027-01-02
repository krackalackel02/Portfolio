import { defineConfig, devices, type Project } from '@playwright/test';

// PW_PORT lets parallel worktrees run the suite side by side.
const PORT = Number(process.env.PW_PORT ?? 4322);
// The music test build's port; tests/e2e/support/music-build.ts reads the same variable.
const MUSIC_PORT = Number(process.env.PW_MUSIC_PORT ?? 4323);
// The admin test build's port; tests/e2e/support/admin-build.ts reads the same variable.
const ADMIN_PORT = Number(process.env.PW_ADMIN_PORT ?? 4324);
const serve = `node tests/e2e/support/serve.mjs ${PORT} ${MUSIC_PORT} ${ADMIN_PORT}`;

// Tests tagged @once don't depend on the device (they set their own viewport, or only read the
// built HTML), so they run in this one project instead of all eleven.
const ONCE_PROJECT = 'laptop';

// Device matrix from .claude/agents/e2e-tester.md. iOS and iPadOS run in WebKit,
// Android and desktop in Chromium.
const DEVICES: Project[] = [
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
];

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
    // dist-admin/) on ADMIN_PORT for tests/e2e/admin.spec.ts. `npm run build:e2e` makes the two test builds
    // (tests/e2e/support/build-test-dists.ts) and serve.mjs serves all three, with `astro preview --ignore-lock`,
    // which keeps preview in the foreground (Astro 7 backgrounds it when it detects an AI agent).
    // CI_PREBUILT=1 (CI's e2e shards) serves the three folders CI's Build job made instead of building again.
    command: process.env.CI_PREBUILT === '1' ? serve : `npm run build && npm run build:e2e && ${serve}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },

  projects: DEVICES.map((project) => (project.name === ONCE_PROJECT ? project : { ...project, grepInvert: /@once/ })),
});
