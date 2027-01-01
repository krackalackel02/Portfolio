/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Version label injected at build time by astro.config.ts (see src/lib/version.ts). */
  readonly PUBLIC_APP_VERSION: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
