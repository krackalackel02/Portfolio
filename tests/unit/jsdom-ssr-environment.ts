import { builtinEnvironments, type Environment } from 'vitest/runtime';

/**
 * jsdom globals, but modules are transformed for SSR. Astro components only compile for the
 * server, so the Astro container API needs SSR transforms, while Testing Library and vitest-axe
 * need a DOM. vitest.config.ts applies it to every `*.dom.test.ts` file.
 */
const jsdomSsr: Environment = {
  ...builtinEnvironments.jsdom,
  name: 'jsdom-ssr',
  viteEnvironment: 'ssr',
};

export default jsdomSsr;
