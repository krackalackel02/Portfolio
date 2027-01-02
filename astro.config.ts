import { execSync } from 'node:child_process';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json' with { type: 'json' };
import { resolveGalleryBase } from './src/lib/gallery-base';
import { versionLabel } from './src/lib/version';

// Fails the build if PUBLIC_GALLERY_BASE (local photo previews) is set on a Vercel production build,
// or isn't a valid http(s) URL. Production always serves photos from the gallery domain.
resolveGalleryBase(process.env.PUBLIC_GALLERY_BASE, process.env.VERCEL_ENV);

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

// https://astro.build/config
export default defineConfig({
  site: 'https://portfolio.paulkallarackel.com',
  output: 'static',
  integrations: [sitemap()],
  vite: {
    plugins: [tailwindcss()],
    define: {
      'import.meta.env.PUBLIC_APP_VERSION': JSON.stringify(appVersion),
    },
  },
});
