/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Version label injected at build time by astro.config.ts (see src/lib/version.ts). */
  readonly PUBLIC_APP_VERSION: string;
  /** Local previews only: serve photos from here instead of the gallery domain (src/lib/gallery-base.ts). */
  readonly PUBLIC_GALLERY_BASE?: string;
  /** Local testing only: post the contact form to a local Worker (`wrangler dev`). See src/lib/contact-config.ts. */
  readonly PUBLIC_CONTACT_ENDPOINT?: string;
  /** Admin panel (features.admin): the Clerk instance's publishable key. Public by design. */
  readonly PUBLIC_CLERK_PUBLISHABLE_KEY?: string;
  /** Admin panel (features.admin): the admin-api Worker's base URL, e.g. https://admin-api.paulkallarackel.com. */
  readonly PUBLIC_ADMIN_API?: string;
  /** Set by Vercel: `production`, `preview` or `development`. */
  readonly VERCEL_ENV?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
