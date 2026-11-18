import { defineConfig } from 'vitest/config';
// PGlite 부팅이 느린 기기(태블릿)에서 3~5초 걸린다.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60000, hookTimeout: 60000 } });
