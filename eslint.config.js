import { defineConfig } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      'dist/',
      'dist-music/',
      'dist-admin/',
      '.astro/',
      'node_modules/',
      'playwright-report/',
      'test-results/',
      '.claude/',
      '**/.wrangler/',
    ],
  },
  tseslint.configs.recommended,
  astro.configs.recommended,
  {
    // Site code reads build-time values through import.meta.env, never Node APIs.
    files: ['src/**/*.{ts,astro}'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['process', 'Buffer', 'require', '__dirname', '__filename'].map((name) => ({
          name,
          message: 'src/ is site code: use import.meta.env or a config file instead of Node globals.',
        })),
      ],
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['node:*'], message: 'src/ is site code: no Node built-ins.' }] },
      ],
    },
  },
);
