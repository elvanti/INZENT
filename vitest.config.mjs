import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx,mjs}', 'apps/*/test/**/*.test.{ts,tsx}', 'tooling/**/*.test.{ts,mjs}'],
    passWithNoTests: true,
  },
});
