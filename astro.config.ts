import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json' with { type: 'json' };
import { features } from './config/features';
import { checkContactConfig } from './src/lib/contact-config';
import { adminEnabled, checkAdminTestEnv, TEST_ADMIN_ENV, TEST_CLERK_STUB_ENV } from './src/admin/config';
import { resolveGalleryBase } from './src/lib/gallery-base';
import { versionLabel } from './src/lib/version';

// Fails the build if PUBLIC_GALLERY_BASE (local photo previews) is set on a Vercel production build,
// or isn't a valid http(s) URL. Production always serves photos from the gallery domain.
resolveGalleryBase(process.env.PUBLIC_GALLERY_BASE, process.env.VERCEL_ENV);

// Fails a Vercel production build that still has Cloudflare's Turnstile test key, or a local
// PUBLIC_CONTACT_ENDPOINT override (docs/CONTACT.md).
checkContactConfig({
  siteKey: features.contact.turnstileSiteKey,
  endpointOverride: process.env.PUBLIC_CONTACT_ENDPOINT,
  vercelEnv: process.env.VERCEL_ENV,
});

function commitSha(): string | undefined {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

const appVersion = versionLabel({
  version: pkg.version,
  appEnv: process.env.APP_ENV,
  vercelEnv: process.env.VERCEL_ENV,
  gitRef: process.env.VERCEL_GIT_COMMIT_REF,
  sha: commitSha(),
});

/**
 * /admin/ is built only when features.admin is on (or in the admin test build), so it isn't in src/pages.
 * The page itself checks PUBLIC_CLERK_PUBLISHABLE_KEY and PUBLIC_ADMIN_API and fails the build if either is
 * missing (src/admin/config.ts). It's noindex and left out of the sitemap.
 */
checkAdminTestEnv(process.env, process.env.VERCEL_ENV);
const admin = adminEnabled();
const adminRoute: AstroIntegration = {
  name: 'portfolio-admin-route',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      if (admin) injectRoute({ pattern: '/admin', entrypoint: './src/admin/AdminPage.astro', prerender: true });
    },
  },
};
const isAdminPage = (page: string) => new URL(page).pathname.startsWith('/admin');

// The Playwright admin build (TEST_CLERK_STUB=true) swaps Clerk for a local stub, so tests never load Clerk
// or need an account. TEST_ADMIN_ON alone (local manual testing) keeps the real Clerk.
const clerkStub: Record<string, string> =
  process.env[TEST_CLERK_STUB_ENV] === 'true' && process.env[TEST_ADMIN_ENV] === 'true'
    ? { '@clerk/clerk-js': fileURLToPath(new URL('./tests/e2e/support/clerk-stub.ts', import.meta.url)) }
    : {};

// https://astro.build/config
export default defineConfig({
  site: 'https://portfolio.paulkallarackel.com',
  output: 'static',
  integrations: [sitemap({ filter: (page) => !isAdminPage(page) }), adminRoute],
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: clerkStub },
    // Bundled scripts and CSS are always separate files, never inlined, so the Content Security Policy only
    // has to hash the two is:inline blocks in BaseLayout and the hashes don't churn (docs/SECURITY.md).
    build: { assetsInlineLimit: 0 },
    define: {
      'import.meta.env.PUBLIC_APP_VERSION': JSON.stringify(appVersion),
    },
  },
  // Same for stylesheets: always a file, never an inline <style> (the default 'auto' inlines small ones).
  build: { inlineStylesheets: 'never' },
});
