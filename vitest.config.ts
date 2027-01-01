/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// getViteConfig applies astro.config.ts (Tailwind, the PUBLIC_APP_VERSION define) so the
// Astro container API renders components the same way the build does.
// Pure-logic tests (*.test.ts) run in Node. DOM tests (*.dom.test.ts: Testing Library,
// vitest-axe, rendered Astro HTML) run in jsdom with SSR transforms, see jsdom-ssr-environment.ts.
export default getViteConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['tests/unit/**/*.test.ts'],
          exclude: ['tests/unit/**/*.dom.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          include: ['tests/unit/**/*.dom.test.ts'],
          environment: './tests/unit/jsdom-ssr-environment.ts',
          setupFiles: ['tests/unit/setup-dom.ts'],
        },
      },
    ],
  },
});
