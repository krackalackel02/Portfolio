/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Version label injected at build time by astro.config.ts (see src/lib/version.ts). */
  readonly PUBLIC_APP_VERSION: string;
  /** Local previews only: serve photos from here instead of the gallery domain (src/lib/gallery-base.ts). */
  readonly PUBLIC_GALLERY_BASE?: string;
  /** Set by Vercel: `production`, `preview` or `development`. */
  readonly VERCEL_ENV?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
