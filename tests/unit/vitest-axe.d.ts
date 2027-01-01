import type { AxeMatchers } from 'vitest-axe/matchers';

// vitest-axe 0.1 augments the old `Vi` namespace; register its matcher on current Vitest.
declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars -- must match Vitest's signature
  interface Assertion<T = any> extends AxeMatchers {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}
