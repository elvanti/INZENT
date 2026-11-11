import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.{ts,mjs}', 'tooling/**/*.test.{ts,mjs}'],
    passWithNoTests: true,
  },
});
