import { defineConfig } from 'vitest/config';

// Plain Vitest in Node: bindings and fetch are injected as fakes, so no Workers runtime is needed.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Clears the in-memory salt and counter caches between tests.
    setupFiles: ['test/setup.ts'],
  },
});
